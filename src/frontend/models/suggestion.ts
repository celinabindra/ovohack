import type { Schema } from "./api.generated.ts";

export type Suggestion = Schema["Suggestion"];
export type ReplyOptions = Omit<Schema["ReplySuggestionRequest"], "expectedRevision">;
export type Intent = ReplyOptions["intent"];
