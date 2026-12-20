import { useSyncExternalStore } from "react";
import { enqueue, hasPending, waitForEdits } from "./editQueue.ts";
import { Conflict, readWorkspace, request } from "./apiClient.ts";
import type { WorkspaceData, PanePreferences, WorkspaceSession } from "../models/workspace.ts";
import type { ConversationState, Edit } from "../models/inquiry.ts";
import type { InquiryLayout } from "../models/templateConfiguration.ts";

let current: WorkspaceSession | undefined;

export function connectWorkspace(data: WorkspaceData) {
  const panes = data.preferences?.panes;
  current = {
    ...data,
    panePreferences: panes ? { [data.remote.accountKey]: panes } : {},
  };
  update({});
}

export function disconnectWorkspace() {
  current = undefined;
}

const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useWorkspaceData() {
  const session = useSyncExternalStore(subscribe, () => current);
  if (!session) throw Error("Workspace is not connected.");
  return session;
}

function update(patch: Partial<WorkspaceSession>) {
  if (!current) return;
  current = { ...current, ...patch };
  listeners.forEach((listener) => listener());
}

export function watchMailbox(preserveSelection: () => void, reportError: (message: string) => void) {
  let active = true;
  let revision = "";
  let checking = false;
  const idle = () => active && !document.hidden && !hasPending() &&
    !document.querySelector("dialog[open], .editorPanel") &&
    !document.activeElement?.closest("input, textarea, [contenteditable=true]");
  async function check() {
    const before = current;
    if (!before || checking || !active || document.hidden) return;
    checking = true;
    try {
      const { mailRevision, syncError } = await request("/api/gmail/heartbeat", "post");
      if (!active || current?.remote.accountKey !== before.remote.accountKey) return;
      reportError(syncError || "");
      // Keep syncing while composing. Only replace local records once editing has stopped.
      if (!mailRevision || mailRevision === revision || current !== before || !idle()) return;
      const data = await readWorkspace();
      if (current !== before || data.remote.accountKey !== before.remote.accountKey || !idle()) return;
      revision = mailRevision;
      preserveSelection();
      update({ messages: data.messages, edits: data.edits });
    } catch {
      // Keep the last saved inbox visible and retry on the next poll.
    } finally {
      checking = false;
    }
  }
  void check();
  const timer = setInterval(check, 5000);
  document.addEventListener("visibilitychange", check);
  return () => {
    active = false;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", check);
  };
}

export function setInquiryLayout(layout: InquiryLayout) {
  update({ layout });
}

export async function sendReply(
  uid: string,
  version: number,
  expectedRevision: number,
  expectResponse: boolean,
  onSent: (edit: ConversationState) => void,
) {
  const key = current?.remote.accountKey;
  await waitForEdits();
  if (!current || current.remote.accountKey !== key || current.edits[uid]?.revision !== expectedRevision)
    throw Error("The draft changed. Review it before sending.");
  const commandId = crypto.randomUUID();
  let problem: unknown;
  try {
    await request("/api/messages/{uid}/deliver", "post", { uid }, {
      version, expectedRevision, commandId, expectResponse,
    });
  } catch (error) {
    problem = error;
    // A new Gmail reply can arrive while the editor is holding back inbox refreshes.
    if (error instanceof Conflict && current?.remote.accountKey === key)
      await request("/api/messages/{uid}/sync", "post", { uid }).catch(() => {});
  }
  const latest = await readWorkspace().catch(() => {
    throw Error("Couldn’t confirm delivery. Reload the inbox before trying again.");
  });
  if (!current || current.remote.accountKey !== key || latest.remote.accountKey !== key) return;
  const edit = latest.edits[uid];
  const message = latest.messages.find((item) => item.id === uid);
  if (!message || !edit || (current.edits[uid]?.revision ?? 0) > (edit.revision ?? 0))
    throw Error("The inquiry changed. Reload the inbox to check delivery.");
  // Follow the sent thread before the queue switches to the next inquiry.
  const sent = edit.sent?.some((reply) => reply.id === commandId);
  if (sent) onSent(edit);
  update({
    messages: current.messages.map((item) => item.id === uid ? message : item),
    edits: { ...current.edits, [uid]: edit },
    profiles: latest.profiles,
    remote: { ...current.remote, reviewers: latest.remote.reviewers },
  });
  if (!sent && problem) throw problem;
}

let saving = Promise.resolve();
function persistPreferences(report: (message: string) => void) {
  if (!current) return;
  const { remote, panePreferences } = current;
  const panes = panePreferences[remote.accountKey];
  saving = saving.then(async () => {
    if (current?.remote.accountKey !== remote.accountKey) return;
    await request("/api/preferences", "put", { panes });
  }).catch(() => report("Preferences could not be saved."));
}

export function setPanePreferences(key: string, preferences: PanePreferences, report: (message: string) => void) {
  update({ panePreferences: { [key]: preferences } });
  persistPreferences(report);
}
export function saveEdit(id: string, patch: Edit, solo: boolean, saved?: (state: ConversationState) => void) {
  if (!current || current.remote.solo !== solo) throw Error("Workspace changed. Reload the inquiry.");
  const previous = current.edits[id] ?? {};
  const expectedRevision = previous.revision ?? 0;
  if (patch.expectedRevision !== undefined && patch.expectedRevision !== expectedRevision) return false;
  if (patch.action === "checkpoint" && previous.checkpoint) return false;
  const key = current.remote.accountKey;
  const related = patch.duplicateOf ?? (patch.action === "reopen" ? previous.duplicateOf : undefined);
  const relatedRevision = related ? current.edits[related]?.revision ?? 0 : undefined;
  const commandId = patch.commandId ?? crypto.randomUUID();

  // Reserve queued revisions and keep the composer responsive while the server saves.
  const edits = { ...current.edits };
  edits[id] = { ...previous, revision: expectedRevision + 1 };
  if ("draft" in patch) {
    edits[id].draft = patch.draft;
    if (patch.draft) edits[id].draftOwner = solo ? "creator" : "manager";
    else delete edits[id].draftOwner;
    delete edits[id].checkpoint;
  }
  if (related) edits[related] = { ...edits[related], revision: relatedRevision! + 1 };
  update({ edits });
  enqueue(id, { ...patch, commandId, expectedRevision, relatedRevision }, (receipt) => {
    if (!current || current.remote.accountKey !== key || !receipt.edits) return;
    const merged = { ...current.edits };
    for (const [uid, state] of Object.entries(receipt.edits)) {
      if ((merged[uid]?.revision ?? 0) <= (state.revision ?? 0)) merged[uid] = state;
    }
    const failed = current.messages.find((item) => item.id === id && item.delivery?.status === "failed");
    if (failed && !merged[id].checkpoint) {
      update({
        edits: merged,
        messages: current.messages.map((item) => item === failed
          ? { ...item, delivery: { ...item.delivery!, status: null } } : item),
      });
    } else update({ edits: merged });
    saved?.(merged[id]);
  });
  return true;
}
