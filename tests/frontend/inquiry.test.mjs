import standard from "../../src/backend/defaults/terms.json" with { type: "json" };
import {
  inquiryStatus,
  missingOfferLabel,
  replyStatus,
  inView,
  priority,
  workflow,
} from "../../src/frontend/inbox/inquiryWorkflow.ts";
import { tabs } from "../../src/frontend/models/inquiry.ts";
import { initialTerms as initialize, mentions } from "./fixtures/termValues.ts";
import { applyEdit } from "./fixtures/applyEdit.ts";
import assert from "node:assert/strict";
import test from "node:test";
import inquiries from "./fixtures/data/conversations.json" with { type: "json" };
import { getWorkspaceData, inbox, resetDemo, saveEdit, setInquiryLayout } from "./fixtures/session.ts";

const initialTerms = (source, analysis, template = standard) => initialize(source, analysis, template);

const creator = { id: "ava", name: "Ava", address: "ava@example.com", approvalRequired: true };
const manager = { actor: "Taylor", solo: false, creator, blocked: false };
const owner = { ...manager, solo: true, actor: creator.name };
const draft = { to: "mia@example.com", text: "Can you confirm usage?" };

function view(edit, solo = false, fields = {}) {
  const inquiry = {
    creator: creator.name,
    creatorId: creator.id,
    brand: "Northline",
    kind: "Sponsorship",
    flagged: false,
    edit,
    ...fields,
  };
  return { ...inquiry, ...workflow(inquiry, solo) };
}

test("inquiry numbers are unique even for repeat campaigns", () => {
  const numbers = inquiries.map((m) => m.number);
  assert.ok(numbers.every(Number.isSafeInteger));
  assert.equal(new Set(numbers).size, inquiries.length);
});

test("custom types, display names and status stay independent of mail, risk and approvals", () => {
  resetDemo();
  const read = () => inbox(getWorkspaceData()).find((m) => m.id === "Northline");
  const original = read();
  const type = "Event appearance";
  saveEdit(original.id, { attributes: { type } }, false);
  assert.equal(read().kind, original.kind);
  const layout = getWorkspaceData().layout;
  setInquiryLayout({ ...layout, types: [...layout.types, type] });
  const attributes = { type, brand: "Events", contact: "M. Ellis" };
  saveEdit(original.id, { attributes }, true);
  assert.equal(read().kind, original.kind);
  saveEdit(original.id, { attributes }, false);
  assert.equal(read().kind, type);
  assert.equal(read().brand, attributes.brand);
  assert.equal(read().contact, attributes.contact);
  assert.equal(read().sender, original.sender);
  assert.equal(read().address, original.address);
  assert.equal(read().status, original.status);
  assert.equal(inquiryStatus(read()), "New");
  saveEdit(original.id, { action: "start" }, false);
  saveEdit(original.id, { action: "wait" }, false);
  assert.equal(inquiryStatus(read()), "Waiting on brand");
  assert.equal(read().status, "Waiting");
  saveEdit(original.id, { action: "open" }, false);
  assert.equal(inquiryStatus(read()), "Open");
  assert.equal(read().status, "Action needed");
  const previous = read().edit;
  const rename = { attributes: { brand: "Changed" } };
  assert.equal(applyEdit(previous, rename, { ...manager, blocked: true }), previous);
  const junk = { ...previous, junk: true };
  assert.equal(applyEdit(junk, rename, manager), junk);
  assert.equal(applyEdit(previous, rename, owner), previous);
  const pending = applyEdit(applyEdit(previous, { draft }, manager), { action: "request" }, manager);
  assert.equal(inquiryStatus(view(pending)), "Waiting on creator");
  assert.equal(applyEdit(pending, { action: "open" }, manager), pending);
  assert.equal(applyEdit(pending, { action: "wait" }, manager), pending);
  resetDemo();
  assert.equal(read().kind, original.kind);
  assert.deepEqual(getWorkspaceData().layout, layout);
});

