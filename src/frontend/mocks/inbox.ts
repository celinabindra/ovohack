import type { WorkspaceData } from "./session";
import { workflow, type Inquiry } from "../inbox/model.ts";
import {
  agreement,
  initialTerms,
  mentions,
  offer,
  proposal,
  valuesOf,
  missingTerms,
} from "../inbox/terms.ts";
import { describe } from "../inbox/fields.ts";
import { mailboxes } from "../inbox/recipients.ts";
import { recommend } from "./ai.ts";

const emptyTerms = { fee: "", work: "", date: "", rights: "", reply: "" };

export function inbox(
  { messages, profiles, edits, users, independent, reviewerAvailable, assistant, remote }: WorkspaceData,
  solo = false,
): Inquiry[] {
  return messages.flatMap(({ analysis, ...message }) => {
    const raw = edits[message.id] ?? {};
    const actor =
      remote?.actor ??
      (solo ? profiles.find((p) => p.id === users.creator.profileId)?.name : users.manager.name);
    const edit = { ...raw, ...raw.viewerFlags?.[actor ?? ""] };
    const original = profiles.find((p) => p.id === message.creatorId);
    const profile = edit.creatorId ? profiles.find((p) => p.id === edit.creatorId) : original;
    if (solo && (!reviewerAvailable || profile?.id !== users.creator.profileId)) return [];
    const failed = analysis?.failed && edit.retry !== "complete";
    const result = failed ? undefined : analysis;
    const item = { ...message, ...emptyTerms, ...result };
    const delivery = remote ? (message as { delivery?: Inquiry["delivery"] }).delivery : undefined;
    const creator = profile?.name ?? "";
    const minimum = profile?.minimum;
    const commercial = edit.commercial ?? initialTerms({ ...message, sentAt: message.received }, result);
    const current = agreement(commercial) ?? proposal(commercial);
    const values = valuesOf(current);
    const value = (k: string) =>
      describe(
        current.fields.find((f) => f.key === k)!,
        values[k],
      );
    const summary = offer(commercial);
    const showCurrent = !current.withdrawn && (!commercial.multiple || current.position === "agreement");
    const comparable = showCurrent && summary.comparable && !!values.deliverables;
    const rightsConflict = !!profile?.organicOnly && values.rights === "paid_ads";
    const low = minimum !== undefined && comparable && summary.amount < minimum;
    const risk =
      edit.inbound
        ?.slice()
        .reverse()
        .find((m) => !!m.risk)?.risk ?? analysis?.risk;
    const flagged = !!risk && !edit.riskReviewedBy;
    const lastSent = edit.sent?.at(-1);
    const analysisState = failed ? "failed" : result ? "ready" : "missing";
    const kind = result?.kind === "Spam" && edit.junk === false ? "" : result?.kind ?? "";
    const brand = edit.attributes?.brand ?? message.brand;
    const contact = edit.attributes?.contact ?? message.sender;
    const canHandle = !solo || independent;
    const missing = missingTerms(current).map((f) => f.label.toLowerCase());
    const received = new Date(item.received);
    return {
      ...item,
      id: message.id,
      canHandle,
      canCorrectTerms: canHandle || users.creator.canCorrectTerms,
      handler: independent ? creator : users.manager.name,
      assistant,
      integrated: !!remote,
      delivery,
      canReview: solo && !independent && edit.approval?.status === "requested",
      canRequest: remote
        ? remote.reviewers.includes(profile?.id ?? "")
        : !independent && reviewerAvailable && profile?.id === users.creator.profileId,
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
      originalMailbox: original?.address ?? mailboxes(item.recipient)[0]?.address ?? "",
      recipient:
        item.recipient ?? (original ? original.name + " <" + original.address + ">" : "Unknown recipient"),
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
      rightsConflict,
      creatorTone: profile?.tone ?? "",
      commercial,
      ...summary,
      ...mentions(commercial, { ...message, sentAt: message.received }, edit.inbound),
      brand,
      contact,
      comparable,
      work: showCurrent ? value("deliverables") : "",
      date: showCurrent ? value("publication") : "",
      rights: value("rights"),
      exclusive: value("exclusivity"),
      payment: value("payment"),
      low,
      kind: edit.attributes?.type ?? kind,
      risk,
      analysisState,
      flagged,
      ...workflow({ edit, creator, brand, kind, flagged, analysisState }, solo, independent),
      ...(delivery?.status
        ? {
            nextAction: delivery.status === "failed" ? "Delivery failed" : "Check delivery",
            reason: "Check Gmail delivery before continuing.",
          }
        : remote && !delivery?.enabled && edit.approval?.status === "approved" && !solo
          ? { nextAction: "Approved · Not sent", reason: "The reviewed reply is saved. Delivery is off." }
          : {}),
      missing,
      received,
      lastActivity: new Date(
        Math.max(
          received.getTime(),
          Date.parse(lastSent?.sentAt ?? "1970-01-01"),
          Date.parse(edit.inbound?.at(-1)?.sentAt ?? "1970-01-01"),
        ),
      ),
      unread: edit.read === undefined ? !!edit.inbound?.length || item.unread : !edit.read,
      recommendation:
        assistant && profile && !flagged && result
          ? recommend({ kind, rights: value("rights") }, low, missing, rightsConflict, edit.stage)
          : "",
    };
  });
}
