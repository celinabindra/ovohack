import type { Inquiry } from "../models/inquiry.ts";
import type { ReplyOptions, Suggestion } from "../models/suggestion.ts";
import type { Field } from "../models/termFields.ts";
import { request } from "./apiClient.ts";
import { hasPending } from "./editQueue.ts";
import { describe, valid } from "../inbox/termFieldRules.ts";

export function suggestionKey(m: Inquiry, accountKey: string) {
  return JSON.stringify([accountKey, m.id, m.creatorId, m.edit.revision ?? 0, m.kind, m.creatorTone]);
}

function revision(m: Inquiry) {
  if (hasPending()) throw Error("Wait for your edits to save.");
  return { expectedRevision: m.edit.revision ?? 0 };
}

export function suggestField(m: Inquiry, field?: Field) {
  return request(
    "/api/messages/{uid}/suggestions",
    "post",
    { uid: m.id },
    {
      ...revision(m),
      field: field?.key,
    },
  );
}

export function suggestReply(m: Inquiry, options: ReplyOptions) {
  return request(
    "/api/messages/{uid}/suggestions/reply",
    "post",
    { uid: m.id },
    {
      ...revision(m),
      ...options,
    },
  );
}

export function preview(result: Suggestion, types: string[], field?: Field) {
  const { value, source } = result;
  if (value === null) return "";
  if (!field) return typeof value === "string" && types.includes(value) ? value : "";
  if (!source?.quote || !valid(field, value)) return "";
  return describe(field, value);
}
