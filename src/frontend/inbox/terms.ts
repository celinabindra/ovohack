import {
  currencies,
  describe,
  standard,
  valid,
  validateFields,
  visible,
  type Field,
  type Template,
  type Value,
  type Amount,
  type Row,
  type Values,
} from "./fields.ts";

export type Evidence =
  { kind: "manual"; reason: string } | { kind: "email"; messageId: string; quote: string };
export type Term = {
  status: "suggested" | "verified" | "rejected" | "retired";
  state: "known" | "unknown" | "not_applicable";
  value?: Value;
  raw?: string;
  source?: Evidence;
  actor?: string;
  at?: string;
  revision?: number;
  reason?: string;
};
type Entries = Record<string, Term>;
export type Position = "brand_proposal" | "creator_counter" | "agreement";
export type Revision = {
  revision: number;
  option: string;
  position: Position;
  entries: Entries;
  fields: Field[];
  version: number;
  actor: string;
  at: string;
  reason: string;
  previous?: number;
  withdrawn?: boolean;
};
export type Commercial = {
  template: Template;
  history: Revision[];
  option: string;
  multiple?: boolean;
  pending?: boolean;
  agreed?: number;
};
export type SourceMessage = { id: string; message: string; sentAt: string; outgoing?: boolean };
type Decision = { key: string; field?: Field; entry: Term };
export type TermsCommand =
  | { op: "decide"; decisions: Decision[]; carry?: boolean }
  | { op: "counter" | "agree"; decisions: Decision[]; reason: string; carry: boolean; confirmed: boolean }
  | { op: "alternative" | "choose" | "withdraw"; option: string }
  | { op: "retain"; reason: string }
  | { op: "restore"; revision: number; key: string };
export const optionsOf = (r: Commercial) =>
  Array.from(new Set(r.history.filter((p) => p.position === "brand_proposal").map((p) => p.option)));
export function proposal(r: Commercial, option = r.option) {
  return r.history
    .slice()
    .reverse()
    .find((p) => p.position === "brand_proposal" && p.option === option)!;
}
export function agreement(r: Commercial) {
  return r.history.find((p) => p.revision === r.agreed);
}
export function valuesOf(p: Revision, verified = true): Values {
  return Object.fromEntries(
    Object.entries(p.entries)
      .filter(
        ([, t]) =>
          t.state === "known" && (t.status === "verified" || (!verified && t.status === "suggested")),
      )
      .map(([k, t]) => [k, t.value]),
  );
}
export function activeFields(p: Revision) {
  const values = valuesOf(p, false);
  return p.fields.filter(
    (f) => visible(p.fields, values, f) || (f.key === "base_fee" && !values.basis && !!p.entries.base_fee),
  );
}
export function termText(f: Field, t?: Term) {
  if (!t || t.status === "retired") return "Unknown";
  return t.state === "not_applicable" ? "Not applicable" : (t.raw ?? (describe(f, t.value) || "Unknown"));
}
type Analysis = {
  fee: string;
  work: string;
  date: string;
  rights: string;
  exclusive?: string;
  payment?: string;
};
// Keep the original quote. A bare dollar sign still requires a currency decision.
const decimal = String.raw`\d+(?:,\d{3})*(?:\.\d+)?`;
const isoCode = "(?:" + currencies.join("|") + ")";
const feePattern = new RegExp(
  String.raw`(?:(\b${isoCode})\s+|\$\s*)(${decimal})(?!\w|[,.]\d)|(?<![\d.,])\b(${decimal})\s+(${isoCode})\b`,
);

const feeQuotes = new RegExp(
  String.raw`(?:${feePattern.source})(?:\s*(?:[-–]|to)\s*(?:${isoCode}\s+|\$\s*)?${decimal})?`,
  "g",
);

function parseFee(raw: string): Amount | undefined {
  const match = feePattern.exec(raw);
  if (!match || match[0] !== raw) return;
  return { amount: (match[2] ?? match[3]).replaceAll(",", ""), currency: match[1] ?? match[4] ?? "" };
}

