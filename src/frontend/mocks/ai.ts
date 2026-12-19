import { money, type Inquiry, type DealStage } from "../inbox/model.ts";

export function recommend(
  item: Pick<Inquiry, "kind" | "rights">,
  low: boolean,
  missing: string[],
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
    case "Negotiating":
      return [
        low ? "Follow up on the fee before agreeing." : "Confirm the latest terms in writing.",
        rightsConflict && "Request organic usage only.",
        missing.length && "Clarify the outstanding terms.",
      ]
        .filter(Boolean)
        .join(" ");
  }
  return [
    low
      ? "Negotiate the fee before committing."
      : missing.length
        ? "Clarify open terms before accepting."
        : "Review the brief before confirming.",
    rightsConflict
      ? "Creator prefers organic usage only. Request removal of paid advertising rights."
      : item.rights === "Paid ads" && "Discuss compensation for paid usage.",
    item.kind === "Follow-up" && "Check the previous exchange for outstanding questions.",
  ]
    .filter(Boolean)
    .join(" ");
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
        ? "My starting rate is " + money(rate) + ". Would that work for your budget?"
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
