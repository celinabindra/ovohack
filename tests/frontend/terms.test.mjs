import layout from "../../src/backend/defaults/inquiry.json" with { type: "json" };
import standard from "../../src/backend/defaults/terms.json" with { type: "json" };
import {
  activeFields,
  initialTerms as initialize,
  revise,
  offer,
  mentions,
  currentTerms,
  missingTerms,
} from "./fixtures/termValues.ts";
import {
  validateTemplate,
  valid,
  initialValue as initial,
  emptyValue as empty,
  fieldCurrencies,
  validateFields,
  newRow,
  prepareTerm,
} from "../../src/frontend/inbox/termFieldRules.ts";
import { previewTemplate } from "./fixtures/previewTemplate.ts";
const initialValue = (field, defaults = layout.defaults) => initial(field, defaults);
const emptyValue = (field, defaults = layout.defaults) => empty(field, defaults);
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getWorkspaceData,
  inbox,
  resetDemo,
  saveEdit,
  saveCreator,
  setReviewer,
  demoDuplicate,
} from "./fixtures/session.ts";

const initialTerms = (source, analysis, template = standard) => initialize(source, analysis, template);
const source = { id: "m", message: "We offer $4,500 for 2 Reels", sentAt: new Date().toISOString() };
const amount = (amount, currency = "USD") => ({ amount, currency });
const start = () => initialTerms(source);
const verified = (value) => ({
  status: "verified",
  state: "known",
  value,
  source: { kind: "manual", reason: "Phone discussion with both parties" },
});
const change = (values) => ({
  op: "decide",
  decisions: Object.entries(values).map(([key, value]) => ({ key, entry: verified(value) })),
});
const update = (r, c) => revise(r, c, "Taylor", [source]);
const fee = (basis, values) => offer(update(start(), change({ basis, ...values })));

test("money defaults and restrictions apply to custom terms at every depth", () => {
  const travel = {
    key: "travel_budget", label: "Travel budget", type: "money",
    allowedCurrencies: ["CAD", "EUR"], defaultValue: amount("", "CAD"), min: 10, max: 100,
  };
  const fixed = { ...travel, allowCurrencyChanges: false };
  const group = { key: "trip", label: "Trip", type: "group", children: [fixed] };
  validateFields([travel, group]);
  assert.deepEqual(emptyValue(travel), amount("", "CAD"));
  assert.deepEqual(emptyValue({ ...travel, defaultValue: amount("20", "CAD") }), amount("", "CAD"));
  assert.deepEqual(initialValue({ ...travel, defaultValue: undefined }), amount("", "CAD"));
  assert.ok(valid(travel, amount("10", "EUR")));
  assert.ok(!valid(travel, amount("10", "USD")));
  assert.ok(!valid(travel, amount("9", "CAD")));
  assert.ok(!valid(travel, amount("101", "CAD")));
  assert.deepEqual(fieldCurrencies(fixed), ["CAD"]);
  const [row] = initialValue(group);
  assert.deepEqual(row.values, {});
  row.values.travel_budget = amount("50", "EUR");
  assert.ok(!valid(group, [row]));
  row.values.travel_budget = amount("50", "CAD");
  assert.ok(valid(group, [row]));
  assert.throws(() => validateFields([{ ...fixed, defaultValue: undefined }]));
  assert.throws(() => validateFields([{ ...travel, allowedCurrencies: ["EUR"] }]));
  assert.throws(() => validateFields([{ ...travel, allowedCurrencies: ["CAD", "CAD"] }]));
  assert.throws(() => validateFields([{ ...group, children: [{ ...fixed, isOffer: true }] }]));
});

