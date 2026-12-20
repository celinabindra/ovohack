import assert from "node:assert/strict";
import test from "node:test";
import { mailboxes, threadRecipients } from "../../src/frontend/inbox/recipients.ts";
import { inbox as buildInbox } from "../../src/frontend/inbox/buildInbox.ts";
import { validReply } from "./fixtures/applyEdit.ts";

const creator = "leo@creators.example";
const inbox = "team@creators.example";
const message = {
  from: "Theo Lin <theo@forma.example>",
  to: "Team <team@creators.example>",
  outgoing: false,
};

test("recipient entry accepts pasted lists and quoted display names", () => {
  assert.deepEqual(mailboxes('"Patel, Nina" <nina@forma.example>; theo@forma.example\nlegal@forma.example'), [
    { name: "Patel, Nina", address: "nina@forma.example" },
    { name: "", address: "theo@forma.example" },
    { name: "", address: "legal@forma.example" },
  ]);
});

test("Reply all preserves visible To and Cc, excluding self, repeats and Bcc", () => {
  const group = {
    ...message,
    to: message.to + ", marketing@forma.example",
    cc: "Nina Patel <nina@forma.example>, MARKETING@forma.example, LEO@creators.example, theo@forma.example",
    bcc: "private@forma.example",
  };
  const { contacts, replyAll } = threadRecipients([group], creator, inbox);
  assert.deepEqual(replyAll, { to: "theo@forma.example, marketing@forma.example", cc: "nina@forma.example" });
  assert.deepEqual(contacts.map((c) => c.address), ["theo@forma.example", "marketing@forma.example", "nina@forma.example"]);
});

test("older participants are suggestions only, even after a group send", () => {
  const previous = { ...message, cc: "Nina Patel <nina@forma.example>" };
  const sent = {
    outgoing: true,
    from: "Ava <ava@creators.example>",
    to: "theo@forma.example, nina@forma.example",
    bcc: "private@forma.example",
  };
  const { contacts, replyAll } = threadRecipients([previous, message, sent], creator, inbox);
  assert.equal(replyAll, undefined);
  assert.deepEqual(contacts, [
    { name: "Theo Lin", address: "theo@forma.example" },
    { name: "Nina Patel", address: "nina@forma.example" },
  ]);
});

test("agency Gmail replies exclude both the connected mailbox and the assigned creator", () => {
  const [inquiry] = buildInbox({
    messages: [{ id: "t1", creatorId: "leo", mailbox: inbox, recipient: creator, received: "2026-12-19T12:00:00Z" }],
    profiles: [{ id: "leo", name: "Leo", address: creator }],
    edits: { t1: { summary: { parts: [] }, lifecycle: "New" } },
    remote: { solo: false, reviewers: [] },
    users: { manager: { name: "Taylor" } },
    layout: { defaults: { currency: "USD" } },
  });
  const group = { ...message, to: creator + ", " + inbox, cc: "buyer@forma.example" };
  const { replyAll } = threadRecipients([group], inquiry.creatorAddress, inquiry.originalMailbox);
  assert.deepEqual(replyAll, { to: "theo@forma.example", cc: "buyer@forma.example" });
});

test("review requires a To address and unique valid addresses across all three fields", () => {
  const draft = { text: "Hi", to: "theo@forma.example, nina@forma.example", cc: "press@forma.example" };
  assert.ok(validReply({ ...draft, bcc: "team@creators.example" }));
  assert.equal(validReply({ ...draft, to: "" }), false);
  assert.equal(validReply({ ...draft, bcc: "PRESS@forma.example" }), false);
  assert.equal(validReply({ ...draft, cc: "nina@forma.example" }), false);
  assert.equal(validReply({ ...draft, cc: "bad address" }), false);
  assert.equal(validReply({ ...draft, to: "theo@forma.example\r\nBcc:other@forma.example" }), false);
});
