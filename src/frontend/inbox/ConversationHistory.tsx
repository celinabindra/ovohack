import { useState } from "react";
import { ChevronDown, LockKeyhole, RotateCcw } from "lucide-react";
import { Button } from "../components/ui";
import { Addresses, Files, MessageBody } from "./EmailMessage";
import { fullTimestamp } from "./MailTime";
import type { Activity, Inquiry, ReplyVersion } from "./model";

const timestamp = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium" });

function HistoryTime({ at }: { at: string }) {
  const date = new Date(at);
  return (
    <time dateTime={at} title={fullTimestamp(date)}>
      {timestamp.format(date)}
    </time>
  );
}

export function InternalNotes({ m, add }: { m: Inquiry; add: (text: string) => void }) {
  const [text, setText] = useState("");
  const notes = m.edit.activity?.filter((event) => event.note).reverse() ?? [];
  return (
    <section className="internalNotes" aria-label="Internal notes">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          add(text.trim());
          setText("");
        }}
      >
        <label htmlFor="internalNote">
          <LockKeyhole /> Internal note
        </label>
        <small>
          {m.creator ? "Visible to the manager and " + m.creator : "Visible only to the manager"}. Never sent
          to the brand.
        </small>
        <textarea
          id="internalNote"
          rows={4}
          placeholder="Add context for this inquiry…"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={!text.trim()}>
          Add note
        </Button>
      </form>
      {notes.map(({ actor, at, note }) => (
        <article key={at}>
          <strong>{actor}</strong>
          <HistoryTime at={at} />
          <p>{note?.text}</p>
        </article>
      ))}
    </section>
  );
}

function versionLabel(m: Inquiry, v: ReplyVersion) {
  if (m.edit.approval?.version === v.number)
    return m.edit.approval.status === "approved" ? "Approved locally" : "Awaiting approval";
  if (m.edit.checkpoint === v.number) return "Current draft";
  if (m.edit.sent?.some((sent) => sent.version === v.number)) return "Sent · Demo";
  return "Previous draft";
}

export function ConversationHistory({ m, restore }: { m: Inquiry; restore: (version: number) => void }) {
  const versions = (m.edit.versions ?? []).filter((v) => v.creatorId === m.creatorId);
  const blocked = !m.canCompose || m.edit.approval?.status === "requested";
  const events: Activity[] = [
    ...(m.history ?? []).map((message) => ({
      actor: message.sender,
      action: message.outgoing ? "Reply sent" : "Email received",
      at: message.sentAt,
    })),
    { actor: m.sender, action: "Email received", at: m.received.toISOString() },
    ...(m.edit.activity ?? []),
  ];

  return (
    <div className="inquiryHistory">
      {versions.length > 0 && (
        <section aria-label="Reply versions">
          <h3>Reply versions</h3>
          {versions.reverse().map((v) => (
            <details key={v.number} className="replyVersion">
              <summary>
                <span className="versionNumber">v{v.number}</span>
                <span className="versionInfo">
                  <strong>{versionLabel(m, v)}</strong>
                  <span>{v.author}</span>
                  <HistoryTime at={v.at} />
                </span>
                <ChevronDown />
              </summary>
              <div className="versionBody">
                <Addresses reply={v.reply} from={v.from} subject={v.subject} />
                <MessageBody reply={v.reply} />
                <Files files={v.reply.files} />
                {v.number !== m.edit.checkpoint &&
                  (blocked ? (
                    <small>Restoring drafts is unavailable while replies are blocked.</small>
                  ) : (
                    <Button variant="secondary" size="sm" onClick={() => restore(v.number)}>
                      <RotateCcw /> Restore as new draft
                    </Button>
                  ))}
              </div>
            </details>
          ))}
        </section>
      )}
      <section aria-label="Activity">
        <h3>Activity</h3>
        <ol className="activityLog">
          {events.reverse().map((event, i) => (
            <li key={events.length - i}>
              <div>
                <strong>{event.action}</strong>
                {event.version && <span> · v{event.version}</span>}
                <small>
                  {event.actor}
                  {event.status && " · " + event.status}
                </small>
              </div>
              <HistoryTime at={event.at} />
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
