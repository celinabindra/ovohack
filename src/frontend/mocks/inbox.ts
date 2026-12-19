import type { WorkspaceData } from "./session";
import type { Mail } from "../inbox/model";
import { recommend } from "./ai";

export function inbox({ messages, profiles, edits, users }: WorkspaceData, solo = false): Mail[] {
  return messages.flatMap((item) => {
    const edit = edits[item.id] ?? {};
    const profile = profiles.find((p) => p.id === (edit.creatorId ?? item.creatorId));
    if (solo && profile?.id !== users.creator.profileId) return [];
    const creator = profile?.name ?? "";
    const minimum = profile?.minimum;
    const rightsConflict = !!profile?.organicOnly && item.rights === "Paid ads";
    const amount = Number(item.fee.replace(/[$,]/g, ""));
    const low = minimum !== undefined && amount > 0 && amount < minimum;
    const failed = !!item.failed && edit.retry !== "complete";
    const flagged = !!item.risk && !edit.riskReviewedBy;
    const status =
      edit.status === "Junk"
        ? "Junk"
        : flagged || failed || !profile
          ? "Needs review"
          : (edit.status ?? item.status);
    const missing = [
      !item.fee && "budget",
      !item.work && "deliverables",
      !item.date && "publication date",
      !item.rights && "usage rights",
      item.rights === "Paid ads" && "advertising duration",
      !item.payment && "payment schedule",
      !item.exclusive && "exclusivity",
    ].filter(Boolean) as string[];
    const received = new Date(item.received);
    const lastSent = edit.sent?.at(-1);
    const time = lastSent
      ? new Date(lastSent.sentAt).toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
        })
      : item.minutes < 60
        ? item.minutes + "m"
        : item.minutes < 1440
          ? Math.floor(item.minutes / 60) + "h"
          : "Yesterday";
    return {
      ...item,
      creatorId: profile?.id ?? null,
      creator,
      approvalRequired: !solo && !!profile?.approvalRequired,
      creatorAddress: profile?.address ?? "",
      recipient:
        item.recipient ?? (profile ? creator + " <" + profile.address + ">" : "Unknown recipient"),
      edit,
      minimum,
      rightsConflict,
      creatorTone: profile?.tone ?? "",
      amount,
      low,
      failed,
      flagged,
      status,
      missing,
      time,
      received,
      minutes: lastSent ? (Date.now() - Date.parse(lastSent.sentAt)) / 60000 : item.minutes,
      unread: edit.read === undefined ? item.unread : !edit.read,
      recommendation:
        profile && !flagged && !failed
          ? recommend(item, low, missing, rightsConflict, edit.stage)
          : "",
    };
  });
}
