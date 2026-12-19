import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialTerms,
  revise,
  offer,
  proposal,
  missingTerms,
  agreement,
  suggestRevision,
} from "../../src/frontend/inbox/terms.ts";
import { standard, validateTemplate, valid } from "../../src/frontend/inbox/fields.ts";
import {
  getWorkspaceData,
  resetDemo,
  saveEdit,
  saveCreator,
  setReviewer,
  demoDuplicate,
} from "../../src/frontend/mocks/session.ts";
import { inbox } from "../../src/frontend/mocks/inbox.ts";
const source = { id: "m", message: "We offer $4,500 for 2 Reels", sentAt: new Date().toISOString() };
const amount = (amount, currency = "USD") => ({ amount, currency });
const start = () => initialTerms(source);
const verified = (value) => ({
  status: "verified",
  state: "known",
  value,
  source: { kind: "manual", reason: "Phone discussion with both parties" },
});
const change = (values, op = "decide") => ({
  op,
  carry: true,
  confirmed: true,
  reason: "Both parties confirmed in writing",
  decisions: Object.entries(values).map(([key, value]) => ({ key, entry: verified(value) })),
});
const update = (r, c) => revise(r, c, "Taylor", [source]);
const fee = (basis, values) => offer(update(start(), change({ basis, ...values })));
const deliverables = [
  { id: "reel", values: { item: "Two Reels", deadline: "2026-06-12", rights: "Paid ads" } },
  { id: "story", values: { item: "Story", deadline: "2026-06-13", rights: "Organic" } },
];
const core = {
  basis: "flat",
  deliverables,
  base_fee: amount("4500"),
  publication: "2026-06-12",
  rights: "paid_ads",
  exclusivity: "None",
  payment: "Net 30",
};
const ads = {
  duration: { count: "90", unit: "days" },
  territory: "US",
  platforms: ["instagram"],
  licensing: "included",
};
test("amounts reflect the parties and never rank incompatible terms", () => {
  validateTemplate(standard);
  assert.equal(fee("flat", { base_fee: amount("0") }).amount, 0);
  assert.equal(fee("flat", { base_fee: amount("1500", "CAD") }).amount, -1);
  assert.equal(fee("gift", { retail: amount("800") }).fee, "Gifted");
  assert.equal(fee("affiliate", { commission: "15" }).fee, "15% commission");
  assert.equal(fee("hybrid", { base_fee: amount("2000"), commission: "10" }).fee, "$2,000 + 10%");
  assert.equal(fee("retainer", { base_fee: amount("3000") }).fee, "$3,000/month");
  assert.equal(
    fee("licensing", { base_fee: amount("1500"), license_length: ads.duration }).fee,
    "$1,500 for 90 days",
  );
  assert.equal(
    fee("performance", { payout: amount("500"), metric: "views", threshold: "100000" }).fee,
    "$500 per 100000 views",
  );
  assert.equal(fee("event", { base_fee: amount("500"), travel: "yes" }).fee, "$500 + travel");
  assert.equal(fee("range", { base_fee: amount("2000"), upper_fee: amount("4000") }).fee, "$2,000–$4,000");
  assert.equal(
    fee("range", { base_fee: amount("2000"), upper_fee: amount("4000", "EUR") }).fee,
    "Multiple currencies",
  );
  assert.throws(() => fee("flat", { base_fee: amount("10", "") }));
});
test("terms require evidence, preserve distinct rows and deactivate hidden conditions", () => {
  let r = update(start(), change({ ...core, ...ads }));
  assert.equal(missingTerms(proposal(r)).length, 0);
  const cmd = change({ base_fee: amount("5000") });
  cmd.decisions[0].entry.source = { kind: "email", messageId: "m", quote: "$5,000" };
  assert.throws(() => update(r, cmd), /quote/);
  r = update(r, change({ deliverables: deliverables.toReversed(), rights: "organic_only" }));
  assert.equal(proposal(r).entries.deliverables.value[0].values.rights, "Organic");
  assert.equal(proposal(r).entries.duration.status, "suggested");
  r = update(r, change({ rights: "paid_ads" }));
  assert.throws(() => update(r, change({}, "agree")), /duration/);
  const add = change({ travel_note: "Hotel provided" });
  add.decisions[0].field = { key: "travel_note", label: "Travel note", type: "long_text" };
  r = update(r, add);
  const revision = proposal(r).revision;
  r = update(r, {
    op: "decide",
    decisions: [{ key: "travel_note", entry: { status: "retired", reason: "Obsolete" } }],
  });
  r = update(r, { op: "restore", key: "travel_note", revision });
  assert.equal(proposal(r).entries.travel_note.status, "suggested");
  r = update(r, { op: "alternative", option: "Option B" });
  assert.equal(offer(r).fee, "Multiple options");
  r = update(r, { op: "choose", option: "Original" });
  assert.equal(offer(r).amount, 4500);
  r = update(r, { op: "withdraw", option: "Original" });
  assert.equal(offer(r).amount, -1);
});
test("all inputs reject invalid data and conditions cannot form a cycle", () => {
  const field = (k) => standard.fields.find((f) => f.key === k);
  for (const [key, v] of [
    ["base_fee", amount("1.2", "JPY")],
    ["deliverables", [...deliverables, deliverables[0]]],
    ["publication", "2026-02-29"],
    ["rights", "missing"],
    ["duration", { unit: "months", count: "0" }],
    ["commission", "101"],
    ["platforms", ["instagram", "instagram"]],
    ["travel", ""],
    ["brief", "javascript:alert(1)"],
    ["threshold", "1.5"],
    ["payment", " "],
    ["territory", "a\nb"],
  ])
    assert.equal(valid(field(key), v), false, key);
  const broken = structuredClone(standard);
  broken.fields[0].when = { all: [{ key: "basis", any: ["flat"] }] };
  assert.throws(() => validateTemplate(broken), /cycle/);
});
test("Northline handoff, revision and agreement stay separate in the shared session", () => {
  resetDemo();
  const id = "Northline";
  const row = (solo = false) => inbox(getWorkspaceData(), solo).find((m) => m.id === id);
  const run = (patch, solo = false) => saveEdit(id, patch, solo);
  const ava = getWorkspaceData().profiles.find((p) => p.id === row().creatorId);
  assert.equal(row().fee, "Review offer");
  assert.equal(row().verifiedOffer, "");
  run({ terms: change(core) });
  saveCreator({ ...ava, minimum: 5000, approvalRequired: true });
  assert.ok(row().low);
  run({ stage: "Negotiating" });
  run({ terms: change({ base_fee: amount("6000") }, "counter") });
  assert.equal(row().fee, "$4,500");
  assert.equal(row().verifiedOffer, "$4,500");
  assert.equal(run({ stage: "Confirmed" }).stage, "Negotiating");
  const draft = { text: "Can you do $6,000? How long is paid usage?", to: row().address };
  run({ draft });
  run({ action: "request" });
  assert.equal(row(true).actionId, "review_reply");
  run({ action: "approve" }, true);
  run({ draft: { ...draft, cc: "team@example.com" } });
  assert.equal(row().edit.approval, undefined);
  run({ action: "request" });
  run({ action: "approve" }, true);
  const command = {
    action: "send",
    version: 2,
    expectedRevision: row().edit.revision,
    commandId: "send-once",
  };
  run(command);
  run(command);
  assert.equal(row().edit.sent.length, 1);
  assert.equal(row().edit.stage, "Negotiating");
  run({ inbound: { id: "inbound", message: "We can do $5,500", sentAt: new Date().toISOString() } });
  assert.equal(row().fee, "Previous $4,500 · Review offer");
  assert.equal(row().verifiedOffer, "");
  run({ terms: change({ base_fee: amount("5500") }) });
  assert.equal(row().fee, "$5,500");
  run({ action: "acknowledge" });
  run({ terms: change(ads) });
  run({ terms: change({ base_fee: amount("5750") }, "agree") });
  assert.equal(row().fee, "$5,750 agreed");
  assert.equal(row().verifiedOffer, "$5,750 agreed");
  assert.equal(row().edit.stage, "Negotiating");
  assert.equal(run({ stage: "Confirmed" }).stage, "Confirmed");
  run({ stage: "Paid", confirmed: true });
  assert.equal(row().actionId, "review_delivery");
  for (const close of ["Completed", "No response", "No further action", "Declined", "Cancelled"]) {
    assert.notEqual(run({ close }).lifecycle, "Closed");
  }
  run({ stage: "Delivered", confirmed: true });
  assert.ok(row().edit.paid && row().edit.delivered);
  assert.equal(run({ close: "Completed" }).lifecycle, "Closed");
  assert.ok(agreement(row().commercial));
  resetDemo();
  assert.equal(row().fee, "Review offer");
});

