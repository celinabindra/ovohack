import { useState } from "react";
import { Select } from "./components/ui";
import { ChevronDown, ChevronUp } from "lucide-react";
import { units } from "./inbox/termFieldRules";
import { currencies, standardDefaults } from "./models/api.generated";
import type { Field } from "./models/termFields";
import type { InquiryLayout } from "./models/templateConfiguration";

type Props = {
  layout: InquiryLayout;
  fields: Field[];
  busy: boolean;
  save: (next: InquiryLayout, onSuccess: () => void) => void;
};

export default function InquiryLayoutSettings({ layout, fields, busy, save }: Props) {
  const [name, setName] = useState("");
  const defaults = layout.defaults ?? standardDefaults;
  function setDefault(key: keyof typeof defaults, value: string) {
    save({ ...layout, defaults: { ...defaults, [key]: value } }, () => {});
  }
  const [type, select] = useState(layout.types[0]);
  const [draft, setDraft] = useState<string[] | null>();
  const keys = fields
    .filter((f) => !f.retired && (!f.inquiryTypes || f.inquiryTypes.includes(type)))
    .map((f) => f.key);
  const saved = Object.hasOwn(layout.summaries, type) ? layout.summaries[type] : undefined;
  // null explicitly restores automatic inclusion of newly published fields.
  const visible = (draft === undefined ? (saved ?? keys) : (draft ?? keys)).filter((key) =>
    keys.includes(key),
  );
  const order = [...visible, ...keys.filter((key) => !visible.includes(key))];
  const trimmed = name.trim();
  const duplicate = layout.types.some((item) => item.toLowerCase() === trimmed.toLowerCase());
  function move(index: number, step: number) {
    const next = [...visible];
    const [key] = next.splice(index, 1);
    next.splice(index + step, 0, key);
    setDraft(next);
  }
  return (
    <fieldset disabled={busy}>
      <h3>Term defaults</h3>
      <p>New values use these defaults unless a term has its own. Existing values stay unchanged.</p>
      <div className="valuePair">
        <label>
          Currency
          <Select
            label="Default currency"
            value={defaults.currency}
            onChange={(e) => setDefault("currency", e.target.value)}
          >
            {currencies.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </Select>
        </label>
        <label>
          Duration unit
          <Select
            label="Default duration unit"
            value={defaults.durationUnit}
            onChange={(e) => setDefault("durationUnit", e.target.value)}
          >
            {units.map((unit) => (
              <option key={unit}>{unit}</option>
            ))}
          </Select>
        </label>
      </div>
      <h3>Inquiry types</h3>
      <p>Types are shared across the workspace. Assign one in Inquiry details or filter the inbox by type.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!trimmed || duplicate || draft !== undefined) return;
          save({ ...layout, types: [...layout.types, trimmed] }, () => {
            select(trimmed);
            setName("");
          });
        }}
      >
        <label>
          New inquiry type
          <input
            maxLength={60}
            required
            placeholder="Event appearance"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button disabled={!trimmed || duplicate || draft !== undefined}>Add type</button>
        {duplicate && <small role="alert">This type already exists.</small>}
      </form>
      <h3>Inquiry details layout</h3>
      <p>Choose which terms appear first. Other included terms follow.</p>
      <label>
        Layout for
        <Select disabled={draft !== undefined} value={type} onChange={(e) => select(e.target.value)}>
          {layout.types.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </Select>
      </label>
      <div className="layoutFields">
        {order.map((key) => {
          const label = fields.find((field) => field.key === key)!.label;
          const index = visible.indexOf(key);
          return (
            <div key={key}>
              <label>
                <input
                  type="checkbox"
                  checked={index >= 0}
                  onChange={(e) =>
                    setDraft(e.target.checked ? [...visible, key] : visible.filter((id) => id !== key))
                  }
                />{" "}
                {label}
              </label>
              {index >= 0 && (
                <>
                  <button
                    aria-label={"Move " + label + " up"}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ChevronUp />
                  </button>
                  <button
                    aria-label={"Move " + label + " down"}
                    disabled={index === visible.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ChevronDown />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="tools">
        <button
          disabled={draft === undefined}
          onClick={() => {
            const summaries = draft ? { ...layout.summaries, [type]: draft } : { ...layout.summaries };
            if (draft === null) delete summaries[type];
            save({ ...layout, summaries }, () => setDraft(undefined));
          }}
        >
          Save layout
        </button>
        <button disabled={draft === undefined} onClick={() => setDraft(undefined)}>
          Cancel
        </button>
        <button disabled={!saved && draft === undefined} onClick={() => setDraft(null)}>
          Use default layout
        </button>
      </div>
      {draft !== undefined && <small>Save or cancel your changes before switching types.</small>}
    </fieldset>
  );
}
