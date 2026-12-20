import assert from "node:assert/strict";
import test from "node:test";
import { suggestReply } from "../../src/frontend/services/suggestions.ts";

const draft = { to: "brand@example.com", bcc: "private@example.com", text: "Existing draft" };
const m = { id: "m", edit: { revision: 8, draft }, minimum: 5000 };
const options = { intent: "clarify", tone: "Friendly", instructions: "Ask about usage" };

test("reply generation sends only the writing options and revision and leaves the draft alone", async (t) => {
  const saved = structuredClone(m);
  const mock = t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.equal(path, "/api/messages/m/suggestions/reply");
    assert.deepEqual(JSON.parse(init.body), { expectedRevision: 8, ...options });
    return Response.json({ text: "Which usage rights do you need?" });
  });
  const result = await suggestReply(m, options);
  assert.equal(result.text, "Which usage rights do you need?");
  assert.equal(mock.mock.callCount(), 1);
  assert.deepEqual(m, saved);
});

test("a provider failure does not replace the draft or retry automatically", async (t) => {
  const saved = structuredClone(m);
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ detail: "Adaption timed out." }, { status: 504 }),
  );
  await assert.rejects(suggestReply(m, options), /Adaption timed out/);
  assert.equal(mock.mock.callCount(), 1);
  assert.deepEqual(m, saved);
});