import { previewTemplate } from "../../src/frontend/inbox/template.ts";
test("retiring a used option preserves all 75 originals, requires mappings and allows rollback", () => {
  const field = {
    key: "travel_class",
    label: "Travel class",
    type: "single_select",
    options: [
      { id: "flight", label: "Flight" },
      { id: "rail", label: "Train" },
    ],
  };
  const v2 = { version: 2, fields: [...standard.fields, field] };
  const v3 = structuredClone(v2);
  v3.version = 3;
  v3.fields.at(-1).options[0].retired = true;
  const commercial = update(initialTerms(source, undefined, v2), change({ travel_class: "flight" }));
  const records = Object.fromEntries(
    Array.from({ length: 75 }, (_, i) => ["m" + i, { commercial, revision: 1 }]),
  );
  const conflicts = previewTemplate(v2, v3, records);
  assert.equal(conflicts.conflicts.length, 75);
  const mapped = previewTemplate(v2, v3, records, { travel_class: { key: "travel_class", value: "rail" } });
  assert.equal(mapped.conflicts.length, 0);
  for (const [id, state] of Object.entries(mapped.migrated)) {
    assert.equal(state.commercial.history.at(-2).fields.at(-1).options[0].label, "Flight");
    assert.equal(proposal(records[id].commercial).entries.travel_class.value, "flight");
    assert.equal(proposal(state.commercial).entries.travel_class.status, "suggested");
  }
  assert.equal(previewTemplate(v3, { ...v2, version: 4 }, mapped.migrated, {}, true).conflicts.length, 0);
});

