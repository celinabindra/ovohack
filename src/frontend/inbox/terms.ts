import {
  currencies,
  offerField,
  standardDefaults,
  describe,
  standard,
  valid,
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
export type Revision = {
  revision: number;
  entries: Entries;
  fields: Field[];
  version: number;
  actor: string;
  at: string;
  reason: string;
  previous?: number;
};
export type Commercial = { template: Template; history: Revision[] };
export type SourceMessage = { id: string; message: string; sentAt: string; outgoing?: boolean };
export type TermsCommand =
  | { op: "decide"; decisions: { key: string; entry: Term }[] }
  | { op: "restore"; revision: number; key: string };

export function currentTerms(record: Commercial) {
  return record.history.at(-1)!;
}
function collectValues(p: Revision, verified: boolean, allowed?: Set<string>): Values {
  return Object.fromEntries(
    Object.entries(p.entries)
      .filter(
        ([key, t]) =>
          (!allowed || allowed.has(key)) &&
          t.state === "known" &&
          (t.status === "verified" || (!verified && t.status === "suggested")),
      )
      .map(([k, t]) => [k, t.value]),
  );
}
export function activeFields(p: Revision, kind?: string) {
  const values = collectValues(p, false);
  const fields = p.fields.filter(
    (f) => !f.inquiryTypes || kind === undefined || f.inquiryTypes.includes(kind),
  );
  return fields.filter((f) => visible(fields, values, f));
}
export function valuesOf(p: Revision, verified = true, kind?: string): Values {
  const allowed = kind === undefined ? undefined : new Set(activeFields(p, kind).map((f) => f.key));
  return collectValues(p, verified, allowed);
}
export function termText(f: Field, t?: Term) {
  if (!t || t.status === "retired") return "Unknown";
  return t.state === "not_applicable" ? "Not applicable" : (t.raw ?? (describe(f, t.value) || "Unknown"));
}
type Analysis = {
  kind?: string;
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

function parseFee(raw: string): Amount | undefined {
  const match = feePattern.exec(raw);
  if (!match || match[0] !== raw) return;
  return { amount: (match[2] ?? match[3]).replaceAll(",", ""), currency: match[1] ?? match[4] ?? "" };
}

export function suggestedValues(
  a: Analysis | undefined,
  source: SourceMessage,
  template: Template = standard,
): Entries {
  const entries: Entries = {};
  const suggest = (key: string, raw: string | undefined, value?: Value) => {
    if (!raw || !template.fields.some((f) => f.key === key && !f.retired && f.extraction !== false)) return;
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
    const field = offerField(template.fields);
    if (field) suggest(field.key, a.fee, parseFee(a.fee));
    suggest("deliverables", a.work, [{ id: source.id + "-work", values: { item: a.work } }]);
    suggest("publication", a.date);
    suggest(
      "rights",
      a.rights,
      template.fields.find((f) => f.key === "rights")?.options?.find((o) => o.label === a.rights)?.id,
    );
    suggest("exclusivity", a.exclusive, a.exclusive);
    suggest("payment", a.payment, a.payment);
  }
  return entries;
}
export function initialTerms(message: SourceMessage, a?: Analysis, template = standard): Commercial {
  return {
    template,
    history: [
      {
        actor: "Deal Desk",
        at: message.sentAt,
        reason: "Original inquiry",
        revision: 0,
        entries: suggestedValues(a, message, template),
        fields: template.fields,
        version: template.version,
      },
    ],
  };
}
export function missingTerms(p: Revision, kind?: string): Field[] {
  const known = valuesOf(p);
  return activeFields(p, kind).filter((f) => {
    const t = p.entries[f.key];
    if (!f.required && (!t || t.state === "unknown")) return false;
    if (t?.status === "verified" && t.state === "not_applicable")
      return !!f.when || ["basis", "deliverables"].includes(f.key);
    if (!f.required && ["rejected", "retired"].includes(t?.status)) return false;
    return t?.status !== "verified" || !valid(f, known[f.key]);
  });
}
export function revise(
  r: Commercial,
  c: TermsCommand,
  actor: string,
  sources: SourceMessage[],
  at = new Date().toISOString(),
  kind?: string,
): Commercial {
  const old = currentTerms(r);
  const next: Revision = {
    ...old,
    entries: { ...old.entries },
    previous: old.revision,
    actor,
    at,
    revision: r.history.length,
    reason: "",
  };
  if (c.op === "restore") {
    const item = r.history.find((p) => p.revision === c.revision);
    const entry = item?.entries[c.key];
    const field = activeFields(old, kind).find((f) => f.key === c.key);
    if (
      !field ||
      !entry ||
      entry.status === "retired" ||
      old.entries[c.key]?.status !== "retired" ||
      item?.version !== old.version ||
      (entry.status === "verified" && entry.state === "known" && !valid(field, entry.value))
    )
      throw Error("This value cannot be restored.");
    next.entries[c.key] = { ...entry, actor, at, revision: next.revision };
    next.reason = "Restored " + field.label + " · " + termText(field, entry);
    return appendRevision(r, next, kind);
  }
  if (c.op !== "decide" || !c.decisions.length) throw Error("Select a term.");
  const changes: string[] = [];
  const seen = new Set<string>();
  for (const decision of c.decisions) {
    const { key, entry } = decision;
    const f = r.template.fields.find((d) => d.key === key && !d.retired);
    if (!f || "field" in decision || seen.has(key)) throw Error("Choose a term from the published template.");
    seen.add(key);
    const stamp = { actor, at, revision: next.revision };
    if (entry.status === "verified") {
      if (
        !["known", "unknown", "not_applicable"].includes(entry.state) ||
        (entry.state === "known" && !valid(f, entry.value))
      )
        throw Error("Invalid " + f.type + " data for " + f.key + ".");
      const src = entry.source;
      if (
        src &&
        src.kind === "email" &&
        (!src.quote.trim() ||
          !sources.some((s) => s.id === src.messageId && s.message.includes(src.quote) && !s.outgoing))
      )
        throw Error("The quote does not match the message.");
      next.entries[key] = {
        status: entry.status,
        state: entry.state,
        ...(src && { source: src }),
        value: entry.state === "known" ? structuredClone(entry.value) : undefined,
        ...stamp,
      };
      const before = old.entries[key];
      const added = !before || ["retired", "rejected"].includes(before.status);
      if (
        !added &&
        before.status === "verified" &&
        before.state === entry.state &&
        JSON.stringify(before.value) === JSON.stringify(entry.value)
      )
        continue;
      changes.push(
        (added ? "Added " : "Updated ") +
          f.label +
          " · " +
          (added ? "" : termText(f, before) + " → ") +
          termText(f, next.entries[key]),
      );
    } else {
      const before = old.entries[key];
      if (!before || before.status === "retired" || !["retired", "rejected"].includes(entry.status))
        throw Error("Choose an existing term to remove.");
      next.entries[key] = { status: entry.status, state: "unknown", ...stamp };
      changes.push("Removed " + f.label + " · " + termText(f, before));
    }
  }
  const active = activeFields(next, kind);
  for (const { key } of c.decisions)
    if (!active.some((f) => f.key === key))
      throw Error("Review the controlling field before changing " + key + ".");
  if (!changes.length) return r;
  next.reason = changes.join(", ");
  return appendRevision(r, next, kind);
}

function appendRevision(r: Commercial, next: Revision, kind?: string) {
  const values = valuesOf(next, true, kind);
  const field = offerField(next.fields);
  if (values.basis === "range" && field && values[field.key] && values.upper_fee) {
    const lower = values[field.key] as Amount,
      upper = values.upper_fee as Amount;
    if (lower.currency === upper.currency && Number(lower.amount) > Number(upper.amount))
      throw Error("The upper bound is below the lower bound.");
  }
  return { template: r.template, history: [...r.history, next] };
}

// A quoted mention is useful for triage. It never feeds offer(), sorting or playbook comparisons.
export function mentions(
  r: Commercial,
  message: SourceMessage,
  inbound: SourceMessage[] = [],
  kind?: string,
) {
  const p = currentTerms(r);
  const empty = { mentionedOffer: "", publicationMention: "", deliveryMention: "", deliveryDate: "" };
  const sources = [message, ...inbound];
  function quoted(term?: Term) {
    const evidence = term?.source;
    if (term?.status !== "suggested" || evidence?.kind !== "email" || !evidence.quote.trim()) return;
    const source = sources.find((s) => s.id === evidence.messageId);
    if (source?.message.includes(evidence.quote)) return { quote: evidence.quote, text: source.message };
  }
  const fields = activeFields(p, kind);
  const field = offerField(p.fields);
  const entry = field && fields.includes(field) ? p.entries[field.key] : undefined;
  const fee = quoted(entry);
  const date = fields.some((f) => f.key === "publication") && quoted(p.entries.publication);
  const values = valuesOf(p, true, kind);
  const deadlines = (values.deliverables as Row[] | undefined)
    ?.map((row) => row.values.deadline)
    .filter((d): d is string => typeof d === "string" && !!d)
    .sort();
  const result = { ...empty, deliveryDate: deadlines?.[0] ?? "" };
  if (fee && entry?.state === "known" && parseFee(fee.quote))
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

export function offer(r: Commercial, kind?: string, comparisonCurrency = standardDefaults.currency) {
  const p = currentTerms(r);
  const v = valuesOf(p, true, kind);
  const label = (k: string) =>
    describe(
      p.fields.find((f) => f.key === k)!,
      v[k],
    );
  const field = offerField(p.fields);
  const fee = field ? label(field.key) : "";
  const base = field ? v[field.key] as Amount | undefined : undefined;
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
  if (!v.basis && fee) summary = fee;
  const flatFee = !v.basis || v.basis === "flat" ? base : undefined;
  const comparable = flatFee?.currency === comparisonCurrency;
  return {
    fee: summary,
    verifiedOffer: summary,
    flatFee,
    amount: comparable ? Number(flatFee.amount) : -1,
    comparable,
  };
}
