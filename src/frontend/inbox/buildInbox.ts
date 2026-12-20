import { workflow } from "./inquiryWorkflow.ts";
import { formatOffer } from "./termValues.ts";
import { mailboxes } from "./recipients.ts";
import type { WorkspaceData } from "../models/workspace.ts";
import type { Inquiry } from "../models/inquiry.ts";

export function inbox(
  { messages, profiles, edits, users, remote, layout }: WorkspaceData,
  solo = remote.solo,
  independent = false,
): Inquiry[] {
  return messages.flatMap((message) => {
    const raw = edits[message.id] ?? {};
    const actor = remote.actor;
    const edit = { ...raw, ...raw.viewerFlags?.[actor ?? ""] };
    const original = profiles.find((p) => p.id === message.creatorId);
    const profile = edit.creatorId ? profiles.find((p) => p.id === edit.creatorId) : original;
    if (solo && (profile?.id !== users.creator.profileId)) return [];
    const delivery = profile ? message.delivery : undefined;
    const creator = profile?.name ?? "";
    const minimum = profile?.minimum;
    const commercial = edit.commercial!;
    const kind = message.kind === "Spam" && edit.junk === false ? "" : message.kind ?? "";
    const inquiryType = edit.attributes?.type ?? kind;
    const summary = edit.summary;
    const minimumCurrency = profile?.minimumCurrency ?? layout.defaults.currency;
    const { flatFee } = summary;
    const comparable = minimum !== undefined && minimum > 0 && flatFee?.currency === minimumCurrency;
    const rightsConflict = !!profile?.organicOnly && summary.paidUsage;
    const low = comparable && Number(flatFee.amount) < minimum;
    const risk =
      edit.inbound
        ?.slice()
        .reverse()
        .find((m) => !!m.risk)?.risk ?? message.risk;
    const flagged = !!risk && !edit.riskReviewedBy;
    const lastSent = edit.sent?.at(-1);
    const brand = edit.attributes?.brand ?? message.brand;
    const contact = edit.attributes?.contact ?? message.sender;
    const canHandle = !solo || independent;
    const received = new Date(message.received);
    return {
      ...message,
      id: message.id,
      canHandle,
      canCorrectTerms: canHandle || users.creator.canCorrectTerms,
      handler: independent ? creator : users.manager.name,
      delivery,
      canReview: solo && !independent && edit.approval?.status === "requested",
      canRequest: remote.reviewers.includes(profile?.id ?? ""),
      canCompose:
        !["pending", "uncertain"].includes(delivery?.status ?? "") &&
        !!profile &&
        !flagged &&
        !(edit.junk ?? kind === "Spam") &&
        edit.lifecycle !== "Closed" &&
        !edit.change &&
        !edit.reviewerLost &&
        (!edit.draft || edit.draftOwner === (solo ? "creator" : "manager")),
      creatorId: profile?.id ?? null,
      creator,
      approvalRequired: !solo && !!profile?.approvalRequired,
      creatorAddress: profile?.address ?? "",
      originalMailbox: message.mailbox ?? mailboxes(message.recipient)[0]?.address ?? "",
      recipient:
        message.recipient ?? (original?.address ? original.name + " <" + original.address + ">" : original?.name || "Unknown recipient"),
      edit:
        solo && edit.activity
          ? {
              ...edit,
              versions: edit.versions?.filter((v) => v.creatorId === profile?.id),
              activity: edit.activity.filter(
                (event) =>
                  (!event.scope || event.scope === profile?.id) &&
                  (!event.note || event.note.creatorId === profile?.id),
              ),
            }
          : edit,
      minimum,
      minimumCurrency,
      rightsConflict,
      creatorTone: profile?.tone ?? "",
      commercial,
      verifiedOffer: formatOffer(summary),
      amount: flatFee?.currency === layout.defaults.currency ? Number(flatFee.amount) : -1,
      brand,
      contact,
      comparable,
      deliveryDate: summary.delivery,
      date: summary.publication,
      low,
      kind: inquiryType,
      risk,
      flagged,
      needsReview: message.status === "Needs review" && (edit.lifecycle ?? "New") === "New" && !edit.creatorId,
      ...workflow({ edit, creator, brand, kind, flagged }, solo, independent),
      ...(delivery?.status
        ? {
            nextAction: delivery.status === "failed" ? "Delivery failed" : "Check delivery",
            reason: delivery.status === "failed" ? "Your draft is saved." : "Checking delivery with Gmail…",
          }
        : !delivery?.enabled && edit.approval?.status === "approved" && !solo
          ? { nextAction: "Approved · Not sent", reason: "The reviewed reply is saved. Delivery is off." }
          : {}),
      received,
      lastActivity: new Date(
        Math.max(
          received.getTime(),
          ...(message.history ?? []).map((entry) => Date.parse(entry.sentAt)),
          Date.parse(lastSent?.sentAt ?? "1970-01-01"),
          Date.parse(edit.inbound?.at(-1)?.sentAt ?? "1970-01-01"),
        ),
      ),
      unread: edit.read === undefined ? !!edit.inbound?.length || message.unread : !edit.read,
    };
  });
}