test("link duplicates without joining unrelated work and undo after new mail", () => {
  resetDemo();
  const id = "Northline",
    copy = demoDuplicate(id);
  const row = (key) => inbox(getWorkspaceData(), false).find((m) => m.id === key);
  const link = (key, target) => saveEdit(key, { close: "Duplicate", duplicateOf: target }, false);
  assert.equal(link(copy, copy).duplicateOf, undefined);
  assert.equal(link(copy, "Forma").duplicateOf, undefined);
  assert.equal(link(copy, id).duplicateOf, id);
  assert.deepEqual(row(id).edit.duplicates, [copy]);
  assert.equal(link(id, copy).duplicateOf, undefined);
  assert.equal(link(demoDuplicate(id), copy).duplicateOf, undefined);
  assert.equal(row(copy).status, "Closed");
  saveEdit(id, { close: "No further action" }, false);
  saveEdit(copy, { inbound: { id: "i", message: "An update", sentAt: new Date().toISOString() } }, false);
  assert.equal(row(id).edit.lifecycle, "Open");
  assert.equal(row(id).status, "Action needed");
  assert.equal(row(copy).status, "Closed");
  assert.equal(row(id).edit.inbound, undefined);
  assert.equal(row(copy).edit.inbound.length, 1);
  saveEdit(copy, { action: "reopen" }, false);
  assert.deepEqual(row(id).edit.duplicates, []);
  assert.equal(row(copy).edit.duplicateOf, undefined);
  assert.ok(inbox(getWorkspaceData(), false).some((m) => m.number === 1024 && !m.edit.duplicateOf));
});

