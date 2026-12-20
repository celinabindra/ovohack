import { money, type Inquiry, type DealStage } from "../inbox/model.ts";
import { fieldCurrencies, type Field } from "../inbox/fields.ts";
import type { Term } from "../inbox/terms.ts";

export function recommend(
  item: Pick<Inquiry, "kind" | "rights" | "brand"> & { entries: Record<string, Term>; offerKey?: string },
  low: boolean,
  missing: Field[],
  rightsConflict: boolean,
  stage: DealStage = "Proposed",
) {
  if (item.kind === "Spam") return "Unsolicited follower promotion. No brand collaboration requested.";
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
export function suggestReply(m: Inquiry, intent: string, tone: string, alternate: boolean, rate?: number) {
  const first = m.sender.split(" ")[0];
  const greeting =
    tone === "Formal" ? "Dear " + m.sender : tone === "Professional" ? "Hello " + first : "Hi " + first;
  const closing =
    tone === "Formal"
      ? "Kind regards"
      : tone === "Friendly"
        ? "All the best"
        : tone === "Professional"
          ? "Regards"
          : "Best";
  const terms = [m.work, m.comparable ? m.fee : ""].filter(Boolean).join(" for ");
  const body: Record<string, string> = {
    Interest:
      "I’m interested in moving forward" +
      (terms ? " with " + terms : "") +
      ". Please send the agreement for review before I confirm.",
    Negotiate:
      rate !== undefined
        ? "My starting rate is " + money(rate, m.minimumCurrency) + ". Would that work for your budget?"
        : "Could we discuss a revised fee based on the scope and usage rights?",
    Clarify: m.missing.length
      ? "Could you confirm the " + new Intl.ListFormat("en").format(m.missing) + "?"
      : m.reply,
    Decline: "I’ll pass on this opportunity, but I appreciate you thinking of me.",
  };
  const intro =
    tone === "Concise"
      ? alternate
        ? "Thanks. "
        : ""
      : alternate
        ? "Thanks for sharing the details of “" + m.subject + "”. "
        : tone === "Friendly"
          ? "Thanks for reaching out! "
          : "Thank you for the proposal. ";
  if (m.rightsConflict && intent !== "Decline")
    body[intent] += " Could we limit usage to organic posts only?";
  if (m.edit.draft?.text.trim()) return intro + body[intent];
  return greeting + ",\n\n" + intro + body[intent] + "\n\n" + closing + ",\n" + m.creator;
}
