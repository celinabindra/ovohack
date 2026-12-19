import type { WorkspaceData } from "./session";
import type { Mail } from "../inbox/model";
import { recommend } from "./ai";

export function inbox({ messages, profiles, edits }: WorkspaceData): Mail[] {
  return messages.map((item) => {
    const edit = edits[item.id] ?? {};
    const profile = profiles.find((p) => p.name === item.creator)!;
    const minimum = profile.minimum;
    const rightsConflict = profile.organicOnly && item.rights === "Paid ads";
    const amount = Number(item.fee.replace(/[$,]/g, ""));
    const low = amount > 0 && amount < minimum;
    const failed = !!item.failed && !edit.retried;
    const status =
      edit.status === "Junk"
        ? "Junk"
        : item.risk || failed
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
    const time =
      item.minutes < 60
        ? item.minutes + "m"
        : item.minutes < 1440
          ? Math.floor(item.minutes / 60) + "h"
          : "Yesterday";
    return {
      ...item,
      edit,
      minimum,
      rightsConflict,
      creatorTone: profile.tone,
      amount,
      low,
      failed,
      status,
      missing,
      time,
      received,
      unread: edit.read === undefined ? item.unread : !edit.read,
      suggestedStrategy: low ? "Negotiate" : "Clarify",
      approvedReply:
        "Hi " + item.sender.split(" ")[0] + ",\n\n" + item.reply + "\n\nBest,\n" + item.creator,
      recommendation: recommend(item, low, missing, rightsConflict),
    };
  });
}
