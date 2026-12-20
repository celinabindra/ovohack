import type { Schema } from "./api.generated.ts";
import type { Commercial, SourceMessage } from "./commercialTerms.ts";
import type { ReviewCreator } from "./creator.ts";
import type { Inbound } from "./email.ts";
import type { ReplyData } from "./reply.ts";

export const tabs = ["Action needed", "Waiting", "Drafts", "All", "Spam"] as const;
export type Tab = (typeof tabs)[number];

export type DealStage = Schema["DealStage"];
export type Closure = Schema["Closure"];
export type Lifecycle = Schema["Lifecycle"];
export type Activity = Schema["Activity"];
export type ConversationState = Schema["ConversationState"] & { draft?: ReplyData };
export type Changes = Record<string, ConversationState>;

// Pending editor state and internal workflow events are separate from HTTP commands.
type Command = { [K in keyof Schema["EditPatch"]]?: NonNullable<Schema["EditPatch"][K]> };
export type Edit = Omit<Command, "draft"> & { draft?: ReplyData };
export type Transition = Omit<Command, "action" | "draft" | "retry"> & {
  action?: Command["action"] | "send";
  draft?: ReplyData;
  retry?: "pending" | "complete";
  expectResponse?: boolean;
  inbound?: Inbound;
  related?: { id: string; event: "linked" | "unlinked" | "received" };
};

export type TransitionContext = {
  actor: string;
  solo: boolean;
  independent?: boolean;
  canCorrectTerms?: boolean;
  creator?: ReviewCreator;
  assignedTo?: string;
  inquiryTypes?: string[];
  reviewerAvailable?: boolean;
  blocked: boolean;
  policyChanged?: boolean;
  subject?: string;
  messageId?: string;
  sources?: SourceMessage[];
  base?: Commercial;
  analysis?: { kind?: string };
};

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
  "history" | "cc" | "attachment" | "brief" | "delivery" | "greeting" | "signature"
> & {
  commercial: Commercial;
  comparable: boolean;
  assistant: boolean;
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
