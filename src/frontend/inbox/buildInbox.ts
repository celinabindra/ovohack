import { workflow } from "./inquiryWorkflow.ts";
import { currentTerms, mentions, offer, valuesOf, missingTerms } from "./termValues.ts";
import { describe } from "./termFieldRules.ts";
import { standardDefaults } from "../models/api.generated.ts";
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
    const current = currentTerms(commercial);
    const kind = message.kind === "Spam" && edit.junk === false ? "" : message.kind ?? "";
    const inquiryType = edit.attributes?.type ?? kind;
    const values = valuesOf(current, true, inquiryType);
    const value = (k: string) =>
      describe(
        current.fields.find((f) => f.key === k)!,
        values[k],
      );
    const summary = offer(commercial, inquiryType, layout?.defaults?.currency);
    const minimumCurrency = profile?.minimumCurrency ?? layout.defaults?.currency ?? standardDefaults.currency;
    const { flatFee } = summary;
    const comparable = minimum !== undefined && minimum > 0 && flatFee?.currency === minimumCurrency;
    const rightsConflict = !!profile?.organicOnly && values.rights === "paid_ads";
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
    const missing = missingTerms(current, inquiryType);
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
      creatorAddress: message.mailbox ?? "",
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
      ...summary,
      ...mentions(commercial, { ...message, sentAt: message.received }, edit.inbound, inquiryType),
      brand,
      contact,
      comparable,
      work: value("deliverables"),
      date: value("publication"),
      rights: value("rights"),
      exclusive: value("exclusivity"),
      payment: value("payment"),
      low,
      kind: inquiryType,
      risk,
      flagged,
      ...workflow({ edit, creator, brand, kind, flagged }, solo, independent),
      ...(delivery?.status
        ? {
            nextAction: delivery.status === "failed" ? "Delivery failed" : "Check delivery",
            reason: "Check Gmail delivery before continuing.",
          }
        : !delivery?.enabled && edit.approval?.status === "approved" && !solo
          ? { nextAction: "Approved · Not sent", reason: "The reviewed reply is saved. Delivery is off." }
          : {}),
      missing: missing.map((f) => f.label.toLowerCase()),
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
