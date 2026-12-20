import { useSyncExternalStore } from "react";
import { enqueue, type WorkspaceData } from "./api.ts";
import { projectEdit } from "../inbox/projectEdit.ts";
import type { Edit, InquiryLayout } from "../inbox/model";
import type { PanePreferences } from "../inbox/panes";

export { inbox } from "../inbox/inbox.ts";

type Session = WorkspaceData & { panePreferences: Record<string, PanePreferences>; assistant: boolean };
let current: Session | undefined;

export function connectWorkspace(data: WorkspaceData) {
  const previous = current?.remote.accountKey === data.remote.accountKey ? current : undefined;
  current = { ...data, assistant: previous?.assistant ?? true, panePreferences: previous?.panePreferences ?? {} };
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

function update(patch: Partial<Session>) {
  if (!current) return;
  current = { ...current, ...patch };
  listeners.forEach((listener) => listener());
}

export function setInquiryLayout(layout: InquiryLayout) {
  update({ layout });
}
export function setPanePreferences(key: string, preferences: PanePreferences) {
  update({ panePreferences: { ...current?.panePreferences, [key]: preferences } });
}
export function setAssistant(assistant: boolean) {
  update({ assistant });
}

export function saveEdit(id: string, patch: Edit, solo: boolean) {
  if (!current || current.remote.solo !== solo) throw Error("Workspace changed. Reload the inquiry.");
  const previous = current.edits[id] ?? {};
  const commandId = patch.commandId ?? crypto.randomUUID();
  const result = projectEdit(current, id, { ...patch, commandId });
  if (!result) return previous;
  const { changes, relatedRevision } = result;
  enqueue(id, { ...patch, commandId, expectedRevision: previous.revision ?? 0, relatedRevision });
  update({ edits: changes });
  return changes[id];
}
