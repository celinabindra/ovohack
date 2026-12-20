import { useState } from "react";
import { Select } from "./components/ui";
import { FieldInput } from "./inbox/FieldInput";
import { units, emptyValue } from "./inbox/termFieldRules";
import { currencies, types } from "./models/api.generated";
import type { Amount, Duration, Field, Kind, TermDefaults } from "./models/termFields";

export function newField(type: Kind): Field {
  const field: Field = { key: "", label: "", type };
  if (type === "group") field.children = [];
  if (type.endsWith("select")) field.options = [];
  return field;
}

type Props = { field: Field; nested?: boolean; defaults: TermDefaults; change: (field: Field) => void };

function GroupSettings({ field, defaults, change }: Props) {
  const [kind, setKind] = useState<Kind>("short_text");
  const children = field.children!;
  function update(index: number, next: Field) {
    change({
      ...field,
      children: children.map((child, i) => i === index ? next : child),
      titleField: next.retired && next.key === field.titleField ? undefined : field.titleField,
    });
  }
  return (
    <>
      <label>
        <input type="checkbox" checked={field.repeatable !== false}
          onChange={(e) => change({ ...field, repeatable: e.target.checked })} /> Allow multiple items
      </label>
      <label>
        Item name
        <input value={field.itemLabel ?? ""} maxLength={100} placeholder="item" onChange={(e) =>
          change({ ...field, itemLabel: e.target.value || undefined })} />
      </label>
      <label>
        Title field
        <Select value={field.titleField ?? ""}
          onChange={(e) => change({ ...field, titleField: e.target.value || undefined })}>
          <option value="">None</option>
          {children.filter((c) => c.type === "short_text" && !c.retired && !c.when).map((c) =>
            <option key={c.key} value={c.key}>{c.label}</option>
          )}
        </Select>
      </label>
      {children.map((child, index) => (
        <fieldset className="nestedDefinition" key={child.key}>
          <legend>{child.key} · {child.type.replace("_", " ")}</legend>
          <label>
            Field name
            <input required value={child.label} maxLength={100}
              onChange={(e) => update(index, { ...child, label: e.target.value })} />
          </label>
          <label>
            <input type="checkbox" checked={!!child.required}
              onChange={(e) => update(index, { ...child, required: e.target.checked })} /> Required
          </label>
          <label>
            <input type="checkbox" checked={!!child.retired}
              onChange={(e) => update(index, { ...child, retired: e.target.checked })} /> Retire field
          </label>
          {!child.retired && <FieldSettings nested field={child} defaults={defaults} change={(next) => update(index, next)} />}
        </fieldset>
      ))}
      <label>
        Nested field type
        <Select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {types.map((type) => <option key={type} value={type}>{type.replace("_", " ")}</option>)}
        </Select>
      </label>
      <button type="button" onClick={() => {
        let id = children.length + 1;
        while (children.some((child) => child.key === "field_" + id)) id++;
        change({ ...field, children: [...children, { ...newField(kind), key: "field_" + id }] });
      }}>Add field</button>
    </>
  );
}

function MoneySettings({ field, defaults, change }: Props) {
  const value = field.defaultValue as Amount | undefined;
  const codes = field.allowedCurrencies ?? currencies;
  const fallback = codes.includes(defaults.currency) ? defaults.currency : codes[0];
  const fixed = field.allowCurrencyChanges === false;
  return (
    <>
      <label>
        Allowed currencies
        <input placeholder="All currencies" value={field.allowedCurrencies?.join(",") ?? ""}
          title="Enter comma-separated currency codes, e.g. USD,CAD"
          onChange={(e) => {
            const input = e.target.value.toUpperCase().replace(/\s/g, "");
            change({ ...field, allowedCurrencies: input ? input.split(",") : undefined });
          }} />
        <small>Comma-separated codes, e.g. USD,CAD</small>
      </label>
      <label>
        Default currency
        <Select value={value?.currency ?? ""} onChange={(e) => change({
          ...field, defaultValue: e.target.value ? { currency: e.target.value, amount: value?.amount ?? "" } : undefined,
        })}>
          {!fixed && !value?.amount && <option value="">Automatic ({fallback})</option>}
          {value && !codes.includes(value.currency) && <option disabled>{value.currency}</option>}
          {codes.filter((c) => currencies.includes(c)).map((c, i) => <option key={i}>{c}</option>)}
        </Select>
      </label>
      <label>
        Default amount
        <input inputMode="decimal" placeholder="Leave blank" value={value?.amount ?? ""}
          onChange={(e) => change({ ...field, defaultValue: {
            currency: value?.currency ?? fallback, amount: e.target.value,
          } })} />
      </label>
      <label>
        <input type="checkbox" checked={!fixed} onChange={(e) => change({
          ...field, allowCurrencyChanges: e.target.checked,
          defaultValue: value ?? emptyValue(field, defaults),
        })} /> Allow currency changes
      </label>
    </>
  );
}

