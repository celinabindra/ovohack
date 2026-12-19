import { currencies, units, visible, type Field, type Value, type Row } from "./fields";
import { Button, Select } from "../components/ui";

type Props = { field: Field; value?: Value; change: (value: Value) => void };
export function FieldInput({ field: f, value, change }: Props) {
  const text = typeof value === "string" ? value : "";
  const choices = f.options?.filter((o) => !o.retired) ?? [];
  const label = f.label;
  if (f.type === "group") {
    const rows = (value ?? []) as Row[];
    const move = (i: number, j: number) => {
      const next = [...rows];
      next.splice(j, 0, ...next.splice(i, 1));
      change(next);
    };
    return (
      <div className="termInputs">
        {rows.map((row, i) => (
          <fieldset key={row.id}>
            <legend>
              {label} · {i + 1}
            </legend>
            {f
              .children!.filter((c) => visible(f.children!, row.values, c))
              .map((c) => (
                <FieldInput
                  key={c.key}
                  field={c}
                  value={row.values[c.key]}
                  change={(v) =>
                    change(rows.map((r) => (r === row ? { ...r, values: { ...r.values, [c.key]: v } } : r)))
                  }
                />
              ))}
            <div className="tools">
              <Button variant="ghost" size="sm" disabled={!i} onClick={() => move(i, i - 1)}>
                Move up
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={i === rows.length - 1}
                onClick={() => move(i, i + 1)}
              >
                Move down
              </Button>
              <Button variant="ghost" size="sm" onClick={() => change(rows.filter((r) => r !== row))}>
                Remove
              </Button>
            </div>
          </fieldset>
        ))}
        <Button
          size="sm"
          variant="secondary"
          onClick={() => change([...rows, { id: crypto.randomUUID(), values: {} }])}
        >
          Add row
        </Button>
      </div>
    );
  }
  const numeric = (value: string, set: (v: string) => void) => (
    <label>
      {label}
      {f.type === "percentage" ? " (%)" : f.unit ? " (" + f.unit + ")" : ""}
      <input inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  );
  if (f.type === "money") {
    const v = value && typeof value === "object" && "amount" in value ? value : { amount: "", currency: "" };
    return (
      <div className="valuePair">
        {numeric(v.amount, (amount) => change({ ...v, amount }))}
        <label>
          Currency
          <Select value={v.currency} onChange={(e) => change({ ...v, currency: e.target.value })}>
            <option value="">Choose currency</option>
            {currencies.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </Select>
        </label>
      </div>
    );
  }
  if (f.type === "duration") {
    const v = value && typeof value === "object" && "count" in value ? value : { count: "", unit: "" };
    return (
      <div className="valuePair">
        {numeric(v.count, (count) => change({ ...v, count }))}
        <label>
          Unit
          <Select value={v.unit} onChange={(e) => change({ ...v, unit: e.target.value })}>
            <option value="">Choose unit</option>
            {units.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
        </label>
      </div>
    );
  }
  if (f.type === "number" || f.type === "percentage") return numeric(text, change);
  if (f.type === "long_text")
    return (
      <label>
        {label}
        <textarea rows={4} value={text} onChange={(e) => change(e.target.value)} />
      </label>
    );
  if (f.type === "multi_select") {
    const ids = (value ?? []) as string[];
    return (
      <details className="multiTerm">
        <summary>
          {label} · {ids.length} selected
        </summary>
        {choices.map((o) => (
          <label key={o.id}>
            <input
              type="checkbox"
              checked={ids.includes(o.id)}
              onChange={(e) => change(e.target.checked ? [...ids, o.id] : ids.filter((id) => id !== o.id))}
            />{" "}
            {o.label}
          </label>
        ))}
      </details>
    );
  }
  if (f.type === "single_select" || f.type === "boolean")
    return (
      <label>
        {label}
        <Select value={text} onChange={(e) => change(e.target.value)}>
          <option value="">Unknown</option>
          {(f.type === "boolean"
            ? [
                { id: "yes", label: "Yes" },
                { id: "no", label: "No" },
              ]
            : choices
          ).map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </Select>
      </label>
    );
  return (
    <label>
      {label}
      <input
        type={f.type === "date" ? "date" : f.type === "url" ? "url" : "text"}
        value={text}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
