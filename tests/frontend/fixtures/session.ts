import users from "./data/users.json" with { type: "json" };
import profiles from "./data/creators.json" with { type: "json" };
import conversations from "./data/conversations.json" with { type: "json" };
import analyses from "./data/analyses.json" with { type: "json" };
import replies from "./data/replies.json" with { type: "json" };
import { projectEdit } from "./projectEdit.ts";
import defaults from "../../../src/backend/defaults/inquiry.json" with { type: "json" };
import standard from "../../../src/backend/defaults/terms.json" with { type: "json" };
import { applyEdit, checkpoint } from "./applyEdit.ts";
import { inbox as project } from "../../../src/frontend/inbox/buildInbox.ts";
import { initialTerms, mentions, offer } from "./termValues.ts";
import type { Changes, Edit } from "../../../src/frontend/models/inquiry.ts";
import type { InquiryLayout } from "../../../src/frontend/models/templateConfiguration.ts";
import type { PanePreferences } from "../../../src/frontend/models/workspace.ts";

function sampleReply(
  draft,
  creator,
  approved,
  subject = "",
  messageId?: string,
) {
  const at = new Date().toISOString();
  const actor = "Sample inbox";
  const state = { draft, draftAuthor: actor, draftOwner: "manager", lifecycle: "Open" };
  checkpoint(state, { actor, solo: false, creator, blocked: false, subject, messageId }, at);
  if (approved) state.approval = { status: "approved", version: 1, by: "sample", at };
  const action = approved ? "Pre-approved reply loaded" : "Sample draft loaded";
  state.activity = [{ at, actor, action, version: 1 }];
  return state;
}

const byId = new Map(analyses.map((analysis) => [analysis.id, analysis]));
const messages = conversations.map((message) => ({
  ...message,
  creatorId: message.creatorId as string | null,
  history: message.history,
  analysis: byId.get(message.id),
}));
const roster = profiles.map((profile) => ({
  ...profile,
  minimumCurrency: defaults.defaults.currency,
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
  users,
  profiles: roster,
  messages,
  edits: initialEdits,
  panePreferences: {} as Record<string, PanePreferences>,
  independent: false,
  reviewerAvailable: true,
  assistant: true,
};


type WorkspaceData = typeof seed;
let current = structuredClone(seed);
export const getWorkspaceData = () => current;
function update(patch: Partial<WorkspaceData>) {
  current = { ...current, ...patch };
}
function workspace(data, solo) {
  return {
    ...data,
    messages: data.messages.map((m) => ({ ...m.analysis, ...m })),
    remote: {
      solo,
      actor: workspaceUser(data, solo).identity,
      reviewers: data.reviewerAvailable && !data.independent ? [data.users.creator.profileId] : [],
    },
  };
}
export function inbox(data, solo = false) {
  const page = workspace(data, solo);
  const edits = {};
  const quotes = {};
  for (const message of page.messages) {
    const edit = page.edits[message.id];
    const kind = edit.attributes?.type ?? message.kind;
    const summary = offer(edit.commercial, kind, page.layout.defaults.currency);
    quotes[message.id] = mentions(edit.commercial, message, edit.inbound, kind);
    edits[message.id] = { ...edit, summary: {
      parts: [summary.verifiedOffer], flatFee: summary.flatFee, publication: "",
      delivery: quotes[message.id].deliveryDate, paidUsage: false, notApplicable: false,
    } };
  }
  return project({ ...page, edits }, solo, data.independent).map((m) => ({ ...m, fee: m.verifiedOffer, ...quotes[m.id] }));
}
export function workspaceUser(data: WorkspaceData, solo: boolean) {
  const creator = data.profiles.find((p) => p.id === data.users.creator.profileId)!;
  return solo
    ? { identity: creator.name, people: [creator] }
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

export function saveEdit(id: string, patch, solo: boolean) {
  const { edits, messages, profiles, independent, reviewerAvailable } = current;
  const previous = edits[id] ?? {};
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
  const result = projectEdit(workspace(current, solo), id, { ...patch, commandId }, independent);
  if (!result) return previous;
  const next = result.changes[id];
  if (patch.commandId) receipts.set(key, { payload, result: next });
  update({ edits: result.changes });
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
