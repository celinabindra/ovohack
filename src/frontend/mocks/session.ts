import { enqueue, type readWorkspace } from "../services/api.ts";
import { useSyncExternalStore } from "react";
import users from "./data/users.json" with { type: "json" };
import profiles from "./data/creators.json" with { type: "json" };
import conversations from "./data/conversations.json" with { type: "json" };
import analyses from "./data/analyses.json" with { type: "json" };
import replies from "./data/replies.json" with { type: "json" };
import { applyEdit, sampleReply } from "./history.ts";
import { initialTerms } from "../inbox/terms.ts";
import defaults from "./data/inquiry.json" with { type: "json" };
import { standard, standardDefaults, type Template } from "../inbox/fields.ts";
import type { Changes, Edit, InquiryLayout } from "../inbox/model";
import type { PanePreferences } from "../inbox/panes";

type PreferenceDraft = Partial<{
  minimum: string;
  minimumCurrency: string;
  tone: string;
  organicOnly: boolean;
  approvalRequired: boolean;
}>;

const byId = new Map(analyses.map((analysis) => [analysis.id, analysis]));
const messages = conversations.map((message) => ({
  ...message,
  creatorId: message.creatorId as string | null,
  history: message.history,
  analysis: byId.get(message.id),
}));
const roster = profiles.map((profile) => ({
  ...profile,
  minimumCurrency: standardDefaults.currency,
  tone: "",
  organicOnly: false,
  approvalRequired: false,
}));
const initialEdits: Changes = {};
for (const [id, { draft, approval }] of Object.entries(replies)) {
  const message = messages.find((m) => m.id === id)!;
  const creator = roster.find((p) => p.id === message.creatorId)!;
  initialEdits[id] = sampleReply(draft, creator, approval === "approved", message.subject, message.id);
}
function initial(m: (typeof messages)[number], template = standard) {
  return initialTerms({ ...m, sentAt: m.received }, m.analysis?.failed ? undefined : m.analysis, template);
}
for (const m of messages) initialEdits[m.id] = { ...initialEdits[m.id], commercial: initial(m) };
const seed = {
  layout: defaults as InquiryLayout,
  templates: [standard],
  templateLog: [] as {
    version: number;
    reason: string;
    at: string;
    actor: string;
    changes?: string[];
    affected?: string[];
  }[],
  users,
  profiles: roster,
  messages,
  edits: initialEdits,
  preferenceDrafts: {} as Record<string, PreferenceDraft>,
  panePreferences: {} as Record<string, PanePreferences>,
  enabled: true,
  independent: false,
  reviewerAvailable: true,
  assistant: true,
  tone: "",
  profile: null as string | null,
};

export type WorkspaceData = typeof seed & { remote?: Awaited<ReturnType<typeof readWorkspace>>["remote"] };
let current: WorkspaceData = structuredClone(seed);
let local: WorkspaceData | undefined;
export function connectWorkspace(data: Awaited<ReturnType<typeof readWorkspace>>) {
  if (!local) local = current;
  const { assistant, panePreferences } = current;
  current = { ...structuredClone(seed), ...data, assistant, panePreferences };
  receipts.clear();
  update({});
}
export function disconnectWorkspace() {
  if (local) {
    current = local;
    local = undefined;
    receipts.clear();
    update({});
  }
}
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getWorkspaceData = () => current;
export function useWorkspaceData(preview = false): WorkspaceData {
  return useSyncExternalStore(subscribe, () => (preview ? seed : current));
}

function update(patch: Partial<WorkspaceData>) {
  current = { ...current, ...patch };
  listeners.forEach((listener) => listener());
}

export function workspaceUser(data: WorkspaceData, solo: boolean) {
  const creator = data.profiles.find((p) => p.id === data.users.creator.profileId)!;
  return solo
    ? { identity: data.remote?.actor ?? creator.name, people: [creator] }
    : { identity: data.users.manager.name, people: data.profiles };
}