test("configured controls enforce the same limits as the term validator", () => {
  const duration = {
    key: "run", label: "Run", type: "duration", allowedUnits: ["weeks", "months"],
    defaultValue: { count: "", unit: "months" },
  };
  const date = { key: "launch", label: "Launch", type: "date", minDate: "2026-02-01", maxDate: "2026-02-28" };
  const number = { key: "views", label: "Views", type: "number", unit: "k", min: 1, max: 20, precision: 1 };
  const percent = { key: "share", label: "Share", type: "percentage", min: 5, max: 40, precision: 0 };
  const select = {
    key: "channel", label: "Channel", type: "single_select",
    options: [{ id: "tv", label: "TV" }], defaultValue: "tv",
  };
  validateFields([duration, date, number, percent, select]);
  assert.deepEqual(emptyValue(duration), duration.defaultValue);
  assert.ok(!valid(duration, { count: "1", unit: "days" }));
  assert.ok(valid(duration, { count: "1", unit: "weeks" }));
  assert.ok(valid(date, date.maxDate));
  assert.ok(!valid(date, "2026-03-01"));
  assert.ok(!valid(date, "2026-01-31"));
  assert.ok(valid(number, "10.5"));
  assert.ok(!valid(number, "10.55"));
  assert.ok(!valid(percent, "4"));
  assert.ok(!valid(percent, "10.5"));
  assert.equal(initialValue(select), "tv");
  assert.throws(() => validateFields([{ ...select, defaultValue: "other" }]));
  assert.throws(() => validateFields([{ ...date, minDate: "2026-02-29" }]));
  assert.throws(() => validateFields([{ ...duration, allowedUnits: [] }]));
});

test("the inbox offer follows the configured field and only ranks comparable fees", () => {
  const custom = { key: "price", label: "Price", type: "money", isOffer: true };
  const seed = { ...custom, key: "base_fee", isOffer: false };
  const template = { version: 2, fields: [seed, custom] };
  validateFields(template.fields);
  const terms = update(initialTerms(source, undefined, template), change({
    base_fee: amount("1000"), price: amount("75", "CAD"),
  }));
  assert.deepEqual(offer(terms).flatFee, amount("75", "CAD"));
  assert.equal(offer(terms).amount, -1);
  assert.equal(offer(terms, undefined, "CAD").amount, 75);
  const unmapped = initialTerms(source, undefined, { ...template, fields: [seed] });
  assert.equal(offer(update(unmapped, change({ base_fee: amount("1000") }))).fee, "");
  assert.equal(mentions(unmapped, source).mentionedOffer, "");
  assert.throws(() => validateFields([{ ...seed, isOffer: true }, custom]));
});

test("the Playbook compares the verified offer only in the creator's rate currency", () => {
  resetDemo();
  const data = structuredClone(getWorkspaceData());
  const row = () => inbox(data).find((m) => m.id === "Northline");
  const ava = data.profiles.find((p) => p.id === row().creatorId);
  data.edits.Northline = { ...data.edits.Northline, commercial: update(
    row().commercial, change({ ...core, base_fee: amount("5", "CAD") }),
  ) };
  assert.ok(!row().low);
  ava.minimumCurrency = "CAD";
  assert.ok(row().low);
});
test("deliverable titles are editable fields and blank additions do not change saved rows", () => {
  const f = standard.fields.find((field) => field.key === "deliverables");
  assert.equal(f.titleField, "item");
  assert.throws(() => validateTemplate({ version: 1, fields: [{ ...f, titleField: "deadline" }] }));
  const saved = [{ id: "first", values: { item: "Reel" } }];
  const row = newRow(f);
  assert.deepEqual(prepareTerm(f, [row]), { value: undefined, errors: {} });
  assert.deepEqual(prepareTerm(f, [...saved, row], saved), { value: saved, errors: {} });
  assert.deepEqual(prepareTerm(f, [row], saved), { value: undefined, errors: {} });
  row.values.rights = "Organic";
  assert.deepEqual(Object.keys(prepareTerm(f, [...saved, row], saved).errors), [
    "deliverables/" + row.id + "/item",
  ]);
  row.values.item = "Story";
  row.values.deadline = "2026-02-29";
  assert.deepEqual(Object.keys(prepareTerm(f, [...saved, row], saved).errors), [
    "deliverables/" + row.id + "/deadline",
  ]);
  row.values.deadline = "";
  row.values.rights = "";
  const result = prepareTerm(f, [...saved, row], saved);
  assert.deepEqual(result.errors, {});
  assert.deepEqual(result.value[1].values, { item: "Story" });
  assert.ok(valid(f, result.value));
  assert.deepEqual(Object.keys(prepareTerm(f, [{ id: "first", values: {} }], saved).errors), [
    "deliverables/first/item",
  ]);
});

