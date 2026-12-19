import { useSyncExternalStore } from "react";
import users from "./data/users.json";
import profiles from "./data/creators.json";
import conversations from "./data/conversations.json";
import analyses from "./data/analyses.json";
import replies from "./data/replies.json";
import type { Changes, Edit } from "../inbox/model";

const byId = new Map(analyses.map((analysis) => [analysis.id, analysis]));
const seed = {
  users,
  profiles: profiles.map((profile) => ({
    ...profile,
    tone: "",
    organicOnly: false,
    approvalRequired: false,
  })),
  messages: conversations.map((message) => ({ ...message, ...byId.get(message.id)! })),
  edits: replies as Changes,
  enabled: true,
  tone: "",
  profile: null as string | null,
};

export type WorkspaceData = typeof seed;
let current = structuredClone(seed);
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useWorkspaceData(preview = false) {
  return useSyncExternalStore(subscribe, () => (preview ? seed : current));
}

function update(patch: Partial<WorkspaceData>) {
  current = { ...current, ...patch };
  listeners.forEach((listener) => listener());
}

export function workspaceUser(data: WorkspaceData, solo: boolean) {
  const creator = data.profiles.find((p) => p.id === data.users.creator.profileId)!;
  return solo
    ? { identity: creator.name, people: [creator] }
    : { identity: data.users.manager.name, people: data.profiles };
}

export function saveEdit(id: string, patch: Edit) {
  const edits = current.edits;
  update({ edits: { ...edits, [id]: { ...edits[id], ...patch } } });
}

export function saveCreator(profile: WorkspaceData["profiles"][number]) {
  update({ profiles: current.profiles.map((p) => (p.id === profile.id ? profile : p)) });
}

export function setEnabled(enabled: boolean) {
  update({ enabled });
}
export function setTone(tone: string) {
  update({ tone });
}
export function saveProfile(profile: string, tone: string, solo: boolean) {
  if (solo) {
    const {
      people: [creator],
    } = workspaceUser(current, true);
    saveCreator({ ...creator, tone });
    update({ profile });
  } else {
    update({ profile, tone });
  }
}