const receipts = new Map<string, { payload: string; result: Changes[string] }>();
export function resetDemo(independent = false) {
  receipts.clear();
  const fresh = structuredClone(seed);
  if (independent) {
    for (const edit of Object.values(fresh.edits)) edit.draftOwner = "creator";
  }
  update({ ...fresh, independent });
}
export function setInquiryLayout(layout: InquiryLayout) {
  update({ layout });
}
export function setPanePreferences(key: string, preferences: PanePreferences) {
  update({ panePreferences: { ...current.panePreferences, [key]: preferences } });
}
export function applyDemoTemplate(template: Template, reason: string, changes: string[], migrated?: Changes) {
  if (current.remote) return;
  const audit = {
    version: template.version,
    reason,
    actor: current.independent ? current.profiles[0].name : current.users.manager.name,
    at: new Date().toISOString(),
    changes,
    affected: migrated && Object.keys(migrated),
  };
  update({
    templates: migrated ? current.templates : [...current.templates, template],
    templateLog: [audit, ...current.templateLog],
    edits: migrated ? { ...current.edits, ...migrated } : current.edits,
  });
}
export function setAssistant(assistant: boolean) {
  update({ assistant });
}
export function demoDuplicate(id: string) {
  const m = current.messages.find((message) => message.id === id)!;
  const number = Math.max(...current.messages.map((x) => x.number)) + 1;
  const copy = {
    ...m,
    number,
    id: crypto.randomUUID(),
    creatorId: current.edits[id]?.creatorId ?? m.creatorId,
    history: undefined,
    received: new Date().toISOString(),
    unread: true,
  };
  update({
    messages: [copy, ...current.messages],
    edits: { ...current.edits, [copy.id]: { commercial: initial(copy, current.templates.at(-1)) } },
  });
  return copy.id;
}

export function saveEdit(id: string, patch: Edit, solo: boolean) {
  const { edits, messages, profiles, independent, reviewerAvailable } = current;
  const previous = edits[id] ?? {};
  if (
    current.remote &&
    (current.remote.solo !== solo ||
      patch.action === "send" ||
      patch.inbound ||
      patch.draft?.files?.length)
  )
    return previous;
  const message = messages.find((m) => m.id === id)!;
  if (!message) return previous;
  const creator = profiles.find((p) => p.id === (previous.creatorId ?? message.creatorId));
  const viewer = workspaceUser(current, solo);
  if (
    (solo && (!creator || creator.id !== current.users.creator.profileId || !reviewerAvailable)) ||
    (!solo && independent) ||
    patch.related ||
    (solo && !independent && patch.inbound)
  )
    return previous;
  const commandId = patch.commandId ?? crypto.randomUUID();
  const key = viewer.identity + "/" + commandId;
  const payload = JSON.stringify([id, patch], (_, v) =>
    v instanceof File ? [v.name, v.size, v.lastModified] : v,
  );
  const prior = receipts.get(key);
  if (prior) return prior.payload === payload ? prior.result : previous;
  const targetId = patch.duplicateOf ?? previous.duplicateOf;
  const target = messages.find((m) => m.id === targetId);
  const original = edits[targetId ?? ""] ?? {};
  if (
    patch.duplicateOf &&
    (!target ||
      !creator ||
      target === message ||
      original.duplicateOf ||
      original.lifecycle === "Closed" ||
      (original.junk ?? target.analysis?.kind === "Spam") ||
      previous.duplicates?.length ||
      (original.creatorId ?? target.creatorId) !== creator.id)
  )
    return previous;
  if (patch.creatorId && previous.duplicates?.length) return previous;
  const risk = previous.inbound?.find((m) => m.risk)?.risk ?? message.analysis?.risk;
  const ctx = {
    actor: patch.inbound ? message.sender : patch.retry === "complete" ? "Deal Desk" : viewer.identity,
    solo,
    independent,
    canCorrectTerms: current.users.creator.canCorrectTerms,
    creator,
    reviewerAvailable: current.remote
      ? current.remote.reviewers.includes(creator?.id ?? "")
      : !independent && reviewerAvailable && creator?.id === current.users.creator.profileId,
    inquiryTypes: current.layout.types,
    assignedTo: profiles.find((p) => p.id === patch.creatorId)?.name,
    subject: message.subject,
    messageId: id,
    base: current.remote
      ? previous.commercial && {
          template: previous.commercial.template,
          history: [previous.commercial.history[0]],
        }
      : patch.creatorId
        ? initial(message, previous.commercial?.template)
        : undefined,
    analysis: message.analysis,
    sources: [
      {
        id,
        message: [message.greeting, message.message, message.signature].filter(Boolean).join("\n\n"),
        sentAt: message.received,
      },
      ...(message.history ?? []),
      ...(previous.inbound ?? []),
      ...(previous.sent ?? []).map((m) => ({ ...m, message: m.text, outgoing: true })),
    ],
    blocked: (previous.junk ?? message.analysis?.kind === "Spam") || (!!risk && !previous.riskReviewedBy),
  };
  const next = applyEdit(previous, { ...patch, commandId }, ctx);
  if (next === previous) return previous;
  const changes = { ...edits, [id]: next };
  if (target && (patch.duplicateOf || patch.action === "reopen" || patch.inbound)) {
    const event = patch.inbound ? "received" : patch.duplicateOf ? "linked" : "unlinked";
    changes[target.id] = applyEdit(
      original,
      { related: { id, event } },
      { ...ctx, messageId: target.id, subject: target.subject },
    );
  }
  if (patch.commandId) receipts.set(key, { payload, result: next });
  if (current.remote) {
    const relatedRevision =
      target && (patch.duplicateOf || patch.action === "reopen") ? (original.revision ?? 0) : undefined;
    enqueue(id, { ...patch, commandId, expectedRevision: previous.revision ?? 0, relatedRevision });
  }
  update({ edits: changes });
  return next;
}

