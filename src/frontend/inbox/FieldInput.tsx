import { useId } from "react";
import { CircleMinus, Plus, ChevronDown } from "lucide-react";
import { MoneyInput, Select } from "../components/ui";
import { fieldCurrencies, fieldUnits, emptyValue, visible, newRow } from "./termFieldRules";
import { standardDefaults } from "../models/api.generated";
import type { Field, Value, Row, TermDefaults, Amount, Duration } from "../models/termFields";

type Props = {
  field: Field;
  value?: Value;
  raw?: string;
  nested?: boolean;
  issues?: Record<string, string>;
  path?: string;
  defaults?: TermDefaults;
  change: (value: Value, immediate?: boolean) => void;
};

export function FieldInput(props: Props) {
  const id = useId();
  const error = props.issues?.[props.path ?? props.field.key];
  return (
    <>
      <Control {...props} errorId={error ? id : undefined} />
      {error && (
        <small id={id} role="alert">
          {error}
        </small>
      )}
    </>
  );
}

function Control({
  field: f,
  value,
  raw,
  nested,
  change,
  defaults = standardDefaults,
  path = f.key,
  issues,
  errorId,
}: Props & { errorId?: string }) {
  const validation = { "aria-invalid": errorId ? true : undefined, "aria-describedby": errorId };
  const text = typeof value === "string" ? value : "";
  const choices = f.options?.filter((o) => !o.retired) ?? [];
  const label = f.label;
  if (f.type === "group") {
    const rows = (value ?? []) as Row[];
    const children = f.children!;
    const ordered = f.titleField
      ? [...children].sort((a, b) => Number(b.key === f.titleField) - Number(a.key === f.titleField))
      : children;
    const item = f.key === "deliverables" ? "deliverable" : "item";
    const addLabel = item === "deliverable" ? "Add deliverable" : "Add item to " + label;
    return (
      <div className="termGroup">
        {(!rows.length || f.repeatable !== false) && (
          <button
            type="button"
            className="plain addGroup"
            title={addLabel}
            aria-label={addLabel}
            onClick={(event) => {
              const group = event.currentTarget.parentElement;
              change([...rows, newRow(f, defaults)], true);
              requestAnimationFrame(() =>
                group
                  ?.querySelector<HTMLElement>(
                    ":scope > .termGroupItem:last-of-type :is(input,select,textarea,summary)",
                  )
                  ?.focus(),
              );
            }}
          >
            <Plus />
          </button>
        )}
        {rows.map((row, index) => (
          <div key={row.id} className="termGroupItem" role="group" aria-label={label + " " + (index + 1)}>
            {(rows.length > 1 || (nested && !f.required)) && (
              <button
                type="button"
                className="removeTerm"
                title={"Remove " + item + " " + (index + 1)}
                aria-label={"Remove " + item + " " + (index + 1)}
                onClick={() =>
                  change(
                    rows.filter((r) => r.id !== row.id),
                    true,
                  )
                }
              >
                <CircleMinus />
              </button>
            )}
            {ordered
              .filter((child) => visible(children, row.values, child))
              .map((child) => (
                <div
                  key={child.key}
                  className={"termChild" + (child.type === "group" ? " nested" : "")}
                >
                  <span>{child.label}</span>
                  <div className="termControl">
                    <FieldInput
                      nested
                      issues={issues}
                      path={path + "/" + row.id + "/" + child.key}
                      field={child}
                      value={row.values[child.key]}
                      defaults={defaults}
                      change={(next, immediate) => {
                        const values = { ...row.values };
                        if (typeof next === "string" ? !next.trim() : Array.isArray(next) && !next.length)
                          delete values[child.key];
                        else values[child.key] = next;
                        change(
                          rows.map((r) => (r.id === row.id ? { ...row, values } : r)),
                          immediate,
                        );
                      }}
                    />
                  </div>
                </div>
              ))}
          </div>
        ))}
      </div>
    );
  }
  if (f.type === "money") {
    const { amount, currency } = (value ?? emptyValue(f, defaults)) as Amount;
    return (
      <MoneyInput
        label={label}
        amount={amount}
        currency={currency}
        currencies={fieldCurrencies(f)}
        errorId={errorId}
        onAmount={(next) => change(nested && !next ? "" : { amount: next, currency })}
        onCurrency={(next) => change({ amount, currency: next }, !!amount.trim())}
      />
    );
  }
  if (f.type === "duration") {
    const { count, unit } = (value ?? emptyValue(f, defaults)) as Duration;
    const units = fieldUnits(f);
    return (
      <div className="valuePair">
        <input
          aria-label={label}
          {...validation}
          inputMode="numeric"
          placeholder="Count"
          value={count}
          onChange={(e) => change(nested && !e.target.value ? "" : { count: e.target.value, unit })}
        />
        <Select
          label={label + " unit"}
          disabled={units.length === 1 && units.includes(unit)}
          value={unit}
          onChange={(e) => change({ count, unit: e.target.value })}
        >
          {units.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </Select>
      </div>
    );
  }
  if (f.type === "single_select" || f.type === "boolean") {
    const options =
      f.type === "boolean"
        ? [
            { id: "yes", label: "Yes" },
            { id: "no", label: "No" },
          ]
        : choices;
    return (
      <Select {...validation} label={label} value={text} onChange={(e) => change(e.target.value, true)}>
        <option value="" disabled={!!f.required}>
          {raw || "Select…"}
        </option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </Select>
    );
  }
  if (f.type === "multi_select") {
    const selected = (value ?? []) as string[];
    return (
      <details
        className="multiTerm"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
        }}
      >
        <summary aria-label={label} {...validation}>
          {choices
            .filter((o) => selected.includes(o.id))
            .map((o) => o.label)
            .join(", ") || "Select…"}
          <ChevronDown />
        </summary>
        {choices.map((o) => (
          <label key={o.id}>
            <input
              type="checkbox"
              checked={selected.includes(o.id)}
              onChange={(e) =>
                change(e.target.checked ? [...selected, o.id] : selected.filter((id) => id !== o.id), true)
              }
            />{" "}
            {o.label}
          </label>
        ))}
      </details>
    );
  }
  if (f.type === "long_text")
    return (
      <textarea
        rows={1}
        aria-label={label}
        {...validation}
        value={text}
        placeholder="Enter text"
        onChange={(e) => change(e.target.value)}
      />
    );
  if (f.type === "date")
    return (
      <span className="termDate">
        {!text && raw && <span>{raw}</span>}
        <input
          type="date"
          min={f.minDate}
          max={f.maxDate}
          aria-label={label}
          {...validation}
          value={text}
          onChange={(e) => change(e.target.value, true)}
        />
      </span>
    );
  const unit = f.type === "percentage" ? "%" : f.unit;
  const input = (
    <input
      aria-label={label}
      {...validation}
      value={text}
      type={f.type === "url" ? "url" : "text"}
      inputMode={unit ? "decimal" : undefined}
      placeholder={f.type === "url" ? "https://" : "Enter value"}
      onChange={(e) => change(e.target.value)}
    />
  );
  return unit ? (
    <div className="valuePair">
      {input}
      <span>{unit}</span>
    </div>
  ) : (
    input
  );
}
