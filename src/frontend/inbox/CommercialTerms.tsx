import { useState } from "react";
import { useWorkspaceData } from "../services/workspace";
import { Button, Select } from "../components/ui";
import { FieldInput } from "./FieldInput";
import { threadMessages } from "./EmailMessage";
import { describe, types, type Field, type Value } from "./fields";
import {
  activeFields,
  agreement,
  missingTerms,
  optionsOf,
  proposal,
  revise,
  termText,
  type Term,
  type TermsCommand,
  type Revision,
} from "./terms";
import type { Inquiry, Edit } from "./model";

type Props = { m: Inquiry; save: (edit: Edit, message?: string) => boolean | void };
const names = {
  brand_proposal: "Brand proposal",
  creator_counter: "Creator counter",
  agreement: "Agreement",
};
function canCorrect(m: Inquiry) {
  return !!m.creatorId && m.canCorrectTerms && !m.flagged && !["Junk", "Closed"].includes(m.status);
}
export function canRecord(m: Inquiry) {
  return m.canHandle && canCorrect(m);
}
function snapshot(p: Revision) {
  return names[p.position] + " r" + p.revision + " · " + p.option;
}
export function TermHistory({ m, save }: Props) {
  const r = m.commercial;
  const [left, setLeft] = useState(Math.max(0, r.history.length - 2));
  const [right, setRight] = useState<number>();
  const a = r.history[left] ?? r.history[0],
    b = r.history[right ?? r.history.length - 1] ?? proposal(r);
  function select(p: Revision, change: (n: number) => void, label: string) {
    return (
      <div>
        <Select label={label} value={p.revision} onChange={(e) => change(Number(e.target.value))}>
          {r.history.map((v) => (
            <option key={v.revision} value={v.revision}>
              {snapshot(v)}
            </option>
          ))}
        </Select>
        <small>
          {p.actor} · {new Date(p.at).toLocaleString()} · Template v{p.version}
        </small>
        <p>{p.reason}</p>
      </div>
    );
  }
  function cell(p: Revision, key: string) {
    const f = p.fields.find((f) => f.key === key),
      t = p.entries[key];
    if (!t || !f) return <span>—</span>;
    const source = t.source;
    return (
      <div>
        <b>{f.label}</b>
        <div>
          {termText(f, t)} · {t.status}
        </div>
        <small>
          {source?.kind === "email" ? "“" + source.quote + "”" : source?.reason} {t.reason}
        </small>
        {canRecord(m) &&
          p.position === "brand_proposal" &&
          p.option === r.option &&
          t.status !== "retired" &&
          proposal(r).entries[key]?.status === "retired" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                save({ terms: { op: "restore", key, revision: p.revision } }, "Restored for review")
              }
            >
              Restore for review
            </Button>
          )}
      </div>
    );
  }
  return (
    <details className="termHistory">
      <summary>Commercial history · {r.history.length} versions</summary>
      <div className="valuePair">
        {select(a, setLeft, "Compare from")}
        {select(b, setRight, "Compare with")}
      </div>
      {Array.from(new Set([...Object.keys(a.entries), ...Object.keys(b.entries)])).map((key) => (
        <div
          key={key}
          className="valuePair"
          data-changed={JSON.stringify(a.entries[key]) !== JSON.stringify(b.entries[key])}
        >
          {cell(a, key)}
          {cell(b, key)}
        </div>
      ))}
    </details>
  );
}