export function suggestedValues(a: Analysis | undefined, source: SourceMessage): Entries {
  const entries: Entries = {};
  const suggest = (key: string, raw: string | undefined, value?: Value) => {
    if (!raw) return;
    const i = source.message.toLowerCase().indexOf(raw.toLowerCase());
    entries[key] = {
      status: "suggested",
      state: value ? "known" : "unknown",
      raw,
      value,
      source:
        i < 0
          ? undefined
          : { kind: "email", messageId: source.id, quote: source.message.slice(i, i + raw.length) },
    };
  };
  if (a) {
    suggest("base_fee", a.fee, parseFee(a.fee));
    suggest("deliverables", a.work, [{ id: source.id + "-work", values: { item: a.work } }]);
    suggest("publication", a.date);
    suggest(
      "rights",
      a.rights,
      standard.fields.find((f) => f.key === "rights")!.options?.find((o) => o.label === a.rights)?.id,
    );
    suggest("exclusivity", a.exclusive, a.exclusive);
    suggest("payment", a.payment, a.payment);
  }
  return entries;
}
export function initialTerms(message: SourceMessage, a?: Analysis, template = standard): Commercial {
  return {
    template,
    option: "Original",
    history: [
      {
        option: "Original",
        position: "brand_proposal",
        actor: "Deal Desk",
        at: message.sentAt,
        reason: "Original inquiry",
        revision: 0,
        entries: suggestedValues(a, message),
        fields: template.fields,
        version: template.version,
      },
    ],
  };
}
export function missingTerms(p: Revision): Field[] {
  const known = valuesOf(p);
  return activeFields(p).filter((f) => {
    const t = p.entries[f.key];
    if (!f.required && !t) return false;
    if (t?.status === "verified" && t.state === "not_applicable")
      return !!f.when || ["basis", "deliverables"].includes(f.key);
    if (!f.required && ["rejected", "retired"].includes(t?.status)) return false;
    return t?.status !== "verified" || !valid(f, known[f.key]);
  });
}
function commit(r: Commercial, p: Revision): Commercial {
  return { ...r, history: [...r.history, p] };
}
export function suggestRevision(r: Commercial, source: SourceMessage, analysis?: Analysis): Commercial {
  const old = proposal(r);
  const fee = source.message.match(feeQuotes);
  if (!analysis && !fee) return r;
  const candidates = suggestedValues(
    analysis ?? { fee: fee!.join(" / "), work: "", rights: "", date: "" },
    source,
  );
  const entries = { ...old.entries };
  for (const [key, candidate] of Object.entries(candidates)) {
    if (analysis && entries[key] && entries[key].status !== "suggested") continue;
    entries[key] = candidate;
  }
  return commit(
    { ...r, pending: !analysis || r.pending },
    {
      ...old,
      entries,
      previous: old.revision,
      revision: r.history.length,
      actor: "Deal Desk",
      at: source.sentAt,
      reason: analysis ? "New analysis" : "Revised proposal for review",
    },
  );
}
export function revise(
  r: Commercial,
  c: TermsCommand,
  actor: string,
  sources: SourceMessage[],
  at = new Date().toISOString(),
): Commercial {
  const old = proposal(r);
  const next: Revision = {
    ...old,
    entries: { ...old.entries },
    previous: old.revision,
    actor,
    at,
    revision: r.history.length,
    reason: "",
  };
  if ("option" in c) {
    if (!["alternative", "withdraw", "choose"].includes(c.op)) throw Error("Invalid proposal option.");
    const option = c.option.trim();
    if (!option || option.length > 60) throw Error("Name the option.");
    if (c.op === "alternative") {
      if (optionsOf(r).includes(option)) throw Error("Choose a unique option name.");
      return commit(
        { ...r, option, multiple: true, pending: false },
        { ...next, option, entries: {}, withdrawn: false, reason: "Alternative added" },
      );
    }
    const selected = proposal(r, option);
    if (!selected || selected.withdrawn) throw Error("Choose an active option.");
    const withdraw = c.op === "withdraw";
    return commit(
      {
        ...r,
        option,
        multiple: withdraw && optionsOf(r).some((id) => id !== option && !proposal(r, id).withdrawn),
        pending: false,
      },
      {
        ...next,
        option,
        entries: selected.entries,
        fields: selected.fields,
        previous: selected.revision,
        withdrawn: withdraw,
        reason: withdraw ? "Offer withdrawn" : "Option selected",
      },
    );
  }
  if (c.op === "retain") {
    if (!c.reason.trim() || !r.pending) throw Error("Explain why you are retaining the prior terms.");
    const prior = r.history
      .slice()
      .reverse()
      .find(
        (p) =>
          p.option === r.option &&
          p.position === "brand_proposal" &&
          p.entries.base_fee?.status === "verified",
      );
    if (!prior) throw Error("No verified proposal.");
    return commit({ ...r, pending: false }, { ...next, entries: prior.entries, reason: c.reason });
  }
  if (old.withdrawn) throw Error("Add or select an active proposal.");
  if (c.op === "restore") {
    const item = r.history.find(
      (p) => p.revision === c.revision && p.option === r.option && p.position === "brand_proposal",
    );
    const entry = item?.entries[c.key];
    if (!entry || entry.status === "retired" || old.entries[c.key]?.status !== "retired")
      throw Error("This value cannot be restored.");
    next.entries[c.key] = { ...entry, status: "suggested", actor, at, revision: next.revision };
    return commit(r, { ...next, reason: "Restored " + c.key + " for review" });
  }
  if (!c.carry && (r.pending || c.op !== "decide"))
    throw Error("Review and carry forward the unchanged terms.");
  if (c.op !== "decide") {
    if (r.multiple || r.pending || !c.reason.trim() || !c.confirmed)
      throw Error("Select and review the proposal, then record supporting evidence.");
    next.position = c.op === "agree" ? "agreement" : "creator_counter";
    next.reason = c.reason.trim();
  } else if (!c.decisions.length) throw Error("Select a term.");
  const changes: string[] = [];
  for (const { key, entry, field } of c.decisions) {
    if (field) {
      if (key !== field.key || next.fields.some((f) => f.key === key)) throw Error("Choose a unique field.");
      next.fields = [...next.fields, { ...field, extraction: false }];
      validateFields(next.fields);
    }
    const f = next.fields.find((d) => d.key === key),
      before = old.entries[key];
    if (!f || !["verified", "rejected", "retired"].includes(entry.status))
      throw Error("Choose a supported field and decision.");
    const src = entry.source;
    if (entry.status === "verified") {
      if (entry.state === "known" && !valid(f, entry.value))
        throw Error("Check the value for " + f.label + ".");
      if (
        !src ||
        (src.kind === "manual"
          ? !src.reason.trim()
          : !src.quote.trim() ||
            !sources.some(
              (s) =>
                s.id === src.messageId &&
                s.message.includes(src.quote) &&
                (!s.outgoing || next.position !== "brand_proposal"),
            ))
      )
        throw Error("Select an exact quote from the original message or enter a manual reason.");
      if (
        before?.status === "verified" &&
        JSON.stringify(entry.value) !== JSON.stringify(before.value) &&
        !entry.reason?.trim() &&
        src.kind !== "manual"
      )
        throw Error("Explain the correction.");
    } else if (!before || !entry.reason?.trim()) throw Error("Give a reason for this decision.");
    next.entries[key] = {
      ...(entry.status === "verified"
        ? {
            ...entry,
            raw: undefined,
            value: entry.state === "known" ? structuredClone(entry.value) : undefined,
          }
        : { ...before, status: entry.status, reason: entry.reason }),
      actor,
      at,
      revision: next.revision,
    };
    changes.push(f.label + " " + entry.status);
  }
  const active = activeFields(next);
  for (const { key } of c.decisions)
    if (!active.some((f) => f.key === key))
      throw Error("Review the controlling field before changing " + key + ".");
  for (const f of next.fields) {
    if (!active.includes(f) && next.entries[f.key]?.status === "verified")
      next.entries[f.key] = { ...next.entries[f.key], status: "suggested" };
  }
  if (c.op === "decide") next.reason = changes.join(", ");
  const values = valuesOf(next);
  if (values.basis === "range" && values.base_fee && values.upper_fee) {
    const lower = values.base_fee as Amount,
      upper = values.upper_fee as Amount;
    if (lower.currency === upper.currency && Number(lower.amount) > Number(upper.amount))
      throw Error("The upper bound is below the base fee.");
  }
  if (c.op === "agree") {
    if (values.basis === "range") throw Error("Record a definite amount before confirming an agreement.");
    const missing = missingTerms(next);
    if (missing.length) throw Error("Resolve " + missing.map((f) => f.label).join(", ") + ".");
    next.entries = Object.fromEntries(
      active
        .filter((f) => next.entries[f.key]?.status === "verified")
        .map((f) => [f.key, next.entries[f.key]]),
    );
  }
  return commit(
    {
      ...r,
      pending: r.pending && next.entries.base_fee?.status === "suggested",
      agreed: c.op === "agree" ? next.revision : r.agreed,
    },
    next,
  );
}

