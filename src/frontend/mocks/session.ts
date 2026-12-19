import { useSyncExternalStore } from "react";
import users from "./data/users.json";
import profiles from "./data/creators.json";
import conversations from "./data/conversations.json";
import analyses from "./data/analyses.json";
import replies from "./data/replies.json";
import type { Changes, Edit } from "../inbox/model";

type PreferenceDraft = Partial<{
  minimum: string;
  tone: string;
  organicOnly: boolean;
  approvalRequired: boolean;
}>;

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
  preferenceDrafts: {} as Record<string, PreferenceDraft>,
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

export async function retryAnalysis(id: string) {
  if (current.edits[id]?.retry) return;
  saveEdit(id, { retry: "pending" });
  await new Promise((resolve) => setTimeout(resolve, 700));
  saveEdit(id, { retry: "complete", status: "Priority" });
}

export function setPreferenceDraft(key: string, draft?: PreferenceDraft) {
  const preferenceDrafts = { ...current.preferenceDrafts };
  if (draft && Object.keys(draft).length) preferenceDrafts[key] = draft;
  else delete preferenceDrafts[key];
  update({ preferenceDrafts });
}

export function saveCreator(profile: WorkspaceData["profiles"][number]) {
  const previous = current.profiles.find((p) => p.id === profile.id)!;
  const edits = { ...current.edits };
  let moved = 0;
  if (previous.approvalRequired !== profile.approvalRequired) {
    for (const message of current.messages) {
      const edit = edits[message.id];
      if (!edit?.draft || (edit.creatorId ?? message.creatorId) !== profile.id) continue;
      if (message.risk && !edit.riskReviewedBy) continue;
      if (profile.approvalRequired) {
        if (edit.status !== "Approved" || edit.approvedBy === "creator") continue;
      } else if (edit.status !== "Needs review") continue;

      edits[message.id] = {
        ...edit,
        status: profile.approvalRequired ? "Needs review" : "Priority",
        approvedBy: undefined,
      };
      moved++;
    }
  }
  update({ profiles: current.profiles.map((p) => (p.id === profile.id ? profile : p)), edits });
  return moved;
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