test("cleared optional fields stay empty and invalid entries have specific guidance", () => {
  for (const [type, value] of [
    ["money", amount("")],
    ["duration", { count: "", unit: "days" }],
    ["multi_select", []],
    ["url", " "],
  ]) {
    assert.deepEqual(prepareTerm({ key: "optional", type }, value), { value: undefined, errors: {} });
  }
  assert.match(prepareTerm({ key: "brief", type: "url" }, "bad").errors.brief, /https/);
  const r = update(start(), {
    op: "decide",
    decisions: [{ key: "brief", entry: { status: "verified", state: "unknown" } }],
  });
  assert.ok(!missingTerms(currentTerms(r)).some((field) => field.key === "brief"));
});
test("only applicable fees affect comparisons and playbook checks", () => {
  const template = structuredClone(standard);
  template.fields.find((f) => f.key === "base_fee").inquiryTypes = ["Event"];
  const r = update(
    initialTerms(source, undefined, template),
    change({ ...core, ...ads, base_fee: amount("4000") }),
  );
  assert.equal(offer(r, "Event").amount, 4000);
  assert.equal(offer(r, "Sponsorship").amount, -1);
  assert.throws(() =>
    revise(r, change({ base_fee: amount("7000") }), "Taylor", [], undefined, "Sponsorship"),
  );
  assert.equal(offer(r, "Event").amount, 4000);
});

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
test("a money prefill can specify just currency without supplying or verifying a quote", () => {
  const template = structuredClone(standard);
  const field = template.fields.find((f) => f.key === "base_fee");
  field.defaultValue = amount("", "CAD");
  validateTemplate(template);
  assert.equal(valid(field, field.defaultValue), false);
  const empty = initialTerms(source, undefined, template);
  assert.equal(currentTerms(empty).entries.base_fee, undefined);
  assert.throws(() => update(empty, change({ base_fee: field.defaultValue })));
  for (const [fee, currency] of [
    ["$4,500", ""],
    ["USD 4,500", "USD"],
    ["4,500 CAD", "CAD"],
  ]) {
    const r = initialTerms({ ...source, message: fee }, { fee }, template);
    assert.equal(currentTerms(r).entries.base_fee.status, "suggested");
    assert.deepEqual(currentTerms(r).entries.base_fee.value, amount("4500", currency));
  }
  for (const invalid of [amount("", "FAKE"), amount("", ""), amount("123.45", "JPY")]) {
    field.defaultValue = invalid;
    assert.throws(() => validateTemplate(template));
  }
});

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
test("terms validate optional quotes, preserve distinct rows and deactivate hidden conditions", () => {
  let r = update(start(), change({ ...core, ...ads }));
  assert.equal(missingTerms(currentTerms(r)).length, 0);
  const cmd = change({ base_fee: amount("5000") });
  cmd.decisions[0].entry.source = { kind: "email", messageId: "m", quote: "$5,000" };
  assert.throws(() => update(r, cmd), /quote/);
  r = update(r, change({ deliverables: deliverables.toReversed(), rights: "organic_only" }));
  assert.equal(currentTerms(r).entries.deliverables.value[0].values.rights, "Organic");
  assert.ok(!activeFields(currentTerms(r)).some((f) => f.key === "duration"));
  r = update(r, change({ rights: "paid_ads" }));
  assert.deepEqual(currentTerms(r).entries.duration.value, ads.duration);
  const add = change({ travel_note: "Hotel provided" });
  add.decisions[0].field = { key: "travel_note", label: "Travel note", type: "long_text" };
  assert.throws(() => update(r, add), /published template/);
  const template = { version: 2, fields: [...standard.fields, add.decisions[0].field] };
  r = update(
    initialTerms(source, undefined, template),
    change({ ...core, ...ads, travel_note: "Hotel provided" }),
  );
  const revision = currentTerms(r).revision;
  r = update(r, {
    op: "decide",
    decisions: [{ key: "travel_note", entry: { status: "retired", reason: "Obsolete" } }],
  });
  r = update(r, { op: "restore", key: "travel_note", revision });
  assert.equal(currentTerms(r).entries.travel_note.status, "verified");
  assert.equal(currentTerms(r).entries.travel_note.value, "Hotel provided");
  assert.equal(offer(r).amount, 4500);
  assert.throws(() => update(r, { op: "restore", key: "travel_note", revision }));
});
test("only published, applicable terms can be added, updated, removed and added again without a source", () => {
  const field = {
    key: "travel_note",
    label: "Travel note",
    type: "short_text",
    defaultValue: "Local",
    inquiryTypes: ["Event"],
  };
  const template = { version: 2, fields: [...standard.fields, field] };
  validateTemplate(template, standard);
  for (const invalid of [{ defaultValue: ["no"] }, { inquiryTypes: ["Event", "Event"] }])
    assert.throws(() => validateTemplate({ ...template, fields: [{ ...field, ...invalid }] }));
  let r = initialTerms(source, undefined, template);
  const write = (value, kind = "Event") =>
    revise(
      r,
      {
        op: "decide",
        decisions: [
          {
            key: field.key,
            entry:
              value === undefined
                ? { status: "retired", state: "unknown" }
                : { status: "verified", state: "known", value },
          },
        ],
      },
      "Taylor",
      [],
      undefined,
      kind,
    );
  assert.equal(currentTerms(r).entries.travel_note, undefined);
  assert.equal(activeFields(currentTerms(r), "Event").at(-1).defaultValue, "Local");
  assert.ok(!activeFields(currentTerms(r), "Sponsorship").includes(field));
  assert.throws(() => write("Local", "Sponsorship"));
  r = write("Local");
  assert.equal(currentTerms(r).entries.travel_note.source, undefined);
  r = write("Hotel provided");
  const saved = currentTerms(r);
  r = write();
  assert.equal(currentTerms(r).entries.travel_note.status, "retired");
  assert.equal(saved.entries.travel_note.value, "Hotel provided");
  assert.throws(() => write());
  r = write("Hotel covered");
  assert.equal(currentTerms(r).entries.travel_note.value, "Hotel covered");
  assert.deepEqual(r.template, template);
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
test("stage selection is independent and terms keep fulfillment and prior values intact", () => {
  resetDemo();
  const run = (patch) => saveEdit("Northline", patch, false);
  const initial = run({ stage: "Confirmed" });
  assert.equal(initial.stage, "Confirmed");
  const reviewed = run({ terms: change({ ...core, ...ads }) });
  assert.equal(run({ stage: "Paid", expectedRevision: initial.revision }).revision, reviewed.revision);
  const first = currentTerms(reviewed.commercial);
  run({ stage: "Delivered" });
  run({ stage: "Paid" });
  const changed = run({ terms: change({ base_fee: amount("5700") }) });
  assert.equal(changed.stage, "Paid");
  assert.ok(changed.delivered && changed.paid);
  assert.deepEqual(changed.commercial.history[first.revision], first);
  assert.deepEqual(currentTerms(changed.commercial).entries.base_fee.value, amount("5700"));
  const cleared = run({ stage: "No deal yet" });
  assert.equal(cleared.stage, undefined);
  assert.ok(!cleared.paid && !cleared.delivered);
  assert.deepEqual(cleared.commercial, changed.commercial);
  resetDemo();
});

test("Northline handoff and new emails leave manually edited terms intact", () => {
  resetDemo();
  const id = "Northline";
  const row = (solo = false) => inbox(getWorkspaceData(), solo).find((m) => m.id === id);
  const run = (patch, solo = false) => saveEdit(id, patch, solo);
  const ava = getWorkspaceData().profiles.find((p) => p.id === row().creatorId);
  assert.equal(row().fee, "");
  assert.equal(row().verifiedOffer, "");
  run({ terms: change(core) });
  saveCreator({ ...ava, minimum: 5000, approvalRequired: true });
  assert.ok(row().low);
  run({ stage: "Negotiating" });
  run({ terms: change({ base_fee: amount("6000") }) });
  assert.equal(row().fee, "$6,000");
  assert.equal(row().verifiedOffer, "$6,000");
  assert.ok(!row().low);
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
  const before = row().commercial;
  run({ inbound: { id: "inbound", message: "We can do $5,500", sentAt: new Date().toISOString() } });
  assert.deepEqual(row().commercial, before);
  assert.equal(row().actionId, "review_changes");
  run({ action: "acknowledge" });
  assert.deepEqual(row().commercial, before);
  assert.equal(row().verifiedOffer, "$6,000");
  run({ terms: change(ads) });
  run({ terms: change({ base_fee: amount("5750") }) });
  assert.equal(row().fee, "$5,750");
  assert.equal(row().verifiedOffer, "$5,750");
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
  assert.deepEqual(currentTerms(row().commercial).entries.base_fee.value, amount("5750"));
  resetDemo();
  assert.equal(row().fee, "");
});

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
    assert.equal(currentTerms(records[id].commercial).entries.travel_class.value, "flight");
    assert.equal(currentTerms(state.commercial).entries.travel_class.status, "suggested");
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

test("defaults apply to new fields and nested items without overwriting entered data", () => {
  const amountField = { key: "fee", label: "Fee", type: "money" };
  const duration = { key: "length", label: "Length", type: "duration" };
  const defaults = { currency: "GBP", durationUnit: "weeks" };
  assert.deepEqual(initialValue(amountField), amount(""));
  assert.deepEqual(initialValue(duration), { count: "", unit: "days" });
  assert.deepEqual(initialValue(amountField, defaults), amount("", "GBP"));
  assert.deepEqual(initialValue(duration, defaults), { count: "", unit: "weeks" });
  const nested = {
    key: "work",
    label: "Work",
    type: "group",
    repeatable: false,
    children: [
      { ...amountField, defaultValue: amount("750", "CAD") },
      { ...duration, defaultValue: { count: "", unit: "months" } },
    ],
  };
  const field = { key: "engagement", label: "Engagement", type: "group", children: [nested] };
  validateTemplate({ version: 1, fields: [field] });
  const original = initialValue(field, defaults);
  assert.ok(valid(field, original));
  original[0].values.work[0].values.fee.amount = "1200";
  const second = newRow(field, defaults);
  assert.deepEqual(second.values.work[0].values.fee, amount("750", "CAD"));
  assert.notEqual(second.id, original[0].id);
  assert.ok(!valid(nested, [...second.values.work, newRow(nested, defaults)]));
});

test("one edit records one change, and undo restores the entire group without rolling back other fields", () => {
  let r = update(start(), change(core));
  const before = currentTerms(r);
  assert.equal(update(r, change({ deliverables })), r);
  r = update(r, {
    op: "decide",
    decisions: [{ key: "deliverables", entry: { status: "retired", state: "unknown" } }],
  });
  assert.equal(currentTerms(r).entries.deliverables.status, "retired");
  r = update(r, change({ base_fee: amount("5000") }));
  assert.match(currentTerms(r).reason, /Updated Base fee.*4,500.*5,000/);
  r = update(r, { op: "restore", key: "deliverables", revision: before.revision });
  assert.deepEqual(currentTerms(r).entries.deliverables.value, deliverables);
  assert.equal(offer(r).amount, 5000);
  assert.equal(currentTerms(r).actor, "Taylor");
  assert.match(currentTerms(r).reason, /Restored Deliverables/);
});

test("restoring a removed bound respects fee changes made after removal", () => {
  let r = update(start(), change({ basis: "range", base_fee: amount("2000"), upper_fee: amount("2500") }));
  const revision = currentTerms(r).revision;
  r = update(r, {
    op: "decide",
    decisions: [{ key: "upper_fee", entry: { status: "retired", state: "unknown" } }],
  });
  r = update(r, change({ base_fee: amount("3000") }));
  assert.throws(() => update(r, { op: "restore", key: "upper_fee", revision }), /upper bound/);
});