test("missing offers distinguish unrecorded, inapplicable and unclear amounts", () => {
  resetDemo();
  const list = inbox(getWorkspaceData());
  const orbit = list.find((m) => m.brand === "Orbit Audio");
  assert.equal(missingOfferLabel(orbit), "Not recorded");
  assert.equal(missingOfferLabel(list.find((m) => m.brand === "Orchard")), "Not recorded");
  assert.equal(missingOfferLabel(list.find((m) => m.brand === "Reach Club")), "Not applicable");

  const range = "$2,000–$3,000";
  const commercial = initialTerms(
    { id: "incoming", message: range, sentAt: "2026-06-06T10:00:00Z" },
    { fee: range },
  );
  assert.equal(missingOfferLabel({ ...orbit, commercial }), "Unclear");
});

test("Playbook compares only verified fees in the creator's currency", () => {
  resetDemo();
  const read = () => inbox(getWorkspaceData()).find((m) => m.id === "Northline");
  const setFee = (amount, currency) => {
    const entry = { status: "verified", state: "known", value: { amount, currency } };
    saveEdit("Northline", { terms: { op: "decide", decisions: [{ key: "base_fee", entry }] } }, false);
  };
  assert.equal(read().comparable, false);
  setFee("4500", "USD");
  assert.equal(read().comparable, true);
  assert.equal(read().low, false);
  setFee("1000", "USD");
  assert.equal(read().low, true);
  setFee("1000", "CAD");
  assert.equal(read().comparable, false);
  assert.equal(read().low, false);
});

test("email mentions distinguish publication and delivery without ranking unverified terms", () => {
  resetDemo();
  const list = inbox(getWorkspaceData());
  const northline = list.find((m) => m.number === 1042);
  assert.equal(northline.mentionedOffer, "$4,500");
  assert.equal(northline.publicationMention, "June 12");
  assert.equal(northline.deliveryMention, "");
  assert.equal(northline.amount, -1);
  assert.equal(northline.comparable, false);
  const delivery = list.find((m) => m.brand === "Fieldwork");
  assert.equal(delivery.publicationMention, "");
  assert.equal(delivery.deliveryMention, "June 7");
  assert.equal(list.find((m) => m.brand === "Forma").publicationMention, "");
  assert.equal(list.find((m) => m.brand === "Orbit Audio").mentionedOffer, "");
  const source = {
    id: "two-dates",
    message: "Publish on June 12 and deliver the files by June 7.",
    sentAt: "2026-06-01T12:00:00Z",
  };
  const dates = mentions(initialTerms(source, { date: "June 7" }), source);
  assert.equal(dates.deliveryMention, "June 7");
  assert.equal(dates.publicationMention, "");
});

test("a handoff gives each role the right next action on the same draft", () => {
  let edit = applyEdit({ stage: "Negotiating" }, { draft }, manager);
  assert.equal(replyStatus(view(edit)), "Draft");
  edit = applyEdit(edit, { action: "request" }, manager);
  assert.equal(replyStatus(view(edit)), "Pending approval");
  assert.equal(replyStatus(view(edit, true)), "Pending approval");
  assert.equal(view(edit).nextAction, "Awaiting creator approval");
  assert.ok(inView(view(edit), "Waiting"));
  assert.equal(view(edit, true).nextAction, "Review reply v1");
  assert.ok(inView(view(edit, true), "Action needed"));
  assert.ok(inView(view(edit), "Drafts"));
  edit = applyEdit(edit, { action: "approve" }, owner);
  assert.equal(replyStatus(view(edit)), "Approved · Unsent");
  assert.equal(replyStatus(view(edit, true)), "Approved · Unsent");
  assert.equal(view(edit).nextAction, "Review and send");
  assert.ok(inView(view(edit), "Action needed"));
  assert.ok(inView(view(edit, true), "Waiting"));
  assert.ok(inView(view(edit), "Drafts"));
  const revised = applyEdit(edit, { action: "edit" }, manager);
  assert.equal(replyStatus(view(revised)), "Draft");
  assert.equal(view(revised).nextAction, "Continue drafting");
  assert.equal(revised.approval, undefined);
  edit = applyEdit(edit, { action: "send" }, manager);
  assert.equal(inquiryStatus(view(edit)), "Waiting on brand");
  assert.equal(edit.stage, "Negotiating");
  assert.equal(view(edit).nextAction, "Waiting for Northline");
  assert.ok(!inView(view(edit), "Drafts"));
  const followUp = applyEdit(edit, { draft }, manager);
  assert.ok(inView(view(followUp), "Action needed"));
  assert.ok(inView(view(applyEdit(followUp, { action: "discard" }, manager)), "Waiting"));
});

