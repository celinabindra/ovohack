import type { Schema } from "./api.generated.ts";

export type Pane = "list" | "details";
export type PanePreferences = Schema["Panes"];
export type WorkspaceData = ReturnType<typeof toWorkspaceData>;
export type WorkspaceSession = WorkspaceData & {
  panePreferences: Record<string, PanePreferences>;
  assistant: boolean;
};

export type PendingEdit = {
  id: string;
  patch: Schema["EditPatch"];
  saved: (receipt: Schema["Receipt"]) => void;
};

export function toWorkspaceData(page: Schema["Workspace"]) {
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