type Mode = "decide" | "add" | "counter" | "agree" | "alternative";
function TermDialog({
  m,
  save,
  mode,
  field,
  close,
}: Props & { mode: Mode; field: Field; close: () => void }) {
  const r = m.commercial,
    p = proposal(r),
    before = p.entries[field.key];
  const writable = !p.withdrawn && (mode === "decide" ? canCorrect(m) : canRecord(m));
  const adding = mode === "add",
    packageReview = mode === "counter" || mode === "agree";
  const [revision] = useState(m.edit.revision ?? 0);
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const [custom, setCustom] = useState<Field>({
    key: "local_" + crypto.randomUUID().replaceAll("-", ""),
    label: "",
    type: "short_text",
  });
  const [choice, setChoice] = useState("");
  const f = adding ? { ...custom, label: label.trim() } : field;
  const [value, setValue] = useState<Value | undefined>(
    adding || mode === "counter" ? undefined : before?.value,
  );
  const [state, setState] = useState<Term["state"]>(
    before?.state === "not_applicable" && !adding ? "not_applicable" : "known",
  );
  const [reason, setReason] = useState("");
  const [carry, setCarry] = useState(false);
  const [basis, setBasis] = useState((p.entries.basis?.value as string) ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const [changeFee, setChangeFee] = useState(mode === "counter");
  const [action, setAction] = useState<Term["status"]>("verified");
  const messages = threadMessages(m).map((msg) => ({ ...msg, message: msg.text }));
  const original = before?.source;
  const [messageId, setMessageId] = useState(
    !packageReview && !adding && original?.kind === "email" ? original.messageId : "",
  );
  const [quote, setQuote] = useState(original?.kind === "email" ? original.quote : "");
  const msg = messages.find((x) => x.id === messageId);
  const index = quote ? (msg?.text.indexOf(quote) ?? -1) : -1;
  const decisions: Extract<TermsCommand, { op: "decide" }>["decisions"] = [];
  if (!packageReview || changeFee) {
    const entry: Term = {
      status: action,
      state,
      value,
      reason,
      source: messageId ? { kind: "email", messageId, quote } : { kind: "manual", reason },
    };
    if (f.key === "base_fee" && !p.entries.basis && basis && action === "verified")
      decisions.push({ key: "basis", entry: { ...entry, state: "known", value: basis } });
    decisions.push({ key: f.key, entry, field: adding ? f : undefined });
  }
  function submit() {
    try {
      const terms: TermsCommand =
        mode === "alternative"
          ? { op: mode, option: label }
          : packageReview
            ? { op: mode, decisions, reason, carry, confirmed }
            : { op: "decide", decisions, carry };
      revise(r, terms, "Preview", messages);
      if ((m.edit.revision ?? 0) !== revision)
        throw Error("This inquiry changed. Copy your edits and review the latest version before retrying.");
      if (save({ terms, expectedRevision: revision }, "Commercial history updated") === false)
        throw Error("Change unavailable. Review the current inquiry.");
      close();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const title =
    mode === "agree"
      ? r.agreed
        ? "Confirm amendment"
        : "Record agreement"
      : mode === "counter"
        ? "Record counter"
        : mode === "alternative"
          ? "New alternative"
          : adding
            ? "Add term"
            : field.label;
  return (
    <dialog
      className="workflowDialog termDialog"
      aria-label={title}
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      onClose={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <header>
          <small>
            #{m.number} · {m.brand} · {snapshot(p)}
          </small>
          <h3>{title}</h3>
        </header>
        {mode === "alternative" ? (
          <label>
            Option name
            <input required value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
        ) : (
          <>
            {packageReview && (
              <>
                <p>
                  {mode === "agree"
                    ? "Confirm exactly what both parties accepted. Deal stage and reply stay separate."
                    : "Record your proposed terms. This does not change the brand’s offer or send a message."}
                </p>
                <dl>
                  {activeFields(p).map((d) => (
                    <div key={d.key}>
                      <dt>{d.label}</dt>
                      <dd>
                        {changeFee && d.key === "base_fee"
                          ? describe(d, value)
                          : termText(d, p.entries[d.key])}{" "}
                        <small>{d.key === "base_fee" && changeFee ? "New" : p.entries[d.key]?.status}</small>
                      </dd>
                    </div>
                  ))}
                </dl>
                {activeFields(p).some((d) => d.key === "base_fee") && (
                  <label>
                    <input
                      type="checkbox"
                      checked={changeFee}
                      onChange={(e) => setChangeFee(e.target.checked)}
                    />{" "}
                    Change base fee for this {mode === "agree" ? "agreement" : "counter"}
                  </label>
                )}
              </>
            )}
            {adding && (
              <>
                <label>
                  Label
                  <input required value={label} onChange={(e) => setLabel(e.target.value)} />
                </label>
                <label>
                  Control
                  <Select
                    value={custom.type}
                    onChange={(e) => {
                      const type = e.target.value as Field["type"];
                      setValue(undefined);
                      setChoice("");
                      setCustom({
                        key: custom.key,
                        label,
                        type,
                        ...(type === "group"
                          ? {
                              children: [
                                {
                                  key: "description",
                                  type: "long_text",
                                  label: "Description",
                                  required: true,
                                },
                              ],
                            }
                          : {}),
                      });
                    }}
                  >
                    {types.map((t) => (
                      <option key={t} value={t}>
                        {t.replaceAll("_", " ")}
                      </option>
                    ))}
                  </Select>
                </label>
                {custom.type === "number" && (
                  <label>
                    Unit
                    <input
                      required
                      value={custom.unit ?? ""}
                      onChange={(e) => setCustom({ ...custom, unit: e.target.value })}
                    />
                  </label>
                )}
                {custom.type.endsWith("_select") && (
                  <label>
                    Options, separated by commas
                    <input
                      required
                      value={choice}
                      onChange={(e) => {
                        setChoice(e.target.value);
                        setValue(undefined);
                        setCustom({
                          ...custom,
                          options: e.target.value
                            .split(",")
                            .map((s, i) => ({ id: "o_" + i, label: s.trim() })),
                        });
                      }}
                    />
                  </label>
                )}
                <small>Applies only to this inquiry and proposal.</small>
              </>
            )}
            {!adding && !packageReview && before && (
              <div className="termOrigin">
                <b>
                  {before.status} · {termText(f, before)}
                </b>
                <small>
                  {before.actor ?? "Deal Desk"}
                  {before.at && " · " + new Date(before.at).toLocaleString()}{" "}
                  {original?.kind === "manual" && " · " + original.reason} {before.reason}
                </small>
                {original?.kind === "email" && <blockquote>“{original.quote}”</blockquote>}
                {field.key === "publication" && before?.status === "suggested" && !m.publicationMention && (
                  <p>
                    {m.deliveryMention
                      ? "This appears to be a delivery deadline. Record it under Deliverables."
                      : "The email does not identify this as a publication date."}{" "}
                    Verify only if the posting date is confirmed.
                  </p>
                )}
                {writable && m.canHandle && (
                  <label>
                    Decision
                    <Select value={action} onChange={(e) => setAction(e.target.value as Term["status"])}>
                      <option value="verified">Verify or correct</option>
                      {before.status === "suggested" && <option value="rejected">Reject suggestion</option>}
                      <option value="retired">Retire term</option>
                    </Select>
                  </label>
                )}
              </div>
            )}
            {writable && (!packageReview || changeFee) && action === "verified" && (
              <>
                {!packageReview && (
                  <label>
                    Value state
                    <Select value={state} onChange={(e) => setState(e.target.value as Term["state"])}>
                      <option value="known">Known</option>
                      <option value="unknown">Unknown</option>
                      <option value="not_applicable">Not applicable</option>
                    </Select>
                  </label>
                )}
                {f.key === "base_fee" && !p.entries.basis && (
                  <FieldInput
                    field={p.fields.find((d) => d.key === "basis")!}
                    value={basis}
                    change={(v) => setBasis(String(v))}
                  />
                )}
                {state === "known" && <FieldInput field={f} value={value} change={setValue} />}
                {f.description && <small>{f.description}</small>}
                {before && !adding && state === "known" && value && (
                  <small>New value · {describe(f, value)}</small>
                )}
              </>
            )}
            {!packageReview && action === "verified" && (
              <label>
                Source
                <Select
                  disabled={!writable}
                  value={messageId}
                  onChange={(e) => {
                    setMessageId(e.target.value);
                    setQuote("");
                  }}
                >
                  <option value="">Manual entry</option>
                  {messages
                    .filter((s) => !s.outgoing)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.sender} · {new Date(s.sentAt).toLocaleString()}
                      </option>
                    ))}
                </Select>
              </label>
            )}
            {messageId && action === "verified" && (
              <>
                <label>
                  Exact quote
                  <textarea
                    rows={2}
                    readOnly={!writable}
                    value={quote}
                    onChange={(e) => setQuote(e.target.value)}
                  />
                </label>
                <details className="sourceQuote">
                  <summary>View source message</summary>
                  <p>
                    {!msg ? (
                      "Source unavailable"
                    ) : index < 0 ? (
                      msg.text
                    ) : (
                      <>
                        {msg.text.slice(0, index)}
                        <mark>{quote}</mark>
                        {msg.text.slice(index + quote.length)}
                      </>
                    )}
                  </p>
                </details>
              </>
            )}
            {writable && (
              <label>
                {packageReview
                  ? "Supporting evidence"
                  : !messageId
                    ? "Source and reason"
                    : "Correction reason"}
                <textarea
                  required={packageReview || !messageId || action !== "verified"}
                  value={reason}
                  rows={2}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            )}
            {(r.pending || packageReview) && writable && (
              <label>
                <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} /> I
                reviewed and retained the unchanged terms.
              </label>
            )}
            {packageReview && (
              <label>
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{" "}
                {mode === "agree" ? "Both parties agreed to this exact package." : "I confirm this counter."}
              </label>
            )}
          </>
        )}
        {m.edit.approval && writable && <small>Saving withdraws the current approval or request.</small>}
        {error && <p role="alert">{error}</p>}
        <footer className="tools">
          {(writable || mode === "alternative") && (
            <Button size="sm" type="submit">
              {packageReview ? title : "Save"}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={close}>
            {writable ? "Cancel" : "Close"}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
export function CommercialTerms({
  m,
  save,
  review,
  endReview,
}: Props & { review: boolean; endReview: () => void }) {
  const r = m.commercial,
    p = proposal(r),
    a = agreement(r),
    writable = canRecord(m),
    correctable = canCorrect(m);
  const [editor, setEditor] = useState<{ field: Field; mode: Mode }>();
  const [view, setView] = useState<"summary" | "edit" | "review">("summary");
  const { layout } = useWorkspaceData();
  const fields = activeFields(p);
  const suggestions = p.withdrawn ? [] : fields.filter((f) => p.entries[f.key]?.status === "suggested");
  const display = a ?? p;
  const available = activeFields(display).filter((f) => {
    const term = display.entries[f.key];
    return term?.status === "suggested"
      ? !!term.raw || term.state === "known"
      : term?.status === "verified" && term.state === "known";
  });
  const order = Object.hasOwn(layout.summaries, m.kind) ? layout.summaries[m.kind] : undefined;
  const summary = order
    ? available
        .filter((f) => order.includes(f.key))
        .sort((left, right) => order.indexOf(left.key) - order.indexOf(right.key))
    : available;
  function label(f: Field) {
    if (f.key === "publication" && display.entries.publication?.status === "suggested") {
      if (m.deliveryMention) return "Delivery deadline";
      if (!m.publicationMention) return "Date mentioned";
    }
    return f.label;
  }
  const fee = p.fields.find((f) => f.key === "base_fee")!;
  function open(mode: Mode, field = fee) {
    setEditor({ mode, field });
  }
  const choice = optionsOf(r).filter((o) => !proposal(r, o).withdrawn);
  return (
    <section className="terms">
      <div className="detailHeading">
        <h4>Commercial terms</h4>
        <button className="plain" onClick={() => setView(view === "summary" ? "edit" : "summary")}>
          {view === "summary" ? (correctable ? "Edit" : "View all") : "Done"}
        </button>
      </div>
      {view === "summary" ? (
        <>
          {a && <small>Agreed terms</small>}
          {!a && (p.withdrawn || r.multiple) ? (
            <p>{p.withdrawn ? "Proposal withdrawn" : "Multiple proposal options"}</p>
          ) : summary.length ? (
            <dl>
              {summary.map((f) => (
                <div key={f.key}>
                  <dt>{label(f)}</dt>
                  <dd>
                    {termText(f, display.entries[f.key])}
                    {display.entries[f.key].status === "suggested" &&
                      summary.some((field) => display.entries[field.key].status === "verified") && (
                        <small>Suggested</small>
                      )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <small>{available.length ? "Values hidden by layout" : "No terms recorded"}</small>
          )}
          {r.pending && <small>A newer proposal needs review.</small>}
          {!!suggestions.length && !r.multiple && (
            <div className="detailHeading">
              <small>
                {suggestions.length} suggested {suggestions.length === 1 ? "value" : "values"}
              </small>
              <button className="plain" onClick={() => setView("review")}>
                Review
              </button>
            </div>
          )}
        </>
      ) : view === "review" ? (
        <div className="termRows">
          {suggestions.length === 0 && <small>All suggestions reviewed.</small>}
          {suggestions.map((f) => {
            const entry = p.entries[f.key];
            return (
              <button className="plain" key={f.key} onClick={() => open("decide", f)}>
                <span>{label(f)}</span>
                <span>
                  {termText(f, entry)}
                  <small>
                    {entry.source?.kind === "email" ? "In email · “" + entry.source.quote + "”" : "Suggested"}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <>
          {a && (
            <details>
              <summary>Agreement r{a.revision}</summary>
              <dl>
                {activeFields(a)
                  .filter((f) => a.entries[f.key])
                  .map((f) => (
                    <div key={f.key}>
                      <dt>{f.label}</dt>
                      <dd>{termText(f, a.entries[f.key])}</dd>
                    </div>
                  ))}
              </dl>
            </details>
          )}
          <small>
            {snapshot(p)} {p.withdrawn ? "· Withdrawn" : r.pending ? "· Review changes" : ""}
          </small>
          {r.multiple && writable && (
            <label>
              Choose proposal
              <Select
                value=""
                onChange={(e) =>
                  save({ terms: { op: "choose", option: e.target.value } }, "Selected proposal")
                }
              >
                <option value="">Multiple options</option>
                {choice.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </Select>
            </label>
          )}
          {!p.withdrawn && (
            <div className="termRows">
              {fields
                .filter((f) => f.required || p.entries[f.key] || correctable)
                .map((f) => {
                  const entry = p.entries[f.key];
                  return (
                    <button
                      className="plain"
                      key={f.key}
                      onClick={() => open("decide", f)}
                      disabled={!correctable && !entry}
                    >
                      <span>{f.label}</span>
                      <span>
                        {termText(f, entry)}
                        {entry && <small>{entry.status}</small>}
                      </span>
                    </button>
                  );
                })}
            </div>
          )}
          {writable && (
            <>
              {!p.withdrawn && (
                <>
                  <div className="tools">
                    <Button size="sm" variant="secondary" onClick={() => open("add")}>
                      Add term
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => open("counter")}>
                      Record counter
                    </Button>
                  </div>
                  <details>
                    <summary>Agreement review · {missingTerms(p).length} unresolved</summary>
                    <p>
                      {missingTerms(p)
                        .map((f) => f.label)
                        .join(", ") || "Ready for confirmation"}
                    </p>
                    <Button size="sm" onClick={() => open("agree")}>
                      {a ? "Record amendment" : "Record agreement"}
                    </Button>
                  </details>
                </>
              )}
              <details>
                <summary>Proposal options</summary>
                {choice
                  .filter((o) => o !== r.option)
                  .map((o) => (
                    <Button
                      key={o}
                      size="sm"
                      variant="ghost"
                      onClick={() => save({ terms: { op: "choose", option: o } }, "Selected " + o)}
                    >
                      Select {o}
                    </Button>
                  ))}
                <Button size="sm" variant="ghost" onClick={() => open("alternative")}>
                  Add alternative
                </Button>
                {!p.withdrawn && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (confirm("Withdraw this offer? The revision stays in History."))
                        save({ terms: { op: "withdraw", option: r.option } }, "Offer withdrawn");
                    }}
                  >
                    Withdraw offer
                  </Button>
                )}
                {r.pending && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const reason = prompt("Why should the previous verified offer stand?");
                      if (reason) save({ terms: { op: "retain", reason } }, "Previous proposal retained");
                    }}
                  >
                    Keep previous offer
                  </Button>
                )}
              </details>
            </>
          )}
        </>
      )}
      {(editor || review) && (
        <TermDialog
          {...(editor ?? { mode: "agree", field: fee })}
          m={m}
          save={save}
          close={() => {
            setEditor(undefined);
            endReview();
          }}
        />
      )}
    </section>
  );
}
