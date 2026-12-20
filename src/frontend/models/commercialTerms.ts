import type { Schema } from "./api.generated.ts";

export type Term = Schema["Term"];
export type Evidence = NonNullable<Term["source"]>;
export type Revision = Schema["Revision"];
export type Commercial = Schema["Commercial"];
export type TermsCommand = Schema["TermsCommand"];
