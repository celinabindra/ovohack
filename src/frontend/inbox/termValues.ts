import { describe, visible } from "./termFieldRules.ts";
import type { Field, Values } from "../models/termFields.ts";
import type { Term, Revision, Commercial } from "../models/commercialTerms.ts";
import type { Schema } from "../models/api.generated.ts";

export const money = (value: number, currency: string) =>
  value.toLocaleString("en-US", { style: "currency", currency, minimumFractionDigits: 0 });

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

export function formatOffer(summary: Schema["CommercialSummary"]) {
  return summary.parts.map((part) =>
    typeof part === "string" ? part : money(Number(part.amount), part.currency),
  ).join("");
}
