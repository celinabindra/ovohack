import assert from "node:assert/strict";
import test from "node:test";
import { selectWorkspace } from "../../src/frontend/services/apiClient.ts";
import { preview, suggestField, suggestionKey } from "../../src/frontend/services/suggestions.ts";

const m = { id: "thread/1", kind: "", edit: { revision: 6 }, creatorId: "c1", message: "private" };
const fee = { type: "money", key: "base_fee", label: "Base fee", allowedCurrencies: ["USD"] };

test("type and term requests use the current workspace and revision without uploading the inquiry", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    calls.push({ path, ...init });
    return Response.json({ value: null, reason: "No match" });
  });
  selectWorkspace("a", "inbox");
  await suggestField(m);
  await suggestField(m, fee);
  assert.deepEqual(
    calls.map((c) => JSON.parse(c.body)),
    [{ expectedRevision: 6 }, { expectedRevision: 6, field: "base_fee" }],
  );
  for (const call of calls) {
    assert.equal(call.path, "/api/messages/thread%2F1/suggestions");
    assert.equal(call.method, "POST");
    assert.equal(call.headers["X-Workspace"], "inbox");
    assert.equal(call.headers["X-Account"], "a");
    assert.equal(call.headers["X-Deal-Desk"], "1");
  }
});

test("previews hide unsupported types, missing evidence and invalid values", () => {
  const types = ["Sponsorship"];
  const value = { amount: "4500", currency: "USD" };
  const source = { kind: "email", messageId: "msg", quote: "USD 4500" };
  assert.equal(preview({ value: "Sponsorship" }, types), "Sponsorship");
  assert.equal(preview({ value: "Gifting" }, types), "");
  assert.equal(preview({ value: null }, types), "");
  assert.equal(preview({ value }, types, fee), "");
  assert.equal(preview({ value, source }, types, fee), "$4,500");
  assert.equal(preview({ value: { ...value, currency: "EUR" }, source }, types, fee), "");
});

test("a custom type is available only when the current workspace lists it", () => {
  const value = "Paid video production";
  assert.equal(preview({ value }, ["Sponsorship", value]), value);
  assert.equal(preview({ value }, ["Sponsorship"]), "");
});

test("previews reset on edits, reassignment, inquiry switch or workspace switch", () => {
  const original = suggestionKey(m, "a");
  for (const change of [{ edit: { revision: 7 } }, { creatorId: "c2" }, { id: "other" }, { kind: "Other" }]) {
    assert.notEqual(suggestionKey({ ...m, ...change }, "a"), original);
  }
  assert.notEqual(suggestionKey(m, "other"), original);
});