test("inquiry status describes the record independently of the commercial stage and available actions", () => {
  assert.equal(inquiryStatus(view({})), "New");
  assert.equal(inquiryStatus(view({ lifecycle: "Open", stage: "Negotiating" })), "Open");
  assert.equal(replyStatus(view({ draft, feedback: "Correct the fee" })), "Changes requested");
  assert.equal(inquiryStatus(view({ draft }, false, { flagged: true })), "New");
  assert.equal(inquiryStatus(view({ junk: true }, false, { flagged: true })), "New");
  assert.equal(inquiryStatus(view({ lifecycle: "Closed" })), "Closed");
  const approved = { draft, approval: { status: "approved" } };
  for (const status of ["pending", "failed", "uncertain"]) {
    assert.equal(replyStatus(view(approved, false, { delivery: { status } })), "Delivery " + status);
  }
});

test("a note preserves approval and stays out of the sent message", () => {
  let edit = applyEdit({}, { draft }, manager);
  edit = applyEdit(edit, { action: "request" }, manager);
  edit = applyEdit(edit, { action: "approve" }, owner);
  const noted = applyEdit(edit, { note: "  Check ad usage.  " }, manager);
  assert.equal(noted.approval, edit.approval);
  assert.equal(noted.activity.at(-1).actor, manager.actor);
  assert.deepEqual(noted.activity.at(-1).note, { text: "Check ad usage.", creatorId: creator.id });
  assert.equal(view(noted).nextAction, view(edit).nextAction);
  const sent = applyEdit(noted, { action: "send" }, manager);
  assert.equal(sent.sent[0].text, draft.text);
  assert.ok(!("note" in sent.sent[0]));
  assert.equal(sent.versions.length, 1);
});

test("warnings, missing assignments and creator reviews take priority over ordinary replies", () => {
  const risk = view({ draft }, false, { flagged: true });
  const junk = view({ junk: true, draft }, false, { flagged: true });
  const unassigned = view({}, false, { creator: "", creatorId: null });
  const review = view({ approval: { status: "requested", version: 1 } }, true);
  assert.equal(risk.nextAction, "Verify sender");
  assert.equal(view({}).nextAction, "Reply");
  assert.equal(unassigned.nextAction, "Assign creator");
  assert.deepEqual(
    tabs.filter((tab) => inView(junk, tab)),
    ["Spam"],
  );
  assert.ok(inView(risk, "All"));
  assert.ok(inView(view({ lifecycle: "Closed" }), "All"));
  assert.ok(!inView(risk, "Drafts") && !inView(junk, "Drafts"));
  for (const record of [risk, unassigned, review]) {
    assert.ok(inView(record, "Action needed"));
    assert.ok(priority(record) < priority(view({ draft })));
  }
  assert.ok(priority(view({ draft })) < priority(view({})));
  assert.ok(priority(view({})) < priority(junk));
});

