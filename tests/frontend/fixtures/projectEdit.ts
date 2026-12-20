import { applyEdit, type Transition } from "./applyEdit.ts";
import type { Changes } from "../../../src/frontend/models/inquiry.ts";
import type { WorkspaceData } from "../../../src/frontend/models/workspace.ts";

export function projectEdit(
  current: WorkspaceData,
  id: string,
  patch: Transition,
  independent = false,
) {
  const { edits, messages, profiles, remote } = current;
  const previous = edits[id] ?? {};
  const message = messages.find((m) => m.id === id);
  if (!message) return;
  const creator = profiles.find((p) => p.id === (previous.creatorId ?? message.creatorId));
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
      (original.junk ?? target.kind === "Spam") ||
      previous.duplicates?.length ||
      (original.creatorId ?? target.creatorId) !== creator.id)
  )
    return;
  if (patch.creatorId && previous.duplicates?.length) return;
  const risk = previous.inbound?.find((m) => m.risk)?.risk ?? message.risk;
  const ctx = {
    actor: patch.inbound ? message.sender : remote.actor,
    solo: remote.solo,
    independent,
    canCorrectTerms: current.users.creator.canCorrectTerms,
    creator,
    reviewerAvailable: remote.reviewers.includes(creator?.id ?? ""),
    inquiryTypes: current.layout.types,
    assignedTo: profiles.find((p) => p.id === patch.creatorId)?.name,
    subject: message.subject,
    messageId: id,
    base: previous.commercial && {
      template: previous.commercial.template,
      history: [previous.commercial.history[0]],
    },
    analysis: message,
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
    blocked: (previous.junk ?? message.kind === "Spam") || (!!risk && !previous.riskReviewedBy),
  };
  const next = applyEdit(previous, patch, ctx);
  if (next === previous) return;
  const changes: Changes = { ...edits, [id]: next };
  if (target && (patch.duplicateOf || patch.action === "reopen" || patch.inbound)) {
    const event = patch.inbound ? "received" : patch.duplicateOf ? "linked" : "unlinked";
    changes[target.id] = applyEdit(
      original,
      { related: { id, event } },
      { ...ctx, messageId: target.id, subject: target.subject },
    );
  }
  const relatedRevision =
    target && (patch.duplicateOf || patch.action === "reopen") ? (original.revision ?? 0) : undefined;
  return { changes, relatedRevision };
}