export function setReviewer(reviewerAvailable: boolean) {
  const profile = current.profiles.find((p) => p.id === current.users.creator.profileId)!;
  const edits = { ...current.edits };
  for (const m of current.messages) {
    const state = edits[m.id];
    if ((state?.creatorId ?? m.creatorId) !== profile.id || !(state?.approval || state?.reviewerLost))
      continue;
    edits[m.id] = applyEdit(
      state,
      {},
      {
        actor: current.users.manager.name,
        solo: false,
        creator: profile,
        blocked: false,
        policyChanged: true,
        reviewerAvailable,
      },
    );
  }
  update({ reviewerAvailable, edits });
}

export async function retryAnalysis(id: string, solo: boolean) {
  if (current.edits[id]?.retry) return;
  if (current.remote) {
    saveEdit(id, { retry: "complete" }, solo);
    return;
  }
  saveEdit(id, { retry: "pending" }, solo);
  await new Promise((resolve) => setTimeout(resolve, 700));
  saveEdit(id, { retry: "complete" }, solo);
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
  if (!current.independent && previous.approvalRequired !== profile.approvalRequired) {
    for (const message of current.messages) {
      const edit = edits[message.id];
      if (!edit?.draft || (edit.creatorId ?? message.creatorId) !== profile.id) continue;
      if (message.analysis?.risk && !edit.riskReviewedBy) continue;
      if (profile.approvalRequired) {
        if (edit.approval?.status !== "approved" || edit.approval.by === "creator") continue;
      } else if (edit.approval?.status !== "requested" && !edit.reviewerLost) continue;

      edits[message.id] = applyEdit(
        edit,
        { action: profile.approvalRequired ? "request" : "edit" },
        {
          actor: profile.name,
          solo: true,
          creator: profile,
          blocked: false,
          policyChanged: true,
          reviewerAvailable: current.reviewerAvailable,
        },
      );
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