function DurationSettings({ field, defaults, change }: Props) {
  const value = field.defaultValue as Duration | undefined;
  const allowed = field.allowedUnits ?? units;
  const fallback = allowed.includes(defaults.durationUnit) ? defaults.durationUnit : allowed[0];
  return (
    <>
      <fieldset className="termScope">
        <legend>Allowed units</legend>
        {units.map((unit) => <label key={unit}>
          <input type="checkbox" checked={allowed.includes(unit)} onChange={(e) => {
            const next = e.target.checked ? [...allowed, unit] : allowed.filter((u) => unit !== u);
            change({ ...field, allowedUnits: next });
          }} /> {unit}
        </label>)}
      </fieldset>
      <label>
        Default unit
        <Select value={value?.unit ?? ""} onChange={(e) => change({
          ...field, defaultValue: e.target.value ? { unit: e.target.value, count: value?.count ?? "" } : undefined,
        })}>
          {!value?.count && <option value="">Automatic ({fallback})</option>}
          {value && !allowed.includes(value.unit) && <option disabled>{value.unit}</option>}
          {allowed.map((unit) => <option key={unit}>{unit}</option>)}
        </Select>
      </label>
      <label>
        Default quantity
        <input inputMode="numeric" placeholder="Leave blank" value={value?.count ?? ""}
          onChange={(e) => change({ ...field, defaultValue: {
            unit: value?.unit ?? fallback, count: e.target.value,
          } })} />
      </label>
    </>
  );
}

export function FieldSettings({ field, defaults, change, nested }: Props) {
  const { type, options, defaultValue } = field;
  const patch = (changes: Partial<Field>) => change({ ...field, ...changes });
  return (
    <div className="fieldSettings">
      {type === "group" && <GroupSettings field={field} change={change} defaults={defaults} />}
      {type === "money" && <MoneySettings field={field} change={change} defaults={defaults} />}
      {type === "duration" && <DurationSettings field={field} change={change} defaults={defaults} />}
      {type === "number" && <label>Unit
        <input required value={field.unit ?? ""} onChange={(e) => patch({ unit: e.target.value })} />
      </label>}
      {["number", "percentage", "money"].includes(type) &&
        (["min", "max", "precision"] as const).map((key) => key === "precision" && type === "money" ? null : (
          <label key={key}>
            {{ min: "Minimum", max: "Maximum", precision: "Decimal places" }[key]}
            <input type="number" min={0} max={key === "precision" ? 6 : type === "percentage" ? 100 : undefined}
              step={key === "precision" ? 1 : "any"} value={field[key] ?? ""}
              placeholder={key === "precision" ? "2" : undefined}
              onChange={(e) => patch({ [key]: e.target.value ? e.target.valueAsNumber : undefined })} />
          </label>
        ))}
      {type === "date" && <label>Inbox date
        <Select value={field.dateRole ?? ""} onChange={(e) =>
          patch({ dateRole: (e.target.value || undefined) as Field["dateRole"] })}>
          <option value="">None</option>
          <option value="publication">Publication date</option>
          <option value="delivery">Delivery deadline</option>
        </Select>
      </label>}
      {type === "money" && !nested && !field.isOffer && <label>
        <input type="checkbox" checked={!!field.isOfferUpper} onChange={(e) =>
          patch({ isOfferUpper: e.target.checked || undefined })} /> Upper bound for the inbox offer
      </label>}
      {type === "boolean" && !nested && <label>Append to offer when selected
        <input value={field.offerSuffix ?? ""} maxLength={100} onChange={(e) =>
          patch({ offerSuffix: e.target.value || undefined })} />
      </label>}
      {type === "date" && (["minDate", "maxDate"] as const).map((key) => (
        <label key={key}>{key === "minDate" ? "Minimum date" : "Maximum date"}
          <input type="date" value={field[key] ?? ""} onChange={(e) => patch({ [key]: e.target.value || undefined })} />
        </label>
      ))}
      {options && <fieldset className="termScope">
        <legend>Choices</legend>
        {options.map((option, i) => <div key={option.id}>
          <label>Option {i + 1}
            <input required value={option.label} maxLength={100} onChange={(e) =>
              patch({ options: options.map((o) => o === option ? { ...o, label: e.target.value } : o) })} />
          </label>
          {!option.retired && (
            <details>
              <summary>Inbox and Playbook</summary>
              {!nested && type === "single_select" && (
                <label>Offer format
                  <input value={option.offerFormat ?? ""} maxLength={100} onChange={(e) =>
                    patch({ options: options.map((o) => o === option ? { ...o, offerFormat: e.target.value || undefined } : o) })} />
                  <small>Use {"{_offer}"} for the selected amount or wrap a field key in braces. Leave blank for the standard amount.</small>
                </label>
              )}
              <label><input type="checkbox" checked={!!option.paidUsage} onChange={(e) =>
                patch({ options: options.map((o) => o === option ? { ...o, paidUsage: e.target.checked || undefined } : o) })} /> Paid usage
              </label>
            </details>
          )}
          <label><input type="checkbox" checked={!!option.retired} onChange={(e) =>
            patch({ options: options.map((o) => o === option ? { ...o, retired: e.target.checked } : o) })} /> Retire option
          </label>
        </div>)}
        <button type="button" onClick={() => {
          let id = options.length + 1;
          while (options.some((o) => o.id === "option_" + id)) id++;
          patch({ options: [...options, { id: "option_" + id, label: "" }] });
        }}>Add option</button>
      </fieldset>}
      {!["group", "money", "duration"].includes(type) && (
        <>
          <label>
            <input type="checkbox" checked={defaultValue !== undefined} onChange={(e) =>
              patch({ defaultValue: e.target.checked ? (type === "multi_select" ? [] : "") : undefined })} />
            Prefill {field.label || "term"} when added
          </label>
          {defaultValue !== undefined && (
            <FieldInput field={{ ...field, label: "Default " + (field.label || "value") }}
              defaults={defaults} value={defaultValue} change={(value) => patch({ defaultValue: value })} />
          )}
        </>
      )}
    </div>
  );
}
