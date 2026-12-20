import assert from "node:assert/strict";
import test from "node:test";
import { applyEdit } from "../../src/frontend/inbox/applyEdit.ts";
import { draftVersion } from "../../src/frontend/inbox/inquiryWorkflow.ts";

const creator = { id: "ava", name: "Ava", address: "ava@example.com", approvalRequired: true };
const manager = { actor: "Taylor", solo: false, creator, blocked: false };
const owner = { ...manager, actor: creator.name, solo: true };
const draft = { to: "mia@example.com", text: "Hello" };

test("autosave groups typing and unchanged checkpoints into one version", () => {
  let state = applyEdit({}, { draft: { ...draft, text: "H" } }, manager);
  state = applyEdit(state, { draft }, manager);
  assert.equal(draftVersion(state), 1);
  assert.equal(state.activity.length, 1);
  assert.equal(state.versions, undefined);
  state = applyEdit(state, { action: "checkpoint" }, manager);
  state = applyEdit(state, { action: "checkpoint" }, manager);
  assert.equal(state.versions.length, 1);
  assert.equal(state.versions[0].reply.text, "Hello");
  state = applyEdit(state, { action: "handoff" }, manager);
  state = applyEdit(state, { draft: { ...draft, text: "Hello again" } }, owner);
  state = applyEdit(state, { action: "discard" }, owner);
  assert.equal(state.draft, undefined);
  assert.deepEqual(
    state.versions.map((v) => v.author),
    ["Taylor", "Ava"],
  );
  assert.equal(applyEdit(state, { restore: 2 }, owner).draft.text, "Hello again");
});

test("approval covers the exact version, independently of the deal stage", () => {
  let state = applyEdit({}, { draft }, manager);
  state = applyEdit(state, { action: "request" }, manager);
  assert.equal(applyEdit(state, { action: "send" }, manager).sent, undefined);
  state = applyEdit(state, { action: "approve" }, owner);
  state = applyEdit(state, { stage: "Negotiating" }, manager);
  assert.equal(state.approval.version, 1);
  assert.equal(state.activity.find((e) => e.action === "Reply approved").actor, "Ava");
  const edited = applyEdit(state, { draft: { ...draft, cc: "new@example.com" } }, manager);
  assert.equal(edited.approval, undefined);
  assert.equal(applyEdit(edited, { action: "send" }, manager).sent, undefined);
  const sent = applyEdit(state, { action: "send" }, manager);
  assert.equal(sent.sent[0].version, 1);
  assert.equal(sent.stage, "Negotiating");
  assert.equal(sent.draft, undefined);
  assert.equal(sent.approval, undefined);
});

test("restore keeps the sent message and superseded reply, then requires fresh approval", () => {
  const original = {
    ...draft,
    html: "<b>Hello</b>",
    cc: "cc@example.com",
    bcc: "bcc@example.com",
    files: [new File(["Terms"], "terms.txt")],
  };
  let state = applyEdit({}, { draft: original }, owner);
  assert.equal(applyEdit(state, { action: "send" }, owner), state);
  state = applyEdit(state, { action: "approve" }, owner);
  state = applyEdit(state, { action: "send" }, owner);
  state = applyEdit(state, { draft: { ...draft, text: "Second proposal" } }, manager);
  state = applyEdit(state, { action: "request" }, manager);
  state = applyEdit(state, { action: "approve" }, owner);
  const restored = applyEdit(state, { restore: 1 }, manager);
  assert.equal(restored.approval, undefined);
  assert.equal(restored.versions[1].reply.text, "Second proposal");
  assert.equal(draftVersion(restored), 3);
  assert.deepEqual(restored.draft, original);
  assert.notEqual(restored.draft, original);
  assert.equal(restored.sent.length, 1);
  assert.equal(restored.sent[0].text, "Hello");
  assert.equal(applyEdit(restored, { action: "send" }, manager).sent.length, 1);
});

test("a warning or a change of creator prevents restoration", () => {
  let state = applyEdit({}, { draft }, manager);
  state = applyEdit(state, { action: "request" }, manager);
  state = applyEdit(state, { action: "approve" }, owner);
  state = applyEdit(state, { riskReviewedBy: undefined }, manager);
  assert.equal(state.approval, undefined);
  state = applyEdit(state, { action: "discard" }, manager);
  assert.equal(applyEdit(state, { restore: 1 }, { ...manager, blocked: true }).draft, undefined);
  const other = { ...manager, creator: { ...creator, id: "leo" } };
  assert.equal(applyEdit(state, { restore: 1 }, other).draft, undefined);
});

test("a cancelled follow-up restores the brand wait unless new mail arrived", () => {
  const waiting = { lifecycle: "Waiting", waitingFor: "brand" };
  const resumed = applyEdit(waiting, { action: "resume" }, manager);
  const cancelled = applyEdit(resumed, { action: "discard" }, manager);
  assert.equal(cancelled.waitingFor, "brand");
  assert.equal(cancelled.versions, undefined);
  const started = applyEdit(resumed, { draft }, manager);
  assert.equal(applyEdit(started, { action: "discard" }, manager).waitingFor, "brand");
  const received = applyEdit(started, {
    inbound: { id: "update", message: "The dates changed", sentAt: new Date().toISOString() },
  }, manager);
  const reviewed = applyEdit(received, { action: "acknowledge" }, manager);
  const discarded = applyEdit(reviewed, { action: "discard" }, manager);
  assert.equal(discarded.lifecycle, "Open");
  assert.equal(discarded.waitingFor, undefined);
  assert.equal(discarded.draft, undefined);
});
