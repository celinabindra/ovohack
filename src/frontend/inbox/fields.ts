import template from "../mocks/data/terms.json" with { type: "json" };

export const types = [
  "short_text",
  "long_text",
  "number",
  "money",
  "percentage",
  "date",
  "duration",
  "single_select",
  "multi_select",
  "boolean",
  "url",
  "group",
] as const;
export type Kind = (typeof types)[number];
type Test = { key: string; any: string[]; includeUnset?: boolean };
export type Field = {
  key: string;
  label: string;
  type: Kind;
  description?: string;
  defaultValue?: Value;
  inquiryTypes?: string[];
  required?: boolean;
  retired?: boolean;
  min?: number;
  max?: number;
  precision?: number;
  unit?: string;
  allowedCurrencies?: string[];
  allowCurrencyChanges?: boolean;
  isOffer?: boolean;
  allowedUnits?: string[];
  minDate?: string;
  maxDate?: string;
  extraction?: boolean;
  hint?: string;
  options?: { id: string; label: string; retired?: boolean }[];
  children?: Field[];
  repeatable?: boolean;
  titleField?: string;
  when?: { all: Test[] } | { any: Test[] };
};
export type Template = { version: number; fields: Field[] };
export const standard = template as Template;

export function offerField(fields: Field[]) {
  // Earlier published templates predate the explicit offer mapping.
  const legacyKey = standard.fields.find((f) => f.isOffer)?.key;
  const mapped = fields.some((f) => f.isOffer !== undefined);
  return fields.find((f) => !f.retired && f.type === "money" && (mapped ? f.isOffer : f.key === legacyKey));
}
export const units = ["days", "weeks", "months", "years"];
export const currencies = Intl.supportedValuesOf("currency");
export type Amount = { amount: string; currency: string };
export type Duration = { count: string; unit: string };
export type Row = { id: string; values: Record<string, Value> };
export type Value = string | string[] | Amount | Duration | Row[];
export type TermDefaults = { currency: string; durationUnit: string };
export const standardDefaults: TermDefaults = { currency: "USD", durationUnit: "days" };

export function fieldCurrencies(f: Field) {
  if (f.allowCurrencyChanges === false) return [(f.defaultValue as Amount).currency];
  return f.allowedCurrencies ?? currencies;
}

export function fieldUnits(f: Field) {
  return f.allowedUnits ?? units;
}

export function newRow(f: Field, defaults: TermDefaults): Row {
  const values: Record<string, Value> = {};
  for (const child of f.children ?? []) {
    if (child.retired || (child.defaultValue === undefined && child.type !== "group")) continue;
    const value = initialValue(child, defaults);
    if (value !== undefined && (valid(child, value) || (child.type === "group" && child.required)))
      values[child.key] = value;
  }
  return { id: crypto.randomUUID(), values };
}

export function initialValue(f: Field, defaults = standardDefaults): Value | undefined {
  if (f.defaultValue !== undefined) return structuredClone(f.defaultValue);
  return emptyValue(f, defaults);
}

// A cleared quantity retains its configured denomination, never its prefilled quantity.
export function emptyValue(f: Field, defaults = standardDefaults): Value | undefined {
  if (f.type === "money") {
    const allowed = fieldCurrencies(f);
    const code = (f.defaultValue as Amount | undefined)?.currency ?? defaults.currency;
    return { amount: "", currency: allowed.includes(code) ? code : allowed[0] };
  }
  if (f.type === "duration") {
    const allowed = fieldUnits(f);
    const unit = (f.defaultValue as Duration | undefined)?.unit ?? defaults.durationUnit;
    return { count: "", unit: allowed.includes(unit) ? unit : allowed[0] };
  }
  if (f.type === "group") return [newRow(f, defaults)];
}

function validChoices(list: string[], available: string[]) {
  return Array.isArray(list) && list.length > 0 && new Set(list).size === list.length &&
    list.every((item) => available.includes(item));
}