test("Spam is separate from every inbox view and restoring preserves drafts and sender warnings", () => {
  resetDemo();
  const read = (brand) => inbox(getWorkspaceData()).find((m) => m.brand === brand);
  const views = (m) => tabs.filter((tab) => inView(m, tab));
  const spam = read("Reach Club");
  assert.deepEqual(views(spam), ["Spam"]);
  assert.equal(spam.canCompose, false);
  saveEdit(spam.id, { junk: false }, false);
  const recovered = read(spam.brand);
  assert.deepEqual(views(recovered), ["Action needed", "All"]);
  assert.equal(recovered.kind, "");
  assert.equal(recovered.canCompose, true);

  const northline = read("Northline");
  saveEdit(northline.id, { draft }, false);
  saveEdit(northline.id, { junk: true }, false);
  assert.deepEqual(views(read(northline.brand)), ["Spam"]);
  assert.equal(read(northline.brand).canCompose, false);
  saveEdit(northline.id, { junk: false }, false);
  assert.ok(inView(read(northline.brand), "Drafts"));
  assert.equal(read(northline.brand).kind, northline.kind);
  assert.equal(read(northline.brand).edit.draft.text, draft.text);
  assert.equal(read(northline.brand).canCompose, true);

  const flagged = read("Moss Supply");
  assert.deepEqual(views(flagged), ["Action needed", "All"]);
  saveEdit(flagged.id, { junk: true }, false);
  assert.deepEqual(views(read(flagged.brand)), ["Spam"]);
  saveEdit(flagged.id, { junk: false }, false);
  const restored = read(flagged.brand);
  assert.deepEqual(views(restored), ["Action needed", "All"]);
  assert.equal(restored.flagged, true);
  assert.equal(restored.canCompose, false);
  resetDemo();
});

test("Northline #1042 routes approvals and revised offers to the right viewer", () => {
  let state = {};
  function check(taylor, ava, sent = 0) {
    for (const [solo, expected] of [
      [false, taylor],
      [true, ava],
    ]) {
      const result = view(state, solo);
      assert.equal([result.actionId, result.destination, result.nextAction].join("/"), expected);
      assert.ok(result.reason && result.responsibleParty);
    }
    assert.equal(state.sent?.length ?? 0, sent);
  }
  const waiting = "wait_manager/draft/Waiting for manager";
  const compose = "continue_draft/draft/Continue drafting";
  const send = "review_and_send/review/Review and send";
  check("reply/draft/Reply", waiting);
  state = applyEdit(
    state,
    { draft: { ...draft, text: "Could you offer $6,000 and clarify ad usage?" } },
    manager,
  );
  check(compose, waiting);
  for (const version of [1, 2]) {
    state = applyEdit(state, { action: "request" }, manager);
    check("await_approval/review/Awaiting creator approval", "review_reply/review/Review reply v" + version);
    const approve = { action: "approve", version };
    state = applyEdit(state, approve, owner);
    assert.equal(applyEdit(state, approve, owner), state);
    check(send, waiting);
    if (version === 1) {
      state = applyEdit(state, { draft: { ...state.draft, to: "mia@northline.example" } }, manager);
      check(compose, waiting);
      assert.equal(applyEdit(state, { action: "send" }, manager), state);
    }
  }
  const command = { action: "send", version: 2, commandId: "submit-2" };
  assert.equal(applyEdit(state, { ...command, version: 1 }, manager), state);
  state = applyEdit(state, command, manager);
  assert.equal(applyEdit(state, command, manager), state);
  const waitBrand = "wait_brand/thread/Waiting for Northline";
  check(waitBrand, waitBrand, 1);
  const incoming = {
    inbound: { id: "revision-1", message: "We can do USD 5,500.", sentAt: new Date().toISOString() },
  };
  state = applyEdit(state, incoming, manager);
  assert.equal(applyEdit(state, incoming, manager), state);
  check("review_changes/changes/Review changes", waiting, 1);
});

