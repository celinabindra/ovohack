import { describe } from "../inbox/fields.ts";
import type { ReplyData } from "../inbox/model";
import type { paths, Schema } from "./contracts.ts";

export type WorkspaceData = Awaited<ReturnType<typeof readWorkspace>>;

class Conflict extends Error {}

let bearer = "";
export function setToken(value: string) {
  bearer = value;
}
type Json<T> = T extends { content: { "application/json": infer Data } } ? Data : never;
type Result<T> = T extends { responses: { 200: infer Ok } } ? Json<Ok> : never;
type Params<T> = T extends { parameters: { path: infer P } } ? [params: P] : [];
type Body<T> = T extends { requestBody: infer B } ? [body: Json<B>] : [];

export async function request<P extends keyof paths, M extends keyof paths[P] & string>(
  route: P, method: M, ...args: [...Params<paths[P][M]>, ...Body<paths[P][M]>]
): Promise<Result<paths[P][M]>> {
  const params = route.includes("{") ? args.shift() as Record<string, string> : {};
  const path = route.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(params[key]));
  const [body] = args;
  const response = await fetch(path, {
    method: method.toUpperCase(),
    cache: "no-store",
    headers: {
      ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    const detail = result?.detail;
    const message =
      typeof detail === "string"
        ? detail
        : (detail?.message ?? "Workspace unavailable. Check your server or credentials.");
    if (response.status === 409 || response.status === 422) throw new Conflict("Conflict. " + message);
    throw Error(message);
  }
  return result;
}

export async function readWorkspace() {
  const page = await request("/api/workspace", "get");
  if (!Array.isArray(page.messages) || !page.account || !Array.isArray(page.profiles))
    throw Error("Invalid workspace response.");
  const { account, reviewers } = page;
  const profileId = account.creatorId ?? "";
  const remote = {
    actor: account.name,
    accountKey: JSON.stringify([account.workspace, account.role, account.name, account.creatorId]),
    configurationRecords: page.configurationRecords,
    solo: account.role === "creator",
    admin: account.role === "admin" && !account.creatorIds,
    reviewers,
    version: page.templateVersion,
  };
  return {
    remote,
    preferences: page.preferences,
    layout: page.layout,
    profiles: page.profiles,
    edits: page.edits,
    users: {
      manager: { name: page.handler ?? (remote.solo ? "Unassigned" : account.name) },
      creator: { profileId, canCorrectTerms: account.canCorrectTerms === true },
    },
    messages: page.messages,
  };
}

type Job = { id: string; patch: Schema["EditPatch"]; saved: (receipt: Schema["Receipt"]) => void };
const pending: Job[] = [];
let writing = false;
let failed = "";
let conflicted = false;
export const needsReview = () => conflicted;

function plainDraft(draft: ReplyData) {
  return ["To " + draft.to, draft.cc && "Cc " + draft.cc, draft.bcc && "Bcc " + draft.bcc, draft.text]
    .filter(Boolean)
    .join("\n");
}

// Keep the entire write queue intact until the user reviews an authorized, current snapshot.
export async function reviewPending(local: WorkspaceData) {
  const jobs = pending.slice();
  const latest = await readWorkspace();
  if (latest.remote.accountKey !== local.remote.accountKey)
    throw Error("Your account changed. Sign in again to refresh access.");
  const rows = [...new Set(jobs.map((job) => job.id))].map((id) => {
    const message = latest.messages.find((m) => m.id === id);
    if (!message) return { id };
    const patches = jobs.filter((j) => j.id === id).map((j) => j.patch);
    const state = latest.edits[id];
    const creator = latest.profiles.find((p) => p.id === (state.creatorId ?? message.creatorId));
    const events = new Set(local.edits[id]?.activity?.map((e) => e.id));
    const changed = state.activity?.filter((e) => !events.has(e.id)).map((e) => e.actor + " · " + e.action);
    const server = [
      "Revision " + (patches[0].expectedRevision ?? 0) + " → " + (state.revision ?? 0),
      [creator?.name ?? "Unassigned", state.lifecycle ?? "New", state.stage, state.approval?.status]
        .filter(Boolean)
        .join(" · "),
      ...(changed ?? []),
      state.draft && "Draft\n" + plainDraft(state.draft),
    ]
      .filter(Boolean)
      .join("\n");
    const edited = local.edits[id];
    const unsaved: string[] = [];
    for (const patch of patches) {
      if (patch.draft) continue;
      const actions = edited.activity?.filter((a) => a.id?.startsWith(patch.commandId + "-")) ?? [];
      for (const event of actions) unsaved.push(event.action);
      if (patch.note) unsaved.push(patch.note);
      if (!actions.length) {
        if (patch.star !== undefined) unsaved.push(patch.star ? "Star" : "Unstar");
        if (patch.read !== undefined) unsaved.push(patch.read ? "Mark read" : "Mark unread");
        if (patch.action) unsaved.push(patch.action);
      }
      if (patch.terms && "decisions" in patch.terms) {
        for (const { key, entry } of patch.terms.decisions) {
          const def = edited.commercial?.history.at(-1)?.fields.find((f) => f.key === key);
          const value =
            entry.state !== "known"
              ? entry.state.replaceAll("_", " ")
              : def
                ? describe(def, entry.value)
                : JSON.stringify(entry.value);
          const evidence = entry.source?.kind === "email" ? entry.source.quote : entry.source?.reason;
          unsaved.push(
            [def?.label ?? key, value, entry.status, entry.reason, evidence].filter(Boolean).join(" · "),
          );
        }
      }
    }
    if (edited.draft && patches.some((p) => p.draft)) unsaved.push(plainDraft(edited.draft));
    return {
      id,
      title: "#" + message.number + " · " + message.subject,
      server,
      text: unsaved.filter(Boolean).join("\n\n"),
    };
  });
  return {
    rows,
    latest,
    accept: () => conflicted && pending.at(-1) === jobs.at(-1) && abandon(),
  };
}
const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((fn) => fn());
}
export function subscribeWrites(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const writeStatus = () => failed || (pending.length ? "Saving…" : "Saved");
export function hasPending() {
  return pending.length > 0;
}
export function abandon() {
  if (writing) return false;
  failed = "";
  conflicted = false;
  pending.length = 0;
  notify();
  return true;
}
export function enqueue(id: string, patch: Schema["EditPatch"], saved: Job["saved"]) {
  if ("draft" in patch && !patch.draft) patch = { ...patch, action: "discard" };
  if ("riskReviewedBy" in patch && !patch.riskReviewedBy) patch = { ...patch, riskReviewedBy: "" };
  pending.push({ id, patch, saved });
  notify();
  void flush();
}
export async function flush(retry = false) {
  if (writing || conflicted || (failed && !retry)) return;
  failed = "";
  writing = true;
  notify();
  try {
    while (pending.length) {
      const { id, patch, saved } = pending[0];
      const result = await request(
        "/api/messages/{message_id}/edit",
        "patch", {message_id: id},
        patch,
      );
      if (result.revision !== patch.expectedRevision! + 1)
        throw Error("Unexpected saved revision. Reload the inquiry.");
      pending.shift();
      saved(result);
    }
  } catch (error) {
    conflicted = error instanceof Conflict;
    failed = "Unsaved changes · " + (error as Error).message;
  } finally {
    writing = false;
    notify();
  }
}
