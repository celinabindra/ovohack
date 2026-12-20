import type { Schema } from "./api.generated.ts";

export type Field = Schema["TermField"];
export type Kind = Schema["Kind"];
export type FieldCondition = Schema["Test"];
export type Template = Schema["Template"];
export type Amount = Schema["Amount"];
export type Duration = Schema["Duration"];
export type Row = Schema["Row"];
export type Value = Schema["Value"];
export type TermDefaults = Schema["TermDefaults"];
export type Values = Record<string, Value | undefined>;
