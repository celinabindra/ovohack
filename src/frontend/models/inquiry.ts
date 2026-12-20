import type { Schema } from "./api.generated.ts";
import type { Commercial } from "./commercialTerms.ts";
import type { ReplyData } from "./reply.ts";

export const tabs = ["Action needed", "Waiting", "Drafts", "All", "Spam"] as const;
export type Tab = (typeof tabs)[number];

export type DealStage = Schema["DealStage"];
export type Closure = Schema["Closure"];
export type Lifecycle = Schema["Lifecycle"];
export type Activity = Schema["Activity"];
export type ConversationState = Schema["ConversationState"] & { draft?: ReplyData };
export type Changes = Record<string, ConversationState>;

// A draft may include local files while an edit is pending.
type Command = { [K in keyof Schema["EditPatch"]]?: NonNullable<Schema["EditPatch"][K]> };
export type Edit = Omit<Command, "draft"> & { draft?: ReplyData };

export type WorkflowDecision = {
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

export type Inquiry = WorkflowDecision & Pick<Schema["Message"],
  "id" | "number" | "brand" | "sender" | "address" | "creatorId" | "subject" | "message" |
  "history" | "mailbox" | "files" | "cc" | "attachment" | "brief" | "delivery" | "greeting" | "signature"
> & {
  commercial: Commercial;
  comparable: boolean;
  handler: string;
  canHandle: boolean;
  canCorrectTerms: boolean;
  canCompose: boolean;
  canReview: boolean;
  canRequest: boolean;
  contact: string;
  creator: string;
  received: Date;
  lastActivity: Date;
  unread: boolean;
  recipient: string;
  originalMailbox: string;
  creatorAddress: string;
  approvalRequired: boolean;
  edit: ConversationState;
  kind: string;
  verifiedOffer: string;
  deliveryDate: string;
  date: string;
  risk?: string;
  flagged: boolean;
  needsReview: boolean;
  minimum?: number;
  minimumCurrency: string;
  rightsConflict: boolean;
  creatorTone: string;
  amount: number;
  low: boolean;
};
