import { EmailMessage, threadMessages } from "./EmailMessage";
import { ConversationHistory, InternalNotes } from "./ConversationHistory";
import { useEffect, useState, useRef } from "react";
import {
  Archive,
  ArrowLeft,
  ArrowRightLeft,
  Copy,
  Mail,
  MailOpen,
  OctagonAlert,
  PanelRight,
  Reply,
  ReplyAll,
  TriangleAlert,
  X,
} from "lucide-react";
import { Button, Select, Tabs } from "../components/ui";
import { DealDetails } from "./DealDetails";
import { ReplyComposer } from "./ReplyComposer";
import { threadRecipients } from "./recipients";
import { deliveryPending, inquiryStatus } from "./inquiryWorkflow";
import { reasons } from "../models/api.generated";
import type { Assignment } from "../models/creator";
import type { OpenComposer } from "../models/reply";
import type { Closure, Inquiry, Edit } from "../models/inquiry";

type Props = {
  m: Inquiry;
  records: Inquiry[];
  openRecord: (record: Inquiry) => void;
  resolveReview: () => void;
  identity: string;
  table: boolean;
  save: (patch: Edit, notice?: string) => boolean | void;
  onSent: (edit: Inquiry["edit"]) => void;
  back: () => void;
  notify: (message: string) => void;
  assignment?: Assignment;
};

