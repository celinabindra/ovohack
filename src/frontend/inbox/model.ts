export const tabs = ["Priority", "All", "Drafts", "Needs review", "Approved", "Junk"] as const;
export type Tab = (typeof tabs)[number];
export const tones = ["Creator default", "Friendly", "Professional", "Concise", "Formal"];
export const stages = [
  "Proposed",
  "Negotiating",
  "Confirmed",
  "Delivered",
  "Paid",
  "Declined",
] as const;
export type DealStage = (typeof stages)[number];
export type ReplyData = {
  text: string;
  html?: string;
  to: string;
  cc?: string;
  bcc?: string;
  files?: File[];
};
export type Edit = {
  creatorId?: string;
  stage?: DealStage;
  draft?: ReplyData;
  approvedBy?: "creator" | "manager";
  sent?: (ReplyData & { from: string; sentAt: string })[];
  status?: string;
  star?: boolean;
  read?: boolean;
  riskReviewedBy?: string;
  retry?: "pending" | "complete";
};
export type Changes = Record<string, Edit>;
export const money = (value: number) => "$" + value.toLocaleString("en-US");

export type Mail = {
  id: string;
  brand: string;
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
  time: string;
  minutes: number;
  unread: boolean;
  recipient: string;
  creatorAddress: string;
  approvalRequired: boolean;
  history?: {
    id: string;
    outgoing: boolean;
    sender: string;
    address: string;
    recipient: string;
    sentAt: string;
    message: string;
    attachment?: string;
    brief?: string;
  }[];
  attachment?: string;
  brief?: string;
  edit: Edit;
  status: string;
  kind: string;
  fee: string;
  work: string;
  date: string;
  rights: string;
  payment?: string;
  exclusive?: string;
  risk?: string;
  flagged: boolean;
  failed: boolean;
  minimum?: number;
  rightsConflict: boolean;
  creatorTone: string;
  amount: number;
  low: boolean;
  missing: string[];
  reply: string;
  recommendation: string;
};