test("closure preserves history, guards pending work and reopens on new mail", () => {
  resetDemo();
  const run = (patch) => saveEdit("Northline", patch, false);
  const row = () => inbox(getWorkspaceData()).find((m) => m.id === "Northline");
  run({ close: "No further action" });
  assert.equal(row().status, "Closed");
  assert.ok(inView(row(), "All"));
  assert.equal(run({ action: "reopen" }).lifecycle, "Open");
  run({ stage: "Negotiating" });
  run({ draft: { text: "Please confirm rights.", to: row().address } });
  const pending = run({ action: "request" });
  assert.equal(pending.approval.status, "requested");
  assert.equal(run({ close: "Cancelled" }), pending);
  const closed = run({ close: "Cancelled", discardWork: true });
  assert.equal(closed.closedReason, "Cancelled");
  assert.equal(closed.approval, undefined);
  assert.equal(closed.draft, undefined);
  const open = run({
    inbound: { id: "follow-up", message: "Still interested?", sentAt: new Date().toISOString() },
  });
  assert.equal(open.lifecycle, "Open");
  assert.equal(open.stage, "Negotiating");
  assert.deepEqual(
    open.activity.map((a) => a.action).filter((s) => s.startsWith("Closed")),
    ["Closed · No further action", "Closed · Cancelled"],
  );
});

test("manual clarification, sender checks and delivery retries keep the draft safe", () => {
  resetDemo();
  const run = (id, patch) => saveEdit(id, patch, false);
  const row = (id) => inbox(getWorkspaceData()).find((m) => m.id === id);
  const draft = (id) => ({ to: row(id).address, text: "Could you clarify your budget?" });
  const orbit = "Orbit Audio";
  assert.equal(run(orbit, { draft: draft(orbit) }).draft.text, draft(orbit).text);
  const moss = "Moss Supply";
  assert.equal(row(moss).flagged, true);
  assert.equal(run(moss, { draft: draft(moss) }).draft, undefined);
  run(moss, { riskReviewedBy: "reviewer" });
  assert.equal(row(moss).flagged, false);
  run(moss, { draft: draft(moss) });
  assert.ok(run(moss, { action: "approve" }).approval);
  assert.equal(run(moss, { riskReviewedBy: "" }).approval, undefined);
  assert.equal(row(moss).flagged, true);
  const orchard = "Orchard-6";
  assert.equal(row(orchard).canCompose, true);
  run(orchard, { draft: draft(orchard) });
  const data = structuredClone(getWorkspaceData());
  const message = data.messages.find((m) => m.id === orchard);
  for (const status of ["failed", "pending", "uncertain"]) {
    message.delivery = { enabled: true, status };
    const item = inbox(data).find((m) => m.id === orchard);
    assert.equal(item.nextAction, status === "failed" ? "Delivery failed" : "Check delivery");
    assert.equal(item.canCompose, status === "failed");
    assert.equal(item.edit.draft.text, draft(orchard).text);
  }
});

test("an attachment-only draft can be resumed and swapping the file requires fresh approval", () => {
  resetDemo(true);
  const row = () => inbox(getWorkspaceData(), true).find((m) => m.id === "Northline");
  const run = (patch) => saveEdit("Northline", patch, true);
  const file = (contents) => new File([contents], "brief.txt", { lastModified: 1000 });
  const draft = { to: row().address, text: "", files: [file("A")] };
  run({ draft });
  run({ action: "checkpoint" });
  assert.ok(inView(row(), "Drafts"));
  assert.equal(row().edit.draft.files[0], draft.files[0]);
  const approval = run({ action: "approve" }).approval;
  assert.ok(approval);
  assert.equal(run({ draft: { ...draft, files: [file("B")] } }).approval, undefined);
  assert.equal(run({ action: "send", version: approval.version }).sent, undefined);
  assert.ok(run({ action: "approve" }).approval.version > approval.version);
  resetDemo();
});