export function Conversation(props: Props) {
  const { m, back, save, assignment } = props;
  const [view, setView] = useState<"Conversation" | "Notes" | "History">("Conversation");
  const composer = useRef<OpenComposer>(null);
  const [restored, setRestored] = useState(0);
  const thread = useRef<HTMLElement>(null);
  const [highlight, setHighlight] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const source = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!drawerOpen) return;
    const desktop = window.matchMedia("(min-width: 1300px)");
    const closeDrawer = () => drawer.current?.close();
    desktop.addEventListener("change", closeDrawer);
    return () => desktop.removeEventListener("change", closeDrawer);
  }, [drawerOpen]);
  function showDrawer() {
    setDrawerOpen(true);
    drawer.current?.showModal();
  }
  function showField(label: "Creator for this inquiry" | "Deal stage") {
    if (window.matchMedia("(max-width: 1299px)").matches) showDrawer();
    requestAnimationFrame(() =>
      thread.current?.parentElement
        ?.querySelector<HTMLSelectElement>(`.dealDetails select[aria-label="${label}"]`)
        ?.focus(),
    );
  }
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState<Closure>("No further action");
  const [original, setOriginal] = useState("");
  const candidates = props.records.filter(
    (row) =>
      row.creatorId &&
      row.creatorId === m.creatorId &&
      row.id !== m.id &&
      !["Closed", "Spam"].includes(row.status),
  );
  const selected = candidates.find((row) => row.id === original);
  const active = !["Spam", "Closed"].includes(m.status);
  const confirming = m.delivery?.status === "pending" || m.delivery?.status === "uncertain";
  const related = props.records.filter(
    (row) => row.id === m.edit.duplicateOf || m.edit.duplicates?.includes(row.id),
  );
  function primary() {
    setView("Conversation");
    if (m.actionId === "assign") return showField("Creator for this inquiry");
    if (m.actionId === "review_delivery") return showField("Deal stage");
    if (m.actionId === "review_outcome") return setClosing(true);
    if (m.actionId === "resolve_review") return props.resolveReview();
    if (m.actionId === "verify_sender") {
      requestAnimationFrame(() => thread.current?.querySelector<HTMLElement>(".risk h3")?.focus());
      return;
    }
    if (m.actionId === "review_changes") {
      requestAnimationFrame(() => thread.current?.querySelector<HTMLElement>(".changeReview")?.focus());
      return;
    }
    if (m.actionId === "wait_brand") save({ action: "resume" }, "Ready to follow up");
    composer.current?.();
  }
  const mainLabel =
    m.actionId === "wait_brand" && m.canHandle
      ? "Follow up"
      : m.actionId === "await_approval"
        ? "View request"
        : m.status === "Action needed"
          ? m.nextAction
          : m.secondary.includes("reply") && m.canCompose
            ? "Reply directly"
            : "";
  function reveal(value: string) {
    setView("Conversation");
    setHighlight(value);
    drawer.current?.close();
    requestAnimationFrame(() => source.current?.querySelector("mark")?.scrollIntoView({ block: "center" }));
  }
  function restore(version: number) {
    if (
      m.edit.draft &&
      !window.confirm(
        `Restore v${version} as a new draft? Your current version will stay in History.` +
          (m.edit.approval ? " This clears the current approval or request." : ""),
      )
    )
      return;
    save({ restore: version }, `Restored v${version} as an unsent draft`);
    setRestored(restored + 1);
    setView("Conversation");
    requestAnimationFrame(() => {
      const editor = thread.current?.querySelector<HTMLElement>(".editor");
      editor?.focus({ preventScroll: true });
      editor?.scrollIntoView({ block: "center" });
    });
  }
  function evidence(value: string) {
    const index = m.message.toLowerCase().indexOf(value.toLowerCase());
    return index < 0 ? (
      value
    ) : (
      <button
        className="evidence"
        title="Show in email"
        onClick={() => reveal(m.message.slice(index, index + value.length))}
      >
        {value}
      </button>
    );
  }
  const details = (
    <DealDetails
      closeInquiry={() => {
        drawer.current?.close();
        setClosing(true);
      }}
      m={m}
      assignment={assignment}
      save={save}
      evidence={evidence}
    />
  );
  const messages = threadMessages(m);
  const { contacts, replyAll } = threadRecipients(messages, m.creatorAddress, m.originalMailbox);
  const readLabel = m.unread ? "Mark read" : "Mark unread";
  const canReply = m.canCompose && !m.edit.draft && (m.actionId === "reply" || m.secondary.includes("reply"));
  async function copyHeaderValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      props.notify(`${label} copied`);
    } catch {
      props.notify(`Copy unavailable. Select ${value} to copy it manually.`);
    }
  }
  return (
    <>
      <article className="thread" ref={thread}>
        <div className="tools threadHeader" role="group" aria-label="Inquiry actions">
          <button
            className={props.table ? "plain" : "plain mobileOnly"}
            aria-label={props.table ? "Back to table" : "Back to inquiries"}
            title={props.table ? "Back to table" : "Back to inquiries"}
            onClick={back}
          >
            <ArrowLeft />
          </button>
          {confirming ? (
            <span role="status">{m.reason}</span>
          ) : mainLabel && (
            <Button size="sm" onClick={primary}>
              {m.destination === "draft" && <Reply />} {mainLabel}
            </Button>
          )}
          {canReply && m.canHandle && m.secondary.includes("reply") && (
            <button
              className="plain"
              aria-label="Reply"
              title="Reply"
              onClick={() => {
                setView("Conversation");
                composer.current?.();
              }}
            >
              <Reply /> <span>Reply</span>
            </button>
          )}
          {canReply && replyAll && (
            <button
              className="plain"
              aria-label="Reply all"
              title="Reply all"
              onClick={() => {
                setView("Conversation");
                composer.current?.(replyAll);
              }}
            >
              <ReplyAll /> <span>Reply all</span>
            </button>
          )}
          {m.status === "Closed" && m.canHandle && (
            <Button size="sm" onClick={() => save({ action: "reopen" }, "Inquiry reopened")}>
              {m.edit.duplicateOf ? "Unlink and reopen" : "Reopen"}
            </Button>
          )}
          {m.status === "Spam" && m.canHandle && (
            <Button size="sm" onClick={() => save({ junk: false }, "Returned from Spam")}>
              Not spam
            </Button>
          )}
          {m.canCompose && m.canRequest && m.edit.draft && !m.edit.approval && (
            <button
              className="plain"
              aria-label="Hand off draft"
              title="Hand off draft"
              onClick={() => {
                if (window.confirm("Transfer this draft? Only the new author can edit it. Sending still requires mailbox permission."))
                  save({ action: "handoff" }, "Draft transferred");
              }}
            >
              <ArrowRightLeft /> <span>Hand off draft</span>
            </button>
          )}
          {(mainLabel || (!active && m.canHandle)) && <span className="actionDivider" aria-hidden />}
          <button
            className="plain"
            aria-label={readLabel}
            title={readLabel}
            onClick={() => save({ read: m.unread })}
          >
            {m.unread ? <MailOpen /> : <Mail />} <span>{readLabel}</span>
          </button>
          {active && m.canHandle && m.mailbox && inquiryStatus(m) === "New" && !m.edit.draft && !deliveryPending(m.edit) && (
            <button
              className="plain"
              aria-label="No action needed"
              title="Close in Deal Desk and keep in All"
              onClick={() => save({ close: "No further action" }, "Closed · Find this conversation in All")}
            >
              <Archive /> <span>No action needed</span>
            </button>
          )}
          {active && m.canHandle && (
            <button
              className="plain"
              aria-label="Mark as spam"
              title="Mark as spam"
              onClick={() => save({ junk: true }, "Moved to Spam")}
            >
              <OctagonAlert /> <span>Mark as spam</span>
            </button>
          )}
          <button
            className="plain drawerOnly"
            aria-label="Inquiry details"
            title="Inquiry details"
            onClick={showDrawer}
          >
            <PanelRight /> <span>Inquiry details</span>
          </button>
        </div>
        <div className="inquiryTitle">
          <h2 tabIndex={-1}>{m.subject}</h2>
          <button
            className="plain inquiryNumber"
            aria-label={`Copy inquiry number #${m.number}`}
            title="Copy inquiry number"
            onClick={() => copyHeaderValue(`#${m.number}`, "Inquiry number")}
          >
            #{m.number}
          </button>
        </div>
        <dl className="inquiryContact">
          <div>
            <dt>Contact</dt>
            <dd>{m.contact}</dd>
          </div>
          <div>
            <dt>Brand</dt>
            <dd>{m.brand}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>
              <span>{m.address}</span>
              <button
                className="plain"
                aria-label="Copy sender address"
                title="Copy sender address"
                onClick={() => copyHeaderValue(m.address, "Sender address")}
              >
                <Copy />
              </button>
            </dd>
          </div>
        </dl>
        {related.length > 0 && (
          <div className="tools relatedInquiries">
            {related.map((row) => (
              <button className="plain" key={row.id} onClick={() => props.openRecord(row)}>
                {m.edit.duplicateOf ? "Original" : "Duplicate"} #{row.number}
              </button>
            ))}
          </div>
        )}
        {closing && (
          <dialog
            className="workflowDialog"
            ref={(node) => {
              if (node && !node.open) node.showModal();
            }}
            onClose={() => setClosing(false)}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save(
                  {
                    close: reason,
                    discardWork: !!m.edit.draft,
                    duplicateOf: reason === "Duplicate" ? selected?.id : undefined,
                  },
                  "Closed #" + m.number + " · Find in All → Filter inquiries → Closed",
                );
                setClosing(false);
              }}
            >
              <h3>
                Close #{m.number} · {m.subject}
              </h3>
              <label>
                Reason
                <Select value={reason} onChange={(e) => setReason(e.target.value as Closure)}>
                  {reasons
                    .filter(
                      (r) =>
                        r !== "Duplicate" ||
                        (!m.edit.duplicates?.length && candidates.length > 0),
                    )
                    .map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                </Select>
              </label>
              {reason === "Duplicate" && (
                <label>
                  Original inquiry
                  <Select required value={original} onChange={(e) => setOriginal(e.target.value)}>
                    <option value="">Select by number or subject</option>
                    {candidates.map((row) => (
                      <option key={row.id} value={row.id}>
                        #{row.number} · {row.subject} · {row.brand}
                      </option>
                    ))}
                  </Select>
                  {selected && (
                    <small>
                      Link to #{selected.number} for {selected.creator}. Both histories stay separate.
                    </small>
                  )}
                </label>
              )}
              {m.edit.draft && (
                <label>
                  <input type="checkbox" required /> End any approval and discard the current draft. Earlier
                  versions stay in History.
                </label>
              )}
              <div className="tools">
                <Button size="sm" type="submit">
                  Close inquiry
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setClosing(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </dialog>
        )}
        <Tabs
          label="Inquiry views"
          items={["Conversation", "Notes", "History"] as const}
          value={view}
          onChange={(next) => {
            if (next !== "Conversation") save({ action: "checkpoint" });
            setView(next);
          }}
        >
          {view === "History" && (
            <>
              <ConversationHistory m={m} restore={restore} />
            </>
          )}
          <div hidden={view !== "Notes"}>
            <InternalNotes key={m.creatorId} m={m} add={(note) => save({ note }, "Internal note added")} />
          </div>
          <div hidden={view !== "Conversation"} className="conversationBody">
            {["revise", "wait_creator", "wait_manager", "resolve_review", "review_delivery", "review_outcome"].includes(
              m.actionId,
            ) && <p className="assignmentHint">{m.reason}</p>}
            <ol className="threadMessages" aria-label="Conversation messages">
              {messages.map((message) => (
                <EmailMessage
                  key={message.id}
                  message={message}
                  subject={m.subject}
                  source={message.id === m.id ? source : undefined}
                  highlight={message.id === m.id ? highlight : undefined}
                />
              ))}
            </ol>
            {m.actionId === "review_changes" && (
              <div className="changeReview" tabIndex={-1}>
                <p>{m.reason}</p>
                <Button
                  size="sm"
                  onClick={() =>
                    save({ action: "acknowledge" }, "Changes reviewed")
                  }
                >
                  Mark reviewed
                </Button>
              </div>
            )}
            {active && m.canHandle && m.risk && !m.flagged && !confirming && (
              <div className="tools">
                <span>
                  Warning cleared by {m.edit.riskReviewedBy} · {evidence(m.risk)}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    if (
                      m.edit.draft &&
                      !window.confirm(
                        "Reopen this warning? The draft stays in this thread. Any approval or approval request will be cleared.",
                      )
                    )
                      return;
                    save({ riskReviewedBy: undefined }, "Warning reopened · Replies blocked");
                  }}
                >
                  Reopen warning
                </Button>
              </div>
            )}
            {active && m.canHandle && m.flagged ? (
              <div className="risk">
                <h3 tabIndex={-1}>
                  <TriangleAlert /> Check the sender
                </h3>
                <p>Replies blocked. Verify the sender outside this thread before clearing this warning.</p>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (
                      !window.confirm(
                        "Have you independently checked this request? Clearing the warning allows replies. Deal Desk has not verified the sender.",
                      )
                    )
                      return;
                    save({ riskReviewedBy: props.identity }, "Warning cleared · Replies enabled");
                  }}
                >
                  Clear warning
                </Button>
              </div>
            ) : !active || m.flagged ? null : !m.creatorId ? (
              <p className="assignmentHint">
                Assign a creator in Inquiry details to draft a reply.
              </p>
            ) : (
              (m.canCompose || m.canReview) && (
                <ReplyComposer
                  ref={composer}
                  contacts={contacts}
                  key={m.creatorId + "-" + restored}
                  m={m}
                  save={save}
                  onSent={props.onSent}
                />
              )
            )}
          </div>
        </Tabs>
      </article>
      {!drawerOpen && (
        <aside className="dealDetails" aria-label="Inquiry details">
          {details}
        </aside>
      )}
      <dialog
        ref={drawer}
        className="dealDetails"
        aria-label="Inquiry details"
        onClose={() => setDrawerOpen(false)}
      >
        <button className="plain" aria-label="Close" onClick={() => drawer.current?.close()}>
          <X />
        </button>
        {drawerOpen && details}
      </dialog>
    </>
  );
}
