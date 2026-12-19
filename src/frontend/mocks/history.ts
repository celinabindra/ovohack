import {
  deliveryPending,
  reasons,
  stages,
  type ConversationState,
  type Edit,
  type ReplyData,
  type ReplyVersion,
  type Lifecycle,
} from "../inbox/model.ts";

import { revise, suggestRevision, type SourceMessage, type Commercial } from "../inbox/terms.ts";
type Person = { id: string; name: string; address: string; approvalRequired: boolean };
type Context = {
  actor: string;
  solo: boolean;
  independent?: boolean;
  canCorrectTerms?: boolean;
  creator?: Person;
  assignedTo?: string;
  inquiryTypes?: string[];
  reviewerAvailable?: boolean;
  blocked: boolean;
  policyChanged?: boolean;
  subject?: string;
  messageId?: string;
  agreement?: boolean;
  sources?: SourceMessage[];
  base?: Commercial;
  analysis?: Parameters<typeof suggestRevision>[2];
};

function copy(reply: ReplyData) {
  return { ...reply, ...(reply.files && { files: [...reply.files] }) };
}

const sender = (p: Person) => p.name + " <" + p.address + ">";
function matches(v: ReplyVersion, state: ConversationState, ctx: Context) {
  const draft = state.draft!;
  const files = v.reply.files ?? [];
  return (
    v.creatorId === ctx.creator?.id &&
    v.from === sender(ctx.creator) &&
    v.subject === (ctx.subject ?? "") &&
    v.termsRevision === (state.termRevision ?? 0) &&
    v.inboundId === (state.inbound?.at(-1)?.id ?? ctx.messageId) &&
    (["text", "html", "to", "cc", "bcc"] as const).every((k) => v.reply[k] === draft[k]) &&
    files.length === (draft.files?.length ?? 0) &&
    files.every((file, i) => file === draft.files![i])
  );
}

function checkpoint(state: ConversationState, ctx: Context, at: string) {
  if (!state.draft || !ctx.creator) return;
  const versions = state.versions ?? [];
  const last = versions.at(-1);
  if (last && last.number === state.checkpoint && matches(last, state, ctx)) return last;
  const v: ReplyVersion = {
    number: (last?.number ?? 0) + 1,
    author: state.draftAuthor!,
    at,
    creatorId: ctx.creator.id,
    from: sender(ctx.creator),
    subject: ctx.subject ?? "",
    reply: copy(state.draft),
    inboundId: state.inbound?.at(-1)?.id ?? ctx.messageId,
    termsRevision: state.termRevision ?? 0,
  };
  state.versions = [...versions, v];
  state.checkpoint = v.number;
  return v;
}

export function sampleReply(
  draft: ReplyData,
  creator: Person,
  approved: boolean,
  subject = "",
  messageId?: string,
): ConversationState {
  const at = new Date().toISOString();
  const actor = "Sample inbox";
  const state: ConversationState = { draft, draftAuthor: actor, draftOwner: "manager", lifecycle: "Open" };
  checkpoint(state, { actor, solo: false, creator, blocked: false, subject, messageId }, at);
  if (approved) state.approval = { status: "approved", version: 1, by: "sample", at };
  const action = approved ? "Pre-approved reply loaded" : "Sample draft loaded";
  state.activity = [{ at, actor, action, version: 1 }];
  return state;
}

export function validReply(reply: ReplyData) {
  return (
    !!(reply.text.trim() || reply.files?.length) &&
    !!reply.to.trim() &&
    [reply.to, reply.cc, reply.bcc]
      .filter(Boolean)
      .every(
        (field) =>
          !/[\r\n]/.test(field!) &&
          field!.split(",").every((email) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email.trim())),
      )
  );
}

