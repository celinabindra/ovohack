import type { ReplyData } from "./model.ts";

export type Contact = { name: string; address: string };
export type RecipientFieldName = "to" | "cc" | "bcc";
type Envelope = { from: string; to: string; cc?: string; outgoing: boolean };

function validAddress(address: string) {
  const [local, domain, extra] = address.split("@");
  return (
    extra === undefined &&
    local.split(".").every((part) => /^[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+$/i.test(part)) &&
    domain?.includes(".") &&
    domain.split(".").every((part) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(part))
  );
}

// Message headers can include display names. Drafts store bare addresses.
export function mailboxes(value = ""): Contact[] {
  return (value.match(/(?:"[^"\r\n]*"|[^,;\r\n])+/g) ?? []).map((part) => {
    const match = part.trim().match(/^(.*?)\s*<([^<>]+)>$/);
    return match
      ? { name: match[1].replace(/^"|"$/g, ""), address: match[2].trim() }
      : { name: "", address: part.trim() };
  }).filter((person) => person.address);
}

export function threadRecipients(messages: Envelope[], creatorAddress: string, originalMailbox: string) {
  const self = new Set([creatorAddress.toLowerCase(), originalMailbox.toLowerCase()]);
  for (const message of messages) {
    if (message.outgoing) {
      for (const person of mailboxes(message.from)) self.add(person.address.toLowerCase());
    }
  }
  const contacts = new Map<string, Contact>();
  for (const { from, to, cc } of messages) {
    for (const person of [...mailboxes(from), ...mailboxes(to), ...mailboxes(cc)]) {
      const key = person.address.toLowerCase();
      if (validAddress(key) && !self.has(key) && (!contacts.has(key) || person.name))
        contacts.set(key, person);
    }
  }

  // A previous Cc remains available for suggestions, never as an automatic recipient.
  const latest = messages.filter((message) => !message.outgoing).at(-1);
  const seen = new Set<string>();
  function include(person: Contact) {
    const key = person.address.toLowerCase();
    if (!contacts.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }
  const to = [...mailboxes(latest?.from), ...mailboxes(latest?.to)].filter(include);
  const cc = mailboxes(latest?.cc).filter(include);
  const list = (people: Contact[]) => people.map((person) => person.address).join(", ");
  return {
    contacts: [...contacts.values()],
    replyAll: to.length && seen.size > 1 ? { to: list(to), cc: list(cc) } : undefined,
  };
}

export function addresses(value = "") {
  return value ? value.split(",").map((address) => address.trim()) : [];
}

export function usedAddresses(reply: ReplyData) {
  return [reply.to, reply.cc, reply.bcc].flatMap(addresses).map((a) => a.toLowerCase());
}

export function recipientError(reply: ReplyData, field: RecipientFieldName) {
  const value = reply[field] ?? "";
  if (field === "to" && !value.trim()) return "Add a recipient in To.";
  const all = usedAddresses(reply);
  for (const address of addresses(value)) {
    if (/[\r\n]/.test(value) || !validAddress(address)) return "Enter a valid email address.";
    const key = address.toLowerCase();
    if (all.indexOf(key) !== all.lastIndexOf(key)) return "Use each address only once across To, Cc and Bcc.";
  }
  return "";
}
