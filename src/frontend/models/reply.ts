import type { Schema } from "./api.generated.ts";

export const tones = ["Creator default", "Friendly", "Professional", "Concise", "Formal"];

export type ReplyData = Schema["Reply"] & { files?: File[] };
export type ReplyVersion = Schema["ReplyVersion"] & { reply: ReplyData };
export type OpenComposer = (recipients?: Pick<ReplyData, "to" | "cc">) => void;
