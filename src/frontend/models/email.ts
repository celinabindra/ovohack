import type { Schema } from "./api.generated.ts";
import type { ReplyData } from "./reply.ts";

export type Inbound = Schema["Inbound"];
export type Contact = { name: string; address: string };
export type RecipientFieldName = "to" | "cc" | "bcc";
export type Envelope = { from: string; to: string; cc?: string; outgoing: boolean };

export type ThreadMessageView = ReplyData & {
  attachments?: (Schema["MailFile"] & { uid: string })[];
  id: string;
  sender: string;
  from: string;
  sentAt: string;
  outgoing: boolean;
};
