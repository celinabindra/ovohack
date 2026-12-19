import { money, type Mail, type Edit } from "../inbox/model";

export function retryAnalysis(done: (result: Edit) => void) {
  const timer = setTimeout(() => done({ retried: true, status: "Priority" }), 700);
  return () => clearTimeout(timer);
}

export function recommend(
  item: Pick<Mail, "kind" | "rights" | "risk">,
  low: boolean,
  missing: string[],
  rightsConflict: boolean,
) {
  if (item.kind === "Spam")
    return "Unsolicited follower promotion. No brand collaboration requested.";
  if (item.risk) return "Verify the sender independently before engaging.";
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
export function suggestReply(
  m: Mail,
  intent: string,
  tone: string,
  alternate: boolean,
  rate?: number,
) {
  const first = m.sender.split(" ")[0];
  const greeting =
    tone === "Formal"
      ? "Dear " + m.sender
      : tone === "Professional"
        ? "Hello " + first
        : "Hi " + first;
  const closing =
    tone === "Formal"
      ? "Kind regards"
      : tone === "Friendly"
        ? "All the best"
        : tone === "Professional"
          ? "Regards"
          : "Best";
  const terms = [m.work, m.fee].filter(Boolean).join(" for ");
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
