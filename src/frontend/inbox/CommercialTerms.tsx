import { useEffect, useRef, useState } from "react";
import { CircleMinus, Plus } from "lucide-react";
import { FieldInput } from "./FieldInput";
import { SuggestControl } from "./SuggestControl";
import { useWorkspaceData } from "../services/workspaceStore";
import { emptyValue, initialValue, prepareTerm, valid } from "./termFieldRules";
import { activeFields, currentTerms, termText } from "./termValues";
import { deliveryPending } from "./inquiryWorkflow";
import type { Field, Value, TermDefaults } from "../models/termFields";
import type { Term, TermsCommand } from "../models/commercialTerms";
import type { Inquiry, Edit } from "../models/inquiry";

type Props = { m: Inquiry; save: (edit: Edit, message?: string) => boolean | void };

function canCorrect(m: Inquiry) {
  return (
    !!m.creatorId &&
    !deliveryPending(m.edit) &&
    m.canCorrectTerms &&
    !m.flagged &&
    !["Spam", "Closed"].includes(m.status)
  );
}
export function canRecord(m: Inquiry) {
  return m.canHandle && canCorrect(m);
}

function decision(f: Field, entry: Term): TermsCommand {
  return { op: "decide", decisions: [{ key: f.key, entry }] };
}

function TermRow({
  m,
  save,
  field,
  entry,
  remove,
  focus,
  defaults,
}: Props & {
  field: Field;
  entry: Term;
  remove: () => void;
  focus: boolean;
  defaults: TermDefaults;
}) {
  const control = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Value>();
  const [empty] = useState(() => emptyValue(field, defaults));
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const editable = canCorrect(m);
  const removeLabel =
    field.type === "group" ? "Remove entire " + field.label + " term" : "Remove " + field.label;
  useEffect(() => {
    if (focus) control.current?.querySelector<HTMLElement>("input,select,textarea,summary")?.focus();
  }, [focus]);

  function discard() {
    setDraft(undefined);
    setError("");
    setIssues({});
  }
  function commit(input = draft, source?: Term["source"] | null) {
    if (input === undefined) return;
    const { value, errors } = prepareTerm(field, input, entry.value);
    setIssues(errors);
    if (Object.keys(errors).length) return;
    const placeholders = field.type === "group" && JSON.stringify(value) !== JSON.stringify(input);
    if (placeholders && JSON.stringify(value) === JSON.stringify(entry.value)) return;
    if (entry.status === "verified" && JSON.stringify(entry.value) === JSON.stringify(value)) {
      discard();
      return;
    }
    const terms = decision(field, {
      status: "verified",
      state: value === undefined ? "unknown" : "known",
      value,
      ...(source && { source }),
    });
    if (save({ terms }) === false) setError("Unable to save. Check the inquiry and try again.");
    else if (!placeholders) discard();
  }
  const suggest = editable && draft === undefined && (
    <SuggestControl m={m} field={field} accept={commit} />
  );
  return (
    <div className={"termRow" + (field.type === "group" ? " nested" : "")}>
      <span className="termLabel">
        {field.label}
        {field.type === "group" && suggest}
      </span>
      <div
        className="termControl"
        ref={control}
        onBlur={(e) => {
          if (e.target.closest(".valuePair, [data-money]")?.contains(e.relatedTarget)) return;
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (draft !== undefined) e.preventDefault();
            e.stopPropagation();
            discard();
            const multi = e.target instanceof HTMLElement && e.target.closest("details");
            if (multi) multi.open = false;
          } else if (
            e.key === "Enter" &&
            e.target instanceof HTMLInputElement &&
            e.target.type !== "checkbox"
          ) {
            e.preventDefault();
            e.target.blur();
          }
        }}
      >
        {editable ? (
          <FieldInput
            field={field}
            issues={issues}
            defaults={defaults}
            value={draft ?? entry.value ?? (entry.status === "verified" ? empty : undefined)}
            raw={draft === undefined ? entry.raw : undefined}
            change={(value, immediate) => {
              setError("");
              setDraft(value);
              if (immediate) commit(value);
              else if (Object.keys(issues).length) setIssues(prepareTerm(field, value, entry.value).errors);
            }}
          />
        ) : (
          termText(field, entry)
        )}
        {field.type !== "group" && suggest}
        {error && <small role="alert">{error}</small>}
      </div>
      {canRecord(m) && (
        <button
          className="removeTerm"
          type="button"
          title={removeLabel}
          aria-label={removeLabel}
          onMouseDown={(e) => e.preventDefault()}
          onClick={remove}
        >
          <CircleMinus />
        </button>
      )}
    </div>
  );
}

