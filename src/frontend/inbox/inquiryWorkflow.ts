import { activeFields, currentTerms } from "./termValues.ts";
import { offerField } from "./termFieldRules.ts";
import type { ConversationState, Inquiry, Tab, WorkflowDecision } from "../models/inquiry.ts";

export function draftVersion({ draft, versions = [], checkpoint }: ConversationState) {
  if (!draft) return;
  return checkpoint ?? (versions.at(-1)?.number ?? 0) + 1;
}

export function deliveryPending(edit: ConversationState) {
  return !!edit.paid && !edit.delivered;
}

export function workflow(
  {
    edit,
    creator,
    brand,
    kind,
    flagged,
    analysisState,
  }: Pick<Inquiry, "edit" | "creator" | "brand" | "kind" | "flagged" | "analysisState">,
  solo: boolean,
  independent = false,
): WorkflowDecision {
  const linked = solo && !independent;
  const decision = (
    actionId: WorkflowDecision["actionId"],
    nextAction: string,
    destination: WorkflowDecision["destination"],
    reason: string,
    status: WorkflowDecision["status"] = "Action needed",
    responsibleParty = "You",
    secondary: string[] = [],
  ): WorkflowDecision => ({ actionId, status, nextAction, destination, reason, responsibleParty, secondary });
  const manager = (why: string) =>
    decision(
      "wait_manager",
      "Waiting for manager",
      "draft",
      why,
      "Waiting",
      "Manager",
      !edit.draft && !flagged && !edit.change ? ["reply"] : [],
    );
  if (edit.junk ?? kind === "Spam")
    return decision(
      "junk",
      "Spam",
      "outcome",
      "Replies are blocked in Spam.",
      "Spam",
      "None",
      linked ? [] : ["return"],
    );
  if (edit.lifecycle === "Closed")
    return decision(
      "closed",
      "Closed",
      "outcome",
      edit.closedReason!,
      "Closed",
      "None",
      linked ? [] : ["reopen"],
    );
  if (flagged)
    return linked
      ? manager("The sender needs review.")
      : decision("verify_sender", "Verify sender", "details", "Check the warning before replying.");
  if (!creator) return decision("assign", "Assign creator", "details", "Choose who this inquiry represents.");
  if (edit.reviewerLost)
    return linked
      ? manager("Review access changed.")
      : decision(
          "resolve_review",
          "Resolve review",
          "details",
          "Restore reviewer access or change the approval policy.",
        );
  if (edit.change)
    return linked
      ? manager(edit.change)
      : decision("review_changes", "Review changes", "changes", edit.change);
  const approval = edit.approval;
  if (approval?.status === "requested")
    return solo
      ? decision(
          "review_reply",
          "Review reply v" + approval.version,
          "review",
          "Review this exact draft before the manager sends it.",
          "Action needed",
          creator,
          ["changes"],
        )
      : decision(
          "await_approval",
          "Awaiting creator approval",
          "review",
          creator + " is reviewing v" + approval.version + ".",
          "Waiting",
          creator,
          ["withdraw"],
        );
  if (edit.waitingFor === "brand")
    return decision(
      "wait_brand",
      "Waiting for " + brand,
      "thread",
      "Waiting for a response from the brand.",
      "Waiting",
      brand,
      linked ? [] : deliveryPending(edit) ? ["resume"] : ["resume", "close"],
    );
  if (edit.draftOwner === "creator" && !solo)
    return decision(
      "wait_creator",
      "Waiting for " + creator,
      "draft",
      creator + " is handling this reply.",
      "Waiting",
      creator,
    );
  if (linked && edit.draftOwner !== "creator") return manager("The manager is handling this inquiry.");
  if (approval)
    return decision(
      "review_and_send",
      "Review and send",
      "review",
      "Reply v" + approval.version + " is approved and unsent.",
      "Action needed",
      "You",
      ["edit"],
    );
  if (edit.draft)
    return edit.feedback
      ? decision("revise", "Revise reply", "draft", edit.feedback)
      : decision("continue_draft", "Continue drafting", "draft", "There is an unsent draft.");
  if (deliveryPending(edit))
    return decision(
      "review_delivery",
      "Review delivery",
      "details",
      "Payment received. Confirm delivery in Deal stage before closing this inquiry.",
      "Action needed",
      "You",
      ["reply"],
    );
  if (
    edit.sent?.at(-1)?.expectResponse === false &&
    Date.parse(edit.sent.at(-1)!.sentAt) >= Date.parse(edit.inbound?.at(-1)?.sentAt ?? "1970-01-01") &&
    edit.lifecycle === "Open"
  )
    return decision(
      "review_outcome",
      "Review outcome",
      "outcome",
      "No response expected. Check outstanding commitments.",
      "Action needed",
      "You",
      ["close", "reply"],
    );
  return decision(
    "reply",
    "Reply",
    "draft",
    analysisState === "ready"
      ? "The latest message needs a response."
      : "Analysis unavailable. Review the message manually.",
    "Action needed",
    "You",
    analysisState === "failed" ? ["retry"] : [],
  );
}

export function inView(m: Inquiry, tab: Tab) {
  if (m.status === "Spam") return tab === "Spam";
  if (tab === "Drafts") return !!m.edit.draft && m.status !== "Closed" && !m.flagged;
  return tab === "All" || m.status === tab;
}

// Both participants see the same record status even when their available actions differ.
export function inquiryStatus({ edit }: Inquiry) {
  if (edit.lifecycle === "Waiting" && edit.waitingFor) return "Waiting on " + edit.waitingFor;
  return edit.lifecycle ?? "New";
}

export function missingOfferLabel({ commercial, status, analysisState, kind }: Inquiry) {
  const current = currentTerms(commercial);
  const field = offerField(current.fields);
  const fee = field && current.entries[field.key];
  if (
    !field || !activeFields(current, kind).includes(field) || status === "Spam" ||
    current.entries.basis?.state === "not_applicable" || fee?.state === "not_applicable"
  )
    return "Not applicable";
  if (fee && !["retired", "rejected"].includes(fee.status)) return "Unclear";
  return analysisState === "ready" ? "Not disclosed" : "Not assessed";
}

export function replyStatus({ edit, delivery }: Inquiry) {
  if (delivery?.status) return "Delivery " + delivery.status;
  if (edit.change || edit.reviewerLost) return "Needs review";
  if (edit.approval?.status === "requested") return "Pending approval";
  if (edit.approval?.status === "approved") return "Approved · Unsent";
  if (edit.feedback) return "Changes requested";
  if (edit.draft) return "Draft";
  if (edit.sent?.length) return "Sent";
  return "";
}

export function priority(m: Inquiry) {
  if (m.status === "Closed") return 5;
  if (m.status === "Spam") return 4;
  if (m.status === "Waiting") return 3;
  if (m.flagged || !m.creatorId || m.analysisState !== "ready" || m.edit.approval?.status === "requested")
    return 0;
  return m.edit.draft ? 1 : 2;
}
