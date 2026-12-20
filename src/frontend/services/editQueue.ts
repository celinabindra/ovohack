import { describe } from "../inbox/termFieldRules.ts";
import type { ReplyData } from "../models/reply.ts";
import type { PendingEdit, WorkspaceData } from "../models/workspace.ts";
import { Conflict, readWorkspace, request } from "./apiClient.ts";

const pending: PendingEdit[] = [];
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
export async function waitForEdits() {
  if (writing) {
    await new Promise<void>((resolve) => {
      const unsubscribe = subscribeWrites(() => {
        if (writing) return;
        unsubscribe();
        resolve();
      });
    });
  }
  if (hasPending()) throw Error(failed || "Finish saving your changes first.");
}
export function abandon() {
  if (writing) return false;
  failed = "";
  conflicted = false;
  pending.length = 0;
  notify();
  return true;
}
export function enqueue(id: string, patch: PendingEdit["patch"], saved: PendingEdit["saved"]) {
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
