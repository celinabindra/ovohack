import { activeFields, currentTerms, type Commercial, type TermsCommand } from "./terms.ts";
import { offerField, standardDefaults } from "./fields.ts";
export type InquiryLayout = {
  defaults?: import("./fields.ts").TermDefaults;
  version: number;
  types: string[];
  summaries: Record<string, string[]>;
};
export const tabs = ["Action needed", "Waiting", "Drafts", "All", "Spam"] as const;
export type Tab = (typeof tabs)[number];
export const tones = ["Creator default", "Friendly", "Professional", "Concise", "Formal"];
export const stages = ["Proposed", "Negotiating", "Confirmed", "Delivered", "Paid", "Declined"] as const;
export type DealStage = (typeof stages)[number];
export type ReplyData = {
  text: string;
  html?: string;
  to: string;
  cc?: string;
  bcc?: string;
  files?: File[];
};
type ConversationFields = {
  attributes?: { brand?: string; contact?: string; type?: string };
  creatorId?: string;
  stage?: DealStage;
  junk?: boolean;
  star?: boolean;
  read?: boolean;
  riskReviewedBy?: string;
  retry?: "pending" | "complete";
};
export const reasons = [
  "Completed",
  "Declined",
  "No response",
  "Duplicate",
  "Cancelled",
  "No further action",
] as const;
export type Closure = (typeof reasons)[number];
export type Inbound = {
  id: string;
  message: string;
  sentAt: string;
  risk?: string;
  recipient?: string;
  cc?: string;
};
export type Lifecycle = "New" | "Open" | "Waiting" | "Closed";
export type Edit = Omit<ConversationFields, "stage"> & {
  stage?: DealStage | "No deal yet";
  terms?: TermsCommand;
  commandId?: string;
  expectedRevision?: number;
  relatedRevision?: number;
  version?: number;
  reason?: string;
  expectResponse?: boolean;
  close?: Closure;
  discardWork?: boolean;
  duplicateOf?: string;
  inbound?: Inbound;
  confirmed?: boolean;
  related?: { id: string; event: "linked" | "unlinked" | "received" };
  note?: string;
  draft?: ReplyData;
  action?:
    | "checkpoint"
    | "request"
    | "approve"
    | "edit"
    | "send"
    | "discard"
    | "withdraw"
    | "changes"
    | "handoff"
    | "start"
    | "wait"
    | "open"
    | "resume"
    | "acknowledge"
    | "reopen";
  restore?: number;
};
export type ReplyVersion = {
  number: number;
  author: string;
  at: string;
  creatorId: string;
  from: string;
  subject: string;
  inboundId?: string;
  termsRevision: number;
  reply: ReplyData;
};
export type Activity = {
  id?: string;
  actor: string;
  scope?: string;
  status?: Lifecycle;
  at: string;
  action: string;
  version?: number;
  note?: { text: string; creatorId?: string };
};
export type ConversationState = ConversationFields & {
  commercial?: Commercial;
  revision?: number;
  lifecycle?: Lifecycle;
  waitingFor?: "creator" | "brand";
  closedReason?: Closure;
  duplicateOf?: string;
  duplicates?: string[];
  inbound?: Inbound[];
  reviewedInbound?: string;
  change?: string;
  feedback?: string;
  termRevision?: number;
  restoreWait?: boolean;
  viewerFlags?: Record<string, { read?: boolean; star?: boolean }>;
  draftOwner?: "creator" | "manager";
  checkpoint?: number;
  reviewerLost?: boolean;
  delivered?: boolean;
  paid?: boolean;
  draft?: ReplyData;
  draftAuthor?: string;
  versions?: ReplyVersion[];
  activity?: Activity[];
  approval?: {
    status: "requested" | "approved";
    version: number;
    by: "creator" | "manager" | "sample";
    forManager?: boolean;
    at?: string;
    reviewer?: string;
  };
  sent?: (ReplyData & {
    from: string;
    sentAt: string;
    version: number;
    id: string;
    expectResponse: boolean;
    provider?: boolean;
  })[];
};
export function draftVersion({ draft, versions = [], checkpoint }: ConversationState) {
  if (!draft) return;
  return checkpoint ?? (versions.at(-1)?.number ?? 0) + 1;
}
export type Changes = Record<string, ConversationState>;
export const money = (value: number, currency = standardDefaults.currency) =>
  value.toLocaleString("en-US", { style: "currency", currency, minimumFractionDigits: 0 });

export type Decision = {
  status: "Action needed" | "Waiting" | "Spam" | "Closed";
  nextAction: string;
  actionId:
    | "reply"
    | "assign"
    | "verify_sender"
    | "resolve_review"
    | "review_changes"
    | "review_reply"
    | "review_and_send"
    | "await_approval"
    | "continue_draft"
    | "revise"
    | "wait_brand"
    | "wait_manager"
    | "wait_creator"
    | "review_outcome"
    | "review_delivery"
    | "closed"
    | "junk";
  destination: "thread" | "details" | "draft" | "review" | "changes" | "outcome";
  reason: string;
  responsibleParty: string;
  secondary: string[];
};
export type Inquiry = Decision & {
  commercial: Commercial;
  comparable: boolean;
  assistant: boolean;
  integrated?: boolean;
  delivery?: { enabled: boolean; status: "pending" | "uncertain" | "failed" | null };
  handler: string;
  canHandle: boolean;
  canCorrectTerms: boolean;
  canCompose: boolean;
  canReview: boolean;
  canRequest: boolean;
  id: string;
  number: number;
  brand: string;
  contact: string;
  sender: string;
  address: string;
  creatorId: string | null;
  creator: string;
  color: string;
  subject: string;
  message: string;
  greeting: string;
  signature: string;
  received: Date;
  lastActivity: Date;
  unread: boolean;
  recipient: string;
  cc?: string;
  originalMailbox: string;
  creatorAddress: string;
  approvalRequired: boolean;
  history?: {
    id: string;
    outgoing: boolean;
    sender: string;
    address: string;
    recipient: string;
    cc?: string;
    sentAt: string;
    message: string;
    attachment?: string;
    brief?: string;
  }[];
  attachment?: string;
  brief?: string;
  edit: ConversationState;
  kind: string;
  fee: string;
  verifiedOffer: string;
  mentionedOffer: string;
  publicationMention: string;
  deliveryMention: string;
  deliveryDate: string;
  work: string;
  date: string;
  rights: string;
  payment?: string;
  exclusive?: string;
  risk?: string;
  flagged: boolean;
  analysisState: "ready" | "failed" | "missing";
  minimum?: number;
  minimumCurrency?: string;
  rightsConflict: boolean;
  creatorTone: string;
  amount: number;
  low: boolean;
  missing: string[];
  reply: string;
  recommendation: string;
};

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
): Decision {
  const linked = solo && !independent;
  const decision = (
    actionId: Decision["actionId"],
    nextAction: string,
    destination: Decision["destination"],
    reason: string,
    status: Decision["status"] = "Action needed",
    responsibleParty = "You",
    secondary: string[] = [],
  ): Decision => ({ actionId, status, nextAction, destination, reason, responsibleParty, secondary });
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
