// FastAPI uses the same pure rules as the browser. stdin carries data only.
import { readFileSync } from "node:fs";
import { applyEdit } from "../src/frontend/inbox/history.ts";
import { initialTerms } from "../src/frontend/inbox/terms.ts";
import { previewTemplate } from "../src/frontend/inbox/template.ts";
import { currencies, validateTemplate } from "../src/frontend/inbox/fields.ts";

function run(data) {
  const { operation, template, actor, reason, records, mapping } = data;
  if (operation === "currency") {
    if (!currencies.includes(data.currency)) throw Error("Choose a supported default currency.");
    return data.currency;
  }
  if (operation === "access") {
    return applyEdit(
      data.state,
      {},
      {
        actor: "Workspace permissions",
        solo: false,
        creator: data.creator,
        blocked: false,
        policyChanged: true,
        reviewerAvailable: data.reviewerAvailable,
      },
    );
  }
  if (operation === "preview") {
    const preview = previewTemplate(data.previous, template, records, mapping, data.rollback, actor, reason);
    if (!data.migrate) delete preview.migrated;
    return preview;
  }
  if (operation === "pin") {
    validateTemplate(template, template);
    return Object.fromEntries(
      data.messages.map((m) => [
        m.id,
        initialTerms({ ...m, sentAt: m.received }, m.failed ? undefined : m, template),
      ]),
    );
  }
  const { state, patch, creator, message: m, solo, reviewerAvailable, assignedTo, base } = data;
  const ctx = {
    actor,
    solo,
    canCorrectTerms: data.canCorrectTerms,
    creator,
    reviewerAvailable,
    assignedTo,
    inquiryTypes: data.inquiryTypes,
    base,
    analysis: m,
    subject: m.subject,
    messageId: m.id,
    blocked:
      (state.junk ?? m.kind === "Spam") ||
      (!!(m.risk || state.inbound?.some((i) => i.risk)) && !state.riskReviewedBy),
    sources: [
      {
        id: m.id,
        message: [m.greeting, m.message, m.signature].filter(Boolean).join("\n\n"),
        sentAt: m.received,
      },
      ...(m.history ?? []),
      ...(state.inbound ?? []),
      ...(state.sent ?? []).map((s) => ({ ...s, message: s.text, outgoing: true })),
    ],
  };
  const updated = applyEdit(state, patch, ctx);
  if (state === updated)
    throw Error("Action unavailable. Check the current version, permissions and inquiry state.");
  if (operation === "delivered") {
    updated.activity.at(-1).action = "Reply sent";
    updated.sent.at(-1).provider = true;
  }
  return updated;
}
try {
  console.log(JSON.stringify(run(JSON.parse(readFileSync(0, "utf8")))));
} catch (e) {
  console.log(JSON.stringify({ error: e.message }));
  process.exitCode = 1;
}