function AddTerm({ fields, add }: { fields: Field[]; add: (field: Field) => void }) {
  const [query, setQuery] = useState("");
  const menu = useRef<HTMLDetailsElement>(null);
  const matches = fields.filter((f) => f.label.toLowerCase().includes(query.trim().toLowerCase()));
  function close() {
    menu.current!.open = false;
    menu.current!.querySelector("summary")?.focus();
  }
  return (
    <details
      className="addTerm"
      ref={menu}
      onToggle={(e) => {
        if (e.currentTarget.open) e.currentTarget.querySelector("input")?.focus();
        else setQuery("");
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <summary aria-label="Add term">
        <Plus /> Add
      </summary>
      <div className="termPicker">
        <input
          type="search"
          placeholder="Search terms"
          aria-label="Search terms"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div>
          {matches.map((f) => (
            <button
              key={f.key}
              type="button"
              className="plain"
              onClick={() => {
                close();
                add(f);
              }}
            >
              {f.label}
            </button>
          ))}
          {!matches.length && <p>No matching terms.</p>}
        </div>
      </div>
    </details>
  );
}

export function CommercialTerms({ m, save }: Props) {
  const { layout } = useWorkspaceData();
  const [focused, setFocused] = useState("");
  const [removed, setRemoved] = useState<{ field: Field; revision: number }>();
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(undefined), 6500);
    return () => clearTimeout(timer);
  }, [removed]);

  const p = currentTerms(m.commercial);
  const fields = activeFields(p, m.kind);
  const order = layout.summaries[m.kind] ?? [];
  const included = (f: Field) => ["suggested", "verified"].includes(p.entries[f.key]?.status);
  const rank = (f: Field) => (order.includes(f.key) ? order.indexOf(f.key) : order.length);
  const rows = fields.filter(included).sort((a, b) => rank(a) - rank(b));
  const unused = fields.filter((f) => !included(f));
  function add(field: Field) {
    const value = initialValue(field, layout.defaults);
    const entry: Term = valid(field, value)
      ? { status: "verified", state: "known", value }
      : { status: "verified", state: "unknown" };
    if (save({ terms: decision(field, entry) }) === false) return;
    setFocused(field.key);
    if (removed?.field.key === field.key) setRemoved(undefined);
  }
  function remove(field: Field) {
    if (save({ terms: decision(field, { status: "retired", state: "unknown" }) }) === false) return;
    setRemoved({ field, revision: p.revision });
    setFocused("");
  }
  return (
    <section className="terms">
      <div className="termHeading">
        <h4>Commercial terms</h4>
        {removed && canRecord(m) && fields.some((f) => f.key === removed.field.key && !included(f)) && (
          <div className="undoTerm" role="status">
            <button
              type="button"
              className="plain"
              title={`Undo removal of ${removed.field.label}`}
              onClick={() => {
                const terms: TermsCommand = {
                  op: "restore",
                  key: removed.field.key,
                  revision: removed.revision,
                };
                if (save({ terms }) !== false) setRemoved(undefined);
              }}
            >
              Undo
            </button>
          </div>
        )}
        {canCorrect(m) && unused.length > 0 && <AddTerm fields={unused} add={add} />}
      </div>
      {!rows.length && (
        <p>{canCorrect(m) ? "Add a term to enter a value or request a suggestion." : "No terms added."}</p>
      )}
      {rows.map((field) => (
        <TermRow
          key={field.key}
          field={field}
          entry={p.entries[field.key]}
          m={m}
          save={save}
          defaults={layout.defaults}
          focus={focused === field.key}
          remove={() => remove(field)}
        />
      ))}
    </section>
  );
}
