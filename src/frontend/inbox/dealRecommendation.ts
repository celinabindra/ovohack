import { fieldCurrencies } from "./termFieldRules.ts";
import type { Inquiry, DealStage } from "../models/inquiry.ts";
import type { Field } from "../models/termFields.ts";
import type { Term } from "../models/commercialTerms.ts";

export function recommend(
  item: Pick<Inquiry, "kind" | "rights" | "brand"> & { entries: Record<string, Term>; offerKey?: string },
  low: boolean,
  missing: Field[],
  rightsConflict: boolean,
  stage: DealStage = "Proposed",
) {
  if (item.kind === "Spam") return "Check the sender before replying.";
  switch (stage) {
    case "Declined":
      return "Keep any reply brief and courteous. Avoid making new commitments.";
    case "Paid":
      return "Payment received. Keep this thread for your records.";
    case "Delivered":
      return "Confirm receipt of the deliverables and follow up on payment.";
    case "Confirmed":
      return rightsConflict
        ? "Resolve the paid usage conflict before delivering content."
        : "Confirm the production schedule and track delivery against the agreed brief.";
  }
  if (rightsConflict) return "Request organic use only to match the creator’s playbook.";
  if (low) return "Negotiate the fee before committing.";
  for (const field of missing.filter((f) => f.type === "money")) {
    const entry = item.entries[field.key];
    const fee = entry?.value;
    if (fee && typeof fee === "object" && "amount" in fee && !fieldCurrencies(field).includes(fee.currency))
      return "Confirm the currency for the " + field.label.toLowerCase() + ".";
    if (field.key === item.offerKey && (!entry || (entry.status === "verified" && entry.state === "unknown")))
      return `Ask ${item.brand || "the brand"} for a budget.`;
  }
  if (missing.some((f) => f.key === "duration")) return "Confirm how long the brand can run paid ads.";
  if (missing.length) return `Confirm the ${missing[0].label.toLowerCase()} before accepting.`;
  if (stage === "Negotiating") return "Confirm the latest terms in writing.";
  if (item.rights === "Paid ads") return "Discuss compensation for paid usage.";
  if (item.kind === "Follow-up") return "Check the previous exchange for outstanding questions.";
  return "Review the brief before confirming.";
}