test("Waypoint routing keeps the original email and protects former creator work", () => {
  resetDemo();
  const id = "Waypoint";
  const run = (patch) => saveEdit(id, patch, false);
  const draft = { text: "Private", to: "contact@example.org" };
  assert.equal(run({ draft }).draft, undefined);
  run({ creatorId: "ava-chen" });
  run({ draft });
  run({ note: "Private" });
  assert.equal(run({ creatorId: "leo-park" }).creatorId, "ava-chen");
  const moved = run({ creatorId: "leo-park", confirmed: true });
  assert.equal(moved.draft, undefined);
  assert.equal(moved.creatorId, "leo-park");
  assert.equal(run({ restore: 1 }).draft, undefined);
  assert.equal(
    inbox(getWorkspaceData(), true).find((m) => m.id === id),
    undefined,
  );
  assert.equal(getWorkspaceData().messages.find((m) => m.id === id).creatorId, null);
  run({ draft });
  const v = run({ action: "approve" }).approval.version;
  assert.match(run({ action: "send", version: v }).sent[0].from, /Leo Park/);
  assert.equal(run({ creatorId: "ava-chen", confirmed: true }).creatorId, "leo-park");
});
test("reviewer loss, withdrawal, feedback, and a policy change cannot silently authorize a draft", () => {
  resetDemo();
  const run = (patch, solo = false) => saveEdit("Northline", patch, solo);
  const draft = { text: "Hi", to: "mia@northline.example" };
  const ava = getWorkspaceData().profiles.find((p) => p.id === "ava-chen");
  saveCreator({ ...ava, approvalRequired: true });
  run({ draft });
  run({ action: "request" });
  assert.equal(run({ action: "changes" }, true).approval.status, "requested");
  assert.equal(run({ action: "changes", reason: "More detail" }, true).feedback, "More detail");
  run({ draft: { ...draft, text: "Hi again" } });
  run({ action: "request" });
  assert.equal(run({ action: "withdraw" }).approval, undefined);
  run({ action: "request" });
  run({ action: "approve" }, true);
  setReviewer(false);
  assert.equal(run({ action: "send" }).sent, undefined);
  setReviewer(true);
  run({ action: "request" });
  saveCreator({ ...ava, approvalRequired: false });
  assert.equal(run({ action: "send" }).approval, undefined);
  run({ action: "approve" });
  saveCreator({ ...ava, tone: "Friendly" });
  assert.equal(run({ note: "Check" }).approval.status, "approved");
  run({ junk: true });
  assert.equal(run({ junk: false }).approval, undefined);
  run({ action: "approve" });
  assert.equal(run({ action: "send", expectResponse: false }).lifecycle, "Open");
  assert.equal(inbox(getWorkspaceData(), false).find((m) => m.id === "Northline").actionId, "review_outcome");
});

test("revised offers preserve the exact currency quote and require a new decision", () => {
  const r = update(start(), change(core));
  for (const [quote, currency] of [
    ["USD 5,500", "USD"],
    ["5,500.00 CAD", "CAD"],
    ["GBP 5500", "GBP"],
    ["$5,500", ""],
  ]) {
    const revised = suggestRevision(r, { ...source, id: "followup", message: "We've revised it to " + quote + "." });
    const entry = proposal(revised).entries.base_fee;
    assert.equal(entry.status, "suggested");
    assert.equal(entry.value.currency, currency);
    assert.equal(Number(entry.value.amount), 5500);
    assert.equal(entry.source.quote, quote);
    assert.equal(offer(revised).fee, "Previous $4,500 · Review offer");
    assert.equal(offer(revised).amount, -1);
  }
  assert.equal(suggestRevision(r, { ...source, message: "We need 5,500 views in 30 days." }), r);
  const options = suggestRevision(r, { ...source, message: "USD 4,800 or CAD 6,200" });
  assert.equal(proposal(options).entries.base_fee.state, "unknown");
  const range = suggestRevision(r, { ...source, message: "Our range is $4,500–6,000." });
  assert.equal(proposal(range).entries.base_fee.state, "unknown");
  assert.equal(proposal(range).entries.base_fee.source.quote, "$4,500–6,000");
});