function calendarDate(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{3}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

export type Values = Record<string, Value | undefined>;
export function visible(fields: Field[], values: Values, f: Field): boolean {
  if (f.retired) return false;
  if (!f.when) return true;
  const check = (t: Test) => {
    const parent = fields.find((p) => p.key === t.key);
    if (!parent || !visible(fields, values, parent)) return false;
    const value = values[t.key];
    if (value === undefined) return !!t.includeUnset;
    return t.any.some((v) => (Array.isArray(value) ? (value as string[]).includes(v) : value === v));
  };
  return "all" in f.when ? f.when.all.every(check) : f.when.any.some(check);
}
export function validateFields(fields: Field[], previous: Field[] = [], nested = false) {
  const fail = (key: string) => {
    throw Error("Invalid field or condition · " + key);
  };
  if (!Array.isArray(fields) || !fields.length || fields.length > 100) fail("fields");
  const seen = new Set<string>();
  if (fields.filter((f) => f?.isOffer && !f.retired).length > 1) fail("Choose only one inbox offer field");
  const validId = (id: string) =>
    typeof id === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(id) && !(id in Object.prototype);
  const validLabel = (s: string) => typeof s === "string" && !!s.trim() && s.trim() === s && s.length <= 100;
  for (const f of fields) {
    const { key, type, options, children, when } = f;
    if (
      !validId(key) ||
      seen.has(key) ||
      !validLabel(f.label) ||
      !types.includes(type) ||
      Object.keys(f).some(
        (k) =>
          ![
            "key",
            "label",
            "type",
            "options",
            "children",
            "repeatable",
            "titleField",
            "when",
            "description",
            "inquiryTypes",
            "defaultValue",
            "min",
            "max",
            "precision",
            "unit",
            "allowedCurrencies",
            "allowCurrencyChanges",
            "isOffer",
            "allowedUnits",
            "minDate",
            "maxDate",
            "extraction",
            "hint",
            "required",
            "retired",
          ].includes(k),
      ) ||
      ["retired", "required", "extraction"].some((k) => k in f && typeof f[k as keyof Field] !== "boolean") ||
      [f.description, f.hint].some((s) => s !== undefined && (typeof s !== "string" || s.length > 1000)) ||
      [f.min, f.max].some((n) => n !== undefined && !Number.isFinite(n)) ||
      (f.min ?? 0) > (f.max ?? Infinity) ||
      (f.min !== undefined && (!["money", "number", "percentage"].includes(type) || f.min < 0)) ||
      (f.max !== undefined && !["money", "number", "percentage", "short_text", "long_text"].includes(type)) ||
      (f.precision !== undefined && (!Number.isInteger(f.precision) || f.precision < 0 || f.precision > 6)) ||
      (type === "number" && !validLabel(f.unit!)) ||
      (f.unit !== undefined && type !== "number") ||
      (f.precision !== undefined && !["number", "percentage"].includes(type)) ||
      (type === "percentage" && ((f.min ?? 0) < 0 || (f.max ?? 100) > 100)) ||
      (options && (!Array.isArray(options) || options.length > 100))
    )
      fail(key);
    seen.add(key);
    if (f.isOffer !== undefined && (nested || type !== "money" || typeof f.isOffer !== "boolean"))
      fail(key + " offer field");
    if (f.allowedCurrencies !== undefined &&
        (type !== "money" || !validChoices(f.allowedCurrencies, currencies)))
      fail(key + " allowed currencies");
    if (f.allowCurrencyChanges !== undefined &&
        (type !== "money" || typeof f.allowCurrencyChanges !== "boolean" ||
          (!f.allowCurrencyChanges && !f.defaultValue)))
      fail(key + " fixed currency requires a default");
    if (f.allowedUnits !== undefined && (type !== "duration" || !validChoices(f.allowedUnits, units)))
      fail(key + " allowed units");
    if ((f.minDate !== undefined && (type !== "date" || !calendarDate(f.minDate))) ||
        (f.maxDate !== undefined && (type !== "date" || !calendarDate(f.maxDate))) ||
        (f.minDate && f.maxDate && f.minDate > f.maxDate))
      fail(key + " date range");
    const old = previous.find((p) => p.key === key);
    if (old && old.type !== type) fail(key + " needs a new key and an explicit migration");
    if (type === "group") {
      if (!children || (f.repeatable !== undefined && typeof f.repeatable !== "boolean")) fail(key);
      validateFields(children!, old?.children, true);
      if (
        f.titleField !== undefined &&
        !children!.some((c) => c.key === f.titleField && c.type === "short_text" && !c.retired && !c.when)
      )
        fail(key + " title");
    } else if (children || f.repeatable !== undefined || f.titleField !== undefined) fail(key);
    if (type === "single_select" || type === "multi_select") {
      if (
        !options?.some((o) => !o.retired) ||
        new Set(options.map((o) => o.id)).size !== options.length ||
        options.some(
          (o) =>
            !validId(o.id) ||
            !validLabel(o.label) ||
            Object.keys(o).some((k) => !["id", "label", "retired"].includes(k)) ||
            (o.retired !== undefined && typeof o.retired !== "boolean") ||
            (old?.options?.some((x) => x.id === o.id && x.retired) && !o.retired),
        ) ||
        old?.options?.some((x) => !options.some((o) => x.id === o.id))
      )
        fail(key);
    } else if (options) fail(key);
    if (
      f.inquiryTypes !== undefined &&
      (nested ||
        !Array.isArray(f.inquiryTypes) ||
        !f.inquiryTypes.length ||
        !f.inquiryTypes.every(validLabel) ||
        new Set(f.inquiryTypes).size !== f.inquiryTypes.length)
    )
      fail(key + " inquiry types");
    const prefill = f.defaultValue;
    if (prefill !== undefined) {
      const currencyOnly =
        type === "money" &&
        prefill !== null &&
        typeof prefill === "object" &&
        "amount" in prefill &&
        prefill.amount === "" &&
        (f.allowedCurrencies ?? currencies).includes(prefill.currency);
      const unitOnly =
        type === "duration" &&
        prefill &&
        typeof prefill === "object" &&
        "count" in prefill &&
        prefill.count === "" &&
        fieldUnits(f).includes(prefill.unit);
      if (type === "money" && !(f.allowedCurrencies ?? currencies).includes((prefill as Amount)?.currency))
        fail(key + " default currency");
      if (!currencyOnly && !unitOnly && !valid(f, prefill)) fail(key + " default value");
    }
    if (when) {
      const tests = "all" in when ? when.all : when.any;
      if (Object.keys(when).length !== 1 || !Array.isArray(tests) || !tests.length) fail(key);
      for (const t of tests) {
        const parent = fields.find((p) => p.key === t.key && !p.retired);
        const ids =
          parent?.type === "boolean"
            ? ["yes", "no"]
            : parent?.options?.filter((o) => !o.retired).map((o) => o.id);
        if (
          Object.keys(t).some((k) => !["key", "any", "includeUnset"].includes(k)) ||
          (t.includeUnset !== undefined && typeof t.includeUnset !== "boolean") ||
          !ids ||
          !Array.isArray(t.any) ||
          !t.any.length ||
          t.any.some((v) => !ids.includes(v))
        )
          fail(key);
      }
    }
  }
  for (const old of previous) if (!seen.has(old.key)) fail(old.key + " must be retired explicitly");
  function visit(f: Field, path: string[]): void {
    if (path.includes(f.key)) fail(f.key + " cycle");
    if (!f.when) return;
    for (const t of "all" in f.when ? f.when.all : f.when.any)
      visit(
        fields.find((p) => p.key === t.key)!,
        [...path, f.key],
      );
  }
  for (const f of fields) visit(f, []);
  // Check satisfiability over the finite domains of each field's dependencies.
  for (const f of fields.filter((f) => f.when && !f.retired)) {
    const dependencies = new Set<Field>();
    function collect(p: Field) {
      if (!p.when) return;
      for (const t of "all" in p.when ? p.when.all : p.when.any) {
        const ref = fields.find((d) => d.key === t.key)!;
        if (!dependencies.has(ref)) {
          dependencies.add(ref);
          collect(ref);
        }
      }
    }
    collect(f);
    const refs = [...dependencies];
    let remaining = 10000;
    function reachable(i: number, values: Values): boolean {
      if (--remaining < 0) fail(f.key + " condition too complex");
      if (i === refs.length) return visible(fields, values, f);
      const ref = refs[i],
        opts = ref.options?.filter((o) => !o.retired).map((o) => o.id) ?? ["yes", "no"];
      return (ref.type === "multi_select" ? [opts] : opts).some((v) =>
        reachable(i + 1, { ...values, [ref.key]: v }),
      );
    }
    if (!reachable(0, {})) fail(f.key + " unreachable");
  }
}
export function validateTemplate(t: Template, previous?: Template) {
  if (
    Object.keys(t).some((k) => k !== "version" && k !== "fields") ||
    !Number.isSafeInteger(t.version) ||
    t.version < 1
  )
    throw Error("Invalid version");
  validateFields(t.fields, previous?.fields);
}
function decimal(s: unknown, precision: number, min = 0, max = 999999999999) {
  return (
    typeof s === "string" &&
    /^(0|[1-9]\d*)(\.\d+)?$/.test(s) &&
    (s.split(".")[1]?.length ?? 0) <= precision &&
    Number(s) >= min &&
    Number(s) <= max
  );
}
export function valid(f: Field, v: Value | undefined): boolean {
  const option = (id: string) => !!f.options?.some((o) => o.id === id && !o.retired);
  switch (f.type) {
    case "money":
      return (
        !!v &&
        typeof v === "object" &&
        "amount" in v &&
        fieldCurrencies(f).includes(v.currency) &&
        decimal(
          v.amount,
          new Intl.NumberFormat("en", { style: "currency", currency: v.currency }).resolvedOptions()
            .maximumFractionDigits ?? 2,
          f.min,
          f.max,
        )
      );
    case "duration":
      return (
        !!v &&
        typeof v === "object" &&
        "count" in v &&
        decimal(v.count, 0, 1, 10000) &&
        fieldUnits(f).includes(v.unit)
      );
    case "number":
      return decimal(v, f.precision ?? 2, f.min, f.max);
    case "percentage":
      return decimal(v, f.precision ?? 2, Math.max(0, f.min ?? 0), Math.min(100, f.max ?? 100));
    case "single_select":
      return typeof v === "string" && option(v);
    case "multi_select":
      return (
        Array.isArray(v) &&
        v.length > 0 &&
        new Set(v as string[]).size === v.length &&
        v.every((id) => typeof id === "string" && option(id))
      );
    case "boolean":
      return v === "yes" || v === "no";
    case "date":
      return (
        calendarDate(v) &&
        (!f.minDate || v >= f.minDate) &&
        (!f.maxDate || v <= f.maxDate)
      );
    case "url":
      return typeof v === "string" && v.length <= 2048 && /^https?:\/\/\S+$/i.test(v) && URL.canParse(v);
    case "short_text":
    case "long_text":
      return (
        typeof v === "string" &&
        !!v.trim() &&
        v.length <= (f.max ?? (f.type === "short_text" ? 160 : 10000)) &&
        (f.type === "long_text" || !/[\r\n]/.test(v))
      );
    case "group":
      return (
        Array.isArray(v) &&
        v.length > 0 &&
        (f.repeatable !== false || v.length === 1) &&
        new Set((v as Row[]).map((r) => r.id)).size === v.length &&
        (v as Row[]).every(
          (r) =>
            !!r.id &&
            !!r.values &&
            Object.values(r.values).some((v) => !!v) &&
            Object.keys(r.values).every((k) => f.children!.some((c) => c.key === k)) &&
            f.children!.every(
              (c) =>
                !visible(f.children!, r.values, c) ||
                (!c.required && !r.values[c.key]) ||
                valid(c, r.values[c.key]),
            ),
        )
      );
  }
}
function fieldError(f: Field, value: Value | undefined): string {
  if (value === undefined) return "Enter a value for " + f.label + ".";
  switch (f.type) {
    case "money":
      if (!fieldCurrencies(f).includes((value as Amount).currency)) return "Choose an allowed currency.";
      if (f.min !== undefined && Number((value as Amount).amount) < f.min) return "Minimum amount is " + f.min + ".";
      if (f.max !== undefined && Number((value as Amount).amount) > f.max) return "Maximum amount is " + f.max + ".";
      return "Enter a valid amount for this currency.";
    case "duration":
      return "Enter a whole number from 1 to 10,000.";
    case "number":
    case "percentage": {
      const max = f.max ?? (f.type === "percentage" ? 100 : undefined);
      const range = max === undefined ? "of at least " + (f.min ?? 0) : "from " + (f.min ?? 0) + " to " + max;
      if (f.precision === 0) return "Enter a whole number " + range + ".";
      return "Enter a number " + range + " with up to " + (f.precision ?? 2) + " decimal places.";
    }
    case "short_text":
    case "long_text":
      return "Use at most " + (f.max ?? (f.type === "short_text" ? 160 : 10000)) + " characters.";
    case "date":
      if (f.minDate && value < f.minDate) return "Choose a date on or after " + f.minDate + ".";
      if (f.maxDate && value > f.maxDate) return "Choose a date on or before " + f.maxDate + ".";
      return "Enter a valid calendar date.";
    case "url":
      return "Enter a valid URL beginning with http:// or https://.";
    case "group":
      return "Complete at least one item.";
    default:
      return "Choose an available option.";
  }
}

// Blank new rows are editor placeholders. Clearing a saved row still validates its required fields.
export function prepareTerm(field: Field, draft: Value, saved?: Value) {
  const errors: Record<string, string> = {};
  function visit(
    f: Field,
    value: Value | undefined,
    before: Value | undefined,
    path: string,
  ): Value | undefined {
    if (f.type === "group" && Array.isArray(value)) {
      const rows: Row[] = [];
      for (const row of value as Row[]) {
        const previous = (before as Row[] | undefined)?.find((r) => r.id === row.id);
        if (!previous && !Object.keys(row.values).length) continue;
        const values = { ...row.values };
        for (const child of f.children!) {
          if (!visible(f.children!, row.values, child)) continue;
          const next = visit(
            child,
            values[child.key],
            previous?.values[child.key],
            path + "/" + row.id + "/" + child.key,
          );
          if (next === undefined) delete values[child.key];
          else values[child.key] = next;
        }
        if (Object.keys(values).length) rows.push({ id: row.id, values });
      }
      if (rows.length) return rows;
      if (field === f) return undefined;
      value = undefined;
    }
    if (
      (typeof value === "string" && !value.trim()) ||
      (Array.isArray(value) && !value.length) ||
      (value &&
        typeof value === "object" &&
        (("amount" in value && !value.amount.trim()) || ("count" in value && !value.count.trim())))
    )
      value = undefined;
    if (
      (f.required || value !== undefined) &&
      !valid(f, value) &&
      !Object.keys(errors).some((key) => key.startsWith(path + "/"))
    )
      errors[path] = fieldError(f, value);
    return value;
  }
  return { value: visit(field, draft, saved, field.key), errors };
}

export function describe(f: Field, v: Value | undefined): string {
  if (!v) return "";
  if (typeof v === "string")
    return (
      f.options?.find((o) => o.id === v)?.label ??
      (f.type === "boolean"
        ? v === "yes"
          ? "Yes"
          : "No"
        : v + (f.type === "percentage" ? "%" : f.unit ? " " + f.unit : ""))
    );
  if ("amount" in v)
    return v.currency
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: v.currency,
          minimumFractionDigits: 0,
        }).format(v.amount as unknown as number)
      : v.amount + " · currency unknown";
  if ("count" in v) return v.count + " " + v.unit;
  return v
    .map((row) =>
      typeof row === "string"
        ? describe(f, row)
        : f
            .children!.filter((c) => visible(f.children!, row.values, c))
            .map((c) => describe(c, row.values[c.key]))
            .filter(Boolean)
            .join(" · "),
    )
    .join(" / ");
}