// A quoted mention is useful for triage. It never feeds offer(), sorting or playbook comparisons.
export function mentions(r: Commercial, message: SourceMessage, inbound: SourceMessage[] = []) {
  const agreed = agreement(r);
  const p = agreed ?? proposal(r);
  const empty = { mentionedOffer: "", publicationMention: "", deliveryMention: "", deliveryDate: "" };
  if (p.withdrawn || (!agreed && r.multiple)) return empty;
  const sources = [message, ...inbound];
  function quoted(term?: Term) {
    const evidence = term?.source;
    if (term?.status !== "suggested" || evidence?.kind !== "email" || !evidence.quote.trim()) return;
    const source = sources.find((s) => s.id === evidence.messageId);
    if (source?.message.includes(evidence.quote)) return { quote: evidence.quote, text: source.message };
  }
  const fee = quoted(p.entries.base_fee);
  const date = quoted(p.entries.publication);
  const values = valuesOf(p);
  const deadlines = (values.deliverables as Row[] | undefined)
    ?.map((row) => row.values.deadline)
    .filter((d): d is string => typeof d === "string" && !!d)
    .sort();
  const result = { ...empty, deliveryDate: deadlines?.[0] ?? "" };
  if (
    fee &&
    p.entries.base_fee.state === "known" &&
    parseFee(fee.quote) &&
    activeFields(p).some((field) => field.key === "base_fee")
  )
    result.mentionedOffer = fee.quote;
  if (date) {
    const before = date.text
      .slice(0, date.text.indexOf(date.quote))
      .split(/[.!?\n]/)
      .at(-1)!;
    // A brief can mention both dates in one sentence. Use the closest preceding cue.
    const publish = /\b(go(?:ing)? live|publish(?:ed|ing)?|post(?:ed|ing)?|publication)\b/gi;
    const deliver = /\b(deliver|submit|submission|delivery)\b/gi;
    const publicationIndex = Array.from(before.matchAll(publish)).at(-1)?.index ?? -1;
    const deliveryIndex = Array.from(before.matchAll(deliver)).at(-1)?.index ?? -1;
    if (publicationIndex > deliveryIndex) result.publicationMention = date.quote;
    else if (deliveryIndex > publicationIndex) result.deliveryMention = date.quote;
  }
  return result;
}

