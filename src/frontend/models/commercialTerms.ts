import type { Schema } from "./api.generated.ts";

export type Term = Schema["Term"];
export type Evidence = NonNullable<Term["source"]>;
export type Revision = Schema["Revision"];
export type Commercial = Schema["Commercial"];
export type SourceMessage = Pick<Schema["Inbound"], "id" | "message" | "sentAt"> & { outgoing?: boolean };
export type TermsCommand = Schema["TermsCommand"];
export type TermEntries = Revision["entries"];
export type TermAnalysis = Pick<Schema["Message"], "kind" | "fee" | "work" | "date" | "rights" | "exclusive" | "payment">;
