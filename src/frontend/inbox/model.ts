export const tabs = ["Priority", "All", "Needs review", "Approved", "Junk"] as const;
export type Tab = (typeof tabs)[number];
export const tones = ["Creator default", "Friendly", "Professional", "Concise", "Formal"];
export const strategies = ["Accept", "Negotiate", "Clarify", "Decline"];
export const stages = [
  "Proposed",
  "Negotiating",
  "Confirmed",
  "Delivered",
  "Paid",
  "Declined",
] as const;
export type DealStage = (typeof stages)[number];
export type Edit = {
  creatorId?: string;
  stage?: DealStage;
  draft?: string;
  status?: string;
  star?: boolean;
  read?: boolean;
  archived?: boolean;
  retried?: boolean;
  strategy?: string;
  tone?: string;
  manual?: boolean;
  previous?: { draft: string; strategy: string; tone: string };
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
  history?: string[];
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
  failed: boolean;
  minimum?: number;
  rightsConflict: boolean;
  creatorTone: string;
  amount: number;
  low: boolean;
  missing: string[];
  reply: string;
  recommendation: string;
  suggestedStrategy: string;
  approvedReply: string;
};