export function offer(r: Commercial) {
  const agreed = agreement(r);
  const current = agreed ?? proposal(r);
  const none = { fee: "", verifiedOffer: "", amount: -1, comparable: false };
  if (!agreed && r.multiple) return { ...none, fee: "Multiple options" };
  if (current.withdrawn) return none;
  const pending = !agreed && r.pending;
  const previous = pending
    ? r.history
        .slice()
        .reverse()
        .find(
          (p) =>
            p.position === "brand_proposal" &&
            p.option === current.option &&
            !p.withdrawn &&
            p.entries.base_fee?.status === "verified",
        )
    : undefined;
  if (pending && !previous) return { ...none, fee: "Review offer" };
  const p = previous ?? current;
  const v = valuesOf(p);
  const label = (k: string) =>
    describe(
      p.fields.find((f) => f.key === k)!,
      v[k],
    );
  const fee = label("base_fee");
  const base = v.base_fee as Amount | undefined;
  let summary = "";
  switch (v.basis) {
    case "flat":
      summary = fee;
      break;
    case "gift":
      summary = "Gifted";
      break;
    case "affiliate":
      if (v.commission) summary = label("commission") + " commission";
      break;
    case "hybrid":
      if (fee && v.commission) summary = fee + " + " + label("commission");
      break;
    case "retainer":
      if (fee) summary = fee + "/month";
      break;
    case "performance":
      if (v.payout && v.threshold && v.metric)
        summary = label("payout") + " per " + v.threshold + " " + v.metric;
      break;
    case "licensing":
      if (fee && v.license_length) summary = fee + " for " + label("license_length");
      break;
    case "event":
      if (fee) summary = fee + (v.travel === "yes" ? " + travel" : "");
      break;
    case "range":
      if (fee && v.upper_fee)
        summary =
          base?.currency === (v.upper_fee as Amount).currency
            ? fee + "–" + label("upper_fee")
            : "Multiple currencies";
      break;
    case "other":
      summary = label("other").slice(0, 42);
      break;
  }
  if (!summary)
    return {
      ...none,
      fee: p.entries.base_fee?.status === "suggested" || base || pending ? "Review offer" : "",
    };
  const comparable = !pending && base?.currency === "USD" && v.basis === "flat";
  const verifiedOffer = pending ? "" : summary + (agreed ? " agreed" : "");
  return {
    fee: pending ? "Previous " + summary + " · Review offer" : verifiedOffer,
    verifiedOffer,
    amount: comparable ? Number(base!.amount) : -1,
    comparable,
  };
}