export function applyEdit(previous: ConversationState, patch: Edit, ctx: Context): ConversationState {
  const { actor, creator, solo, blocked, assignedTo } = ctx;
  const { action, draft, restore, note, reason, commandId, inbound, related } = patch;
  const revision = previous.revision ?? 0;
  if (patch.expectedRevision !== undefined && patch.expectedRevision !== revision) return previous;
  const state = { ...previous, revision: revision + 1, lifecycle: previous.lifecycle ?? "New" };
  const at = new Date().toISOString();
  const by = solo ? "creator" : "manager";
  const handler = !solo || !!ctx.independent;
  const own = !state.draft || (state.draftOwner ?? "manager") === by;
  const closed = state.lifecycle === "Closed";
  const pending = state.approval?.status === "requested";
  function set(status: Lifecycle, waitingFor?: ConversationState["waitingFor"]) {
    state.lifecycle = status;
    state.waitingFor = waitingFor;
    if (status !== "Closed") state.closedReason = undefined;
  }
  function log(action: string, version?: number, scope?: string) {
    const activity = state.activity ?? [];
    state.activity = [
      ...activity,
      {
        id: (commandId ?? String(state.revision)) + "-" + activity.length,
        actor,
        at,
        action,
        version,
        scope,
        status: state.lifecycle,
      },
    ];
  }
  function revoke() {
    if (!state.approval) return;
    if (pending) set("Open");
    log(pending ? "Approval request withdrawn" : "Approval invalidated", state.approval.version, creator?.id);
    state.approval = undefined;
  }
  function clear() {
    state.draft =
      state.draftOwner =
      state.draftAuthor =
      state.checkpoint =
      state.approval =
      state.feedback =
      state.reviewerLost =
        undefined;
  }
  function invalidate(message: string) {
    checkpoint(state, ctx, at);
    revoke();
    state.restoreWait = false;
    state.checkpoint = undefined;
    set("Open");
    state.change = message;
  }
  if (patch.star !== undefined || patch.read !== undefined) {
    const flags = { ...state.viewerFlags?.[actor] };
    if (patch.read !== undefined) flags.read = patch.read;
    if (patch.star !== undefined) flags.star = patch.star;
    state.viewerFlags = { ...state.viewerFlags, [actor]: flags };
    if (Object.keys(patch).every((k) => ["star", "read", "expectedRevision", "commandId"].includes(k)))
      return state;
  }
  if (inbound) {
    if (
      !inbound.id ||
      !inbound.message.trim() ||
      inbound.id === ctx.messageId ||
      state.inbound?.some((m) => m.id === inbound.id)
    )
      return previous;
    if (state.lifecycle !== "New" && !state.duplicateOf)
      invalidate("A new message arrived. Check the latest terms before replying.");
    if (state.commercial && !state.duplicateOf) {
      state.commercial = suggestRevision(state.commercial, inbound);
      state.termRevision = state.commercial.history.length - 1;
      if (state.commercial.pending) state.change = "The brand proposed new terms. Check the revised offer.";
    }
    state.inbound = [...(state.inbound ?? []), inbound];
    if (inbound.risk) state.riskReviewedBy = undefined;
    state.viewerFlags = Object.fromEntries(
      Object.entries(state.viewerFlags ?? {}).map(([key, flags]) => [key, { ...flags, read: false }]),
    );
    log("New message received");
  } else if (related) {
    const ids = state.duplicates ?? [];
    if (related.event === "received") invalidate("New mail on a linked duplicate. Review its thread.");
    else
      state.duplicates =
        related.event === "linked" ? [...ids, related.id] : ids.filter((id) => id !== related.id);
    log("Duplicate " + related.id + " · " + related.event);
  } else if (note?.trim()) {
    log("Internal note added", undefined, creator?.id);
    state.activity!.at(-1)!.note = { text: note.trim(), creatorId: creator?.id };
  } else if ("junk" in patch && handler) {
    if (state.junk === patch.junk) return previous;
    if (patch.junk) revoke();
    state.junk = patch.junk;
    log(patch.junk ? "Moved to Spam" : "Returned from Spam");
  } else if (state.junk) return previous;
  else if (action === "reopen" && handler && closed) {
    set("Open");
    state.duplicateOf = undefined;
    log("Reopened · " + previous.closedReason);
  } else if (closed) return previous;
  else if (patch.close && handler) {
    if (
      deliveryPending(state) ||
      !reasons.includes(patch.close) ||
      (patch.close === "Duplicate") !== !!patch.duplicateOf ||
      (state.draft && (!patch.discardWork || !own))
    )
      return previous;
    if (state.draft) {
      const v = checkpoint(state, ctx, at);
      revoke();
      clear();
      log("Draft discarded on closure", v?.number, creator?.id);
    }
    state.change = undefined;
    state.restoreWait = false;
    state.duplicateOf = patch.duplicateOf;
    set("Closed");
    state.closedReason = patch.close;
    log("Closed · " + patch.close + (patch.duplicateOf ? " · " + patch.duplicateOf : ""));
  } else if ("riskReviewedBy" in patch && handler) {
    if (!patch.riskReviewedBy) {
      checkpoint(state, ctx, at);
      revoke();
    }
    state.riskReviewedBy = patch.riskReviewedBy ? actor : undefined;
    log(patch.riskReviewedBy ? "Payment warning cleared" : "Payment warning reopened");
  } else if (
    blocked ||
    (deliveryPending(state) && (patch.attributes || action === "open" || action === "start"))
  )
    return previous;
  else if (assignedTo && handler && patch.creatorId && !solo) {
    if (
      ctx.agreement ||
      state.sent?.length ||
      (creator && !patch.confirmed) ||
      creator?.id === patch.creatorId
    )
      return previous;
    checkpoint(state, ctx, at);
    revoke();
    clear();
    state.creatorId = patch.creatorId;
    if (creator) {
      state.commercial = ctx.base;
      state.termRevision = 0;
    }
    state.stage = state.change = state.restoreWait = undefined;
    set("Open");
    log(creator ? "Reassigned from " + creator.name + " to " + assignedTo : "Assigned to " + assignedTo);
  } else if (patch.retry && handler) {
    state.retry = patch.retry;
    if (patch.retry === "complete" && ctx.analysis && state.commercial && ctx.sources?.[0]) {
      if (state.draft) invalidate("Analysis updated. Check your draft against the latest terms.");
      state.commercial = suggestRevision(state.commercial, ctx.sources[0], ctx.analysis);
      state.termRevision = state.commercial.history.length - 1;
    }
    log(patch.retry === "pending" ? "Analysis retried" : "Analysis completed");
  } else if (action === "start" && handler && state.lifecycle === "New") {
    set("Open");
    log("Started handling");
  } else if (patch.attributes && handler) {
    const { brand, contact, type } = patch.attributes;
    if (type !== undefined && !ctx.inquiryTypes?.includes(type)) return previous;
    const changes = { ...state.attributes };
    const labels: string[] = [];
    for (const [key, value] of Object.entries({ brand, contact, type })) {
      if (value === undefined) continue;
      if (typeof value !== "string" || !value.trim() || value.length > 120 || /[\r\n]/.test(value))
        return previous;
      if (changes[key as keyof typeof changes] !== value.trim()) {
        changes[key as keyof typeof changes] = value.trim();
        labels.push(key + " to " + value.trim());
      }
    }
    if (!labels.length) return previous;
    state.attributes = changes;
    log("Updated " + labels.join(", "));
  } else if (!creator) return previous;
  else if (action === "wait" && handler) {
    if (
      state.lifecycle !== "Open" ||
      state.change ||
      state.draft ||
      state.reviewerLost ||
      deliveryPending(state)
    )
      return previous;
    set("Waiting", "brand");
    state.restoreWait = false;
    log("Waiting on brand");
  } else if (action === "open" && handler && state.waitingFor === "brand") {
    state.restoreWait = false;
    set("Open");
    log("Resumed handling");
  } else if (patch.terms && state.commercial) {
    if (
      !handler &&
      (!ctx.canCorrectTerms ||
        patch.terms.op !== "decide" ||
        patch.terms.decisions.some((d) => d.field || d.entry.status !== "verified"))
    )
      return previous;
    let record;
    try {
      record = revise(state.commercial, patch.terms, actor, ctx.sources ?? [], at);
    } catch {
      return previous;
    }
    if (state.draft) invalidate("Commercial terms changed. Review the draft against the new terms.");
    if (state.lifecycle === "New") set("Open");
    state.commercial = record;
    const p = record.history.at(-1)!;
    state.termRevision = p.revision;
    log(
      { brand_proposal: "Proposal", creator_counter: "Counter", agreement: "Agreement" }[p.position] +
        " r" +
        p.revision +
        " · " +
        p.reason,
      undefined,
      creator.id,
    );
  } else if (action === "acknowledge" && state.change && handler) {
    state.change = undefined;
    state.reviewedInbound = state.inbound?.at(-1)?.id ?? ctx.messageId;
    log("Changes reviewed");
  } else if (action === "resume" && state.waitingFor === "brand" && handler) {
    state.restoreWait = true;
    set("Open");
    log("Follow-up started");
  } else if (patch.stage && handler && stages.includes(patch.stage)) {
    const next = patch.stage;
    if (
      state.stage === next ||
      (["Confirmed", "Delivered", "Paid"].includes(next) && !ctx.agreement) ||
      (["Paid", "Delivered"].includes(next) && !patch.confirmed) ||
      (state.stage &&
        stages.indexOf(next) < stages.indexOf(state.stage) &&
        !reason?.trim() &&
        !(next === "Delivered" && state.paid && !state.delivered))
    )
      return previous;
    state.stage = next;
    if (next === "Paid") state.paid = true;
    if (next === "Delivered") state.delivered = true;
    if (state.lifecycle === "New") set("Open");
    log(
      "Stage changed from " + (previous.stage ?? "None") + " to " + next + (reason ? " · " + reason : ""),
      undefined,
      creator.id,
    );
  } else if (ctx.policyChanged) {
    if (!state.draft || state.draftOwner !== "manager") return previous;
    const version = state.approval?.version;
    revoke();
    state.reviewerLost = creator.approvalRequired && ctx.reviewerAvailable === false;
    if (creator.approvalRequired && !state.reviewerLost && version) {
      state.approval = { status: "requested", version, by: "manager", at, reviewer: creator.id };
      set("Waiting", "creator");
    }
    log(state.reviewerLost ? "Reviewer unavailable" : "Review policy updated", version);
  } else if (state.change || state.reviewerLost) return previous;
  else if (pending && solo && (action === "approve" || action === "changes")) {
    const v = state.versions?.at(-1);
    if (
      !v ||
      !state.draft ||
      !matches(v, state, ctx) ||
      state.approval?.reviewer !== creator.id ||
      ctx.reviewerAvailable === false ||
      (patch.version !== undefined && patch.version !== v.number)
    )
      return previous;
    set("Open");
    if (action === "changes") {
      if (!reason?.trim()) return previous;
      state.feedback = reason.trim();
      state.approval = undefined;
      log("Changes requested · " + state.feedback, v.number, creator.id);
    } else {
      state.approval = { status: "approved", version: v.number, by, forManager: true, reviewer: actor, at };
      log("Reply approved", v.number, creator.id);
    }
  } else if (!own) return previous;
  else if (pending) {
    if (action !== "withdraw") return previous;
    revoke();
  } else if (restore !== undefined) {
    const source = state.versions?.find((v) => v.number === restore && v.creatorId === creator.id);
    if (!source || source.number === state.checkpoint) return previous;
    checkpoint(state, ctx, at);
    revoke();
    state.restoreWait = state.waitingFor === "brand" || state.restoreWait;
    set("Open");
    state.draft = copy(source.reply);
    state.draftAuthor = actor;
    state.draftOwner = by;
    state.checkpoint = undefined;
    const restored = checkpoint(state, ctx, at)!;
    log("Restored v" + restore + " as a new draft", restored.number, creator.id);
  } else if (action === "discard" || ("draft" in patch && !draft)) {
    if (!state.draft && !(handler && state.restoreWait)) return previous;
    const v = checkpoint(state, ctx, at);
    revoke();
    clear();
    if (state.restoreWait) set("Waiting", "brand");
    state.restoreWait = false;
    log(!v ? "Follow-up cancelled" : action === "discard" ? "Draft discarded" : "Draft cleared", v?.number, creator.id);
  } else if (draft) {
    if (!draft.text.trim() && !draft.files?.length) return previous;
    revoke();
    if (state.waitingFor === "brand") state.restoreWait = true;
    set("Open");
    if (!state.draft || state.checkpoint)
      log(
        state.draft ? "Draft revised" : "Draft created",
        (state.versions?.at(-1)?.number ?? 0) + 1,
        creator.id,
      );
    state.draft = copy(draft);
    state.draftOwner = by;
    state.draftAuthor = actor;
    state.feedback = state.checkpoint = undefined;
  } else if (state.draft && action) {
    const v = checkpoint(state, ctx, at)!;
    if (patch.version !== undefined && patch.version !== v.number) return previous;
    if (action === "checkpoint") {
      if (previous.checkpoint === v.number) return previous;
    } else if (action === "handoff" && !ctx.independent && ctx.reviewerAvailable !== false) {
      revoke();
      state.draftOwner = solo ? "manager" : "creator";
      log("Draft handed to " + (solo ? "manager" : creator.name), v.number, creator.id);
    } else if (action === "edit" && state.approval) revoke();
    else if (!validReply(state.draft)) return previous;
    else if (!state.approval && (action === "request" || action === "approve")) {
      if (action === "request") {
        if (solo || ctx.reviewerAvailable === false) return previous;
        set("Waiting", "creator");
      } else if (!solo && creator.approvalRequired) return previous;
      state.approval = {
        status: action === "request" ? "requested" : "approved",
        version: v.number,
        by,
        reviewer: action === "request" ? creator.id : actor,
        at,
      };
      log(action === "request" ? "Approval requested" : "Reply approved", v.number, creator.id);
    } else if (action === "send") {
      const approval = state.approval;
      if (
        approval?.status !== "approved" ||
        approval.version !== v.number ||
        (!solo && creator.approvalRequired && (approval.by !== "creator" || ctx.reviewerAvailable === false))
      )
        return previous;
      const expectResponse = patch.expectResponse ?? true;
      const sent = {
        ...copy(v.reply),
        from: v.from,
        sentAt: at,
        version: v.number,
        expectResponse,
        id: commandId ?? crypto.randomUUID(),
      };
      state.sent = [...(state.sent ?? []), sent];
      clear();
      state.restoreWait = false;
      if (expectResponse) set("Waiting", "brand");
      else set("Open");
      log("Reply sent · Demo", v.number);
    } else return previous;
  } else return previous;
  return state;
}
