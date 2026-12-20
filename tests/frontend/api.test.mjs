import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import {
  abandon,
  enqueue,
  flush,
  hasPending,
  needsReview,
  reviewPending,
  writeStatus,
} from "../../src/frontend/services/editQueue.ts";
import { readWorkspace } from "../../src/frontend/services/apiClient.ts";

function setup(t) {
  const page = {
    account: { name: "Taylor", role: "manager", workspace: "demo" },
    messages: [{ id: "n", number: 1042, subject: "Summer campaign", creatorId: "ava" }],
    profiles: [{ id: "ava", name: "Ava" }],
    edits: { n: { revision: 1 } },
    reviewers: [],
  };
  let status = 409;
  const writes = [];
  t.mock.method(globalThis, "fetch", async (_, options) => {
    if (options.method === "GET") return Response.json(page);
    writes.push(JSON.parse(options.body));
    return Response.json(status === 200 ? { revision: 2 } : { detail: "Save failed" }, { status });
  });
  t.after(() => abandon());
  return {
    page,
    writes,
    respond: (value) => {
      status = value;
    },
  };
}

test("stale edits require review, preserve text and never replay queued approval", async (t) => {
  const { page, writes } = setup(t);
  const local = await readWorkspace();
  const draft = {
    text: "My counter",
    to: "mia@example.com",
    cc: "team@example.com",
    html: "<p>My counter</p>",
  };
  local.edits.n.draft = draft;
  page.edits.n = {
    revision: 3,
    draft: { text: "Server copy", to: "other@example.com" },
    activity: [{ id: "server", actor: "Ava", action: "Changes requested" }],
  };
  enqueue("n", { draft, expectedRevision: 1, commandId: "save" }, assert.fail);
  await setImmediate();
  assert.equal(needsReview(), true);
  enqueue("n", { action: "approve", version: 2, commandId: "approve" }, assert.fail);
  await flush(true);
  const review = await reviewPending(local);
  assert.match(review.rows[0].server, /Revision 1 → 3.*Ava · Changes requested.*Server copy/s);
  assert.match(review.rows[0].text, /Cc team@example.com\nMy counter/);
  assert.doesNotMatch(review.rows[0].text, /<p>|commandId/);
  enqueue("n", { note: "Another change" }, assert.fail);
  assert.equal(review.accept(), false);
  assert.equal(hasPending(), true);
  const fresh = await reviewPending(local);
  assert.match(fresh.rows[0].text, /Another change/);
  assert.equal(fresh.accept(), true);
  assert.equal(hasPending(), false);
  assert.equal(needsReview(), false);
  assert.equal(writes.length, 1);
});

test("recovery skips revoked access and rejects an account change", async (t) => {
  const { page } = setup(t);
  const local = await readWorkspace();
  enqueue("n", { note: "private", expectedRevision: 1 }, assert.fail);
  await setImmediate();
  page.messages = [];
  page.edits = {};
  assert.deepEqual((await reviewPending(local)).rows, [{ id: "n" }]);
  page.account.workspace = "different";
  await assert.rejects(reviewPending(local), /account changed/);
  assert.equal(hasPending(), true);
});

test("temporary failures allow a retry with the original command ID", async (t) => {
  const { respond, writes } = setup(t);
  respond(503);
  const saved = t.mock.fn();
  enqueue("n", { note: "Keep this", expectedRevision: 1, commandId: "note" }, saved);
  await setImmediate();
  assert.equal(needsReview(), false);
  assert.equal(hasPending(), true);
  assert.equal(saved.mock.callCount(), 0);
  respond(200);
  await flush(true);
  assert.equal(writeStatus(), "Saved");
  assert.equal(saved.mock.callCount(), 1);
  assert.deepEqual(saved.mock.calls[0].arguments, [{ revision: 2 }]);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1], writes[0]);
});
