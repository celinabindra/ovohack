import { MailboxAction } from "./MailboxAction";
import { TermHistory } from "./CommercialTerms";
import { DealDetails, type Assignment } from "./DealDetails";
import { EmailMessage, threadMessages } from "./EmailMessage";
import { ReplyComposer } from "./ReplyComposer";
import { ConversationHistory, InternalNotes } from "./ConversationHistory";
import { MenuButton } from "./MenuButton";
import { useState, useRef } from "react";
import { StarButton } from "./StarButton";
import { Ellipsis, ArrowLeft, PanelRight, Reply, TriangleAlert, X } from "lucide-react";
import { Button, Select, Tabs } from "../components/ui";
import {
  deliveryPending,
  inquiryStatus,
  replyStatus,
  reasons,
  type Closure,
  type Inquiry,
  type Edit,
} from "./model";

type Props = {
  m: Inquiry;
  records: Inquiry[];
  duplicate: () => void;
  openRecord: (record: Inquiry) => void;
  resolveReview: () => void;
  identity: string;
  table: boolean;
  retry: () => void;
  save: (patch: Edit, notice?: string) => boolean | void;
  back: () => void;
  defaultTone: string;
  notify: (message: string) => void;
  assignment?: Assignment;
};

export function Conversation(props: Props) {
  const { m, back, save, assignment } = props;
  const [view, setView] = useState<"Conversation" | "Notes" | "History">("Conversation");
  const composer = useRef<() => void>(null);
  const [restored, setRestored] = useState(0);
  const thread = useRef<HTMLElement>(null);
  const [highlight, setHighlight] = useState("");
  const [closed, setClosed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const source = useRef<HTMLLIElement>(null);
  function showDrawer() {
    setDrawerOpen(true);
    drawer.current?.showModal();
  }
  function showField(label: "Creator for this inquiry" | "Deal stage") {
    if (window.matchMedia("(max-width: 1299px)").matches) showDrawer();
    else setClosed(false);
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
      !["Closed", "Junk"].includes(row.status),
  );
  const selected = candidates.find((row) => row.id === original);
  const active = !["Junk", "Closed"].includes(m.status);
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
  return (
    <>
      <article className="thread" ref={thread}>
        <div className="tools threadHeader">
          <button
            className={props.table ? "plain" : "plain mobileOnly"}
            aria-label={props.table ? "Back to table" : "Back to inquiries"}
            title={props.table ? "Back to table" : "Back to inquiries"}
            onClick={back}
          >
            <ArrowLeft />
          </button>
          <span className="inquiryIdentity">
            <span>#{m.number}</span>
            <StarButton m={m} save={save} />
          </span>
          {mainLabel && (
            <Button size="sm" onClick={primary}>
              {m.destination === "draft" && <Reply />} {mainLabel}
            </Button>
          )}
          {m.status === "Closed" && m.canHandle && (
            <Button size="sm" onClick={() => save({ action: "reopen" }, "Inquiry reopened")}>
              {m.edit.duplicateOf ? "Unlink and reopen" : "Reopen"}
            </Button>
          )}
          {m.status === "Junk" && m.canHandle && (
            <Button size="sm" onClick={() => save({ junk: false }, "Returned from Junk")}>
              Return to inbox
            </Button>
          )}
          <MenuButton icon={<Ellipsis />} label="More actions">
            {active && m.canHandle && (
              <>
                {deliveryPending(m.edit) ? (
                  <button disabled>Close inquiry · Delivery pending</button>
                ) : (
                  (!m.edit.draft || m.canCompose || m.flagged) && (
                    <button onClick={() => setClosing(true)}>Close inquiry</button>
                  )
                )}
                {!m.flagged && (
                  <button onClick={() => save({ junk: true }, "Moved to Junk")}>Mark as junk</button>
                )}
                {!m.integrated && m.creatorId && <button onClick={props.duplicate}>Create demo copy</button>}
              </>
            )}
            {!m.integrated && m.canHandle && (
              <button
                onClick={() => {
                  const message = window.prompt("Simulate an incoming message from " + m.sender)?.trim();
                  if (message)
                    save(
                      {
                        inbound: {
                          message,
                          id: crypto.randomUUID(),
                          sentAt: new Date().toISOString(),
                          risk: /upfront payment|processing fee|pay first/i.exec(message)?.[0],
                        },
                      },
                      "New message received",
                    );
                }}
              >
                Simulate incoming mail
              </button>
            )}
            {m.canCompose && m.canRequest && m.edit.draft && !m.edit.approval && (
              <button
                onClick={() => {
                  if (window.confirm("Transfer this draft? Only the new author can edit and send it."))
                    save({ action: "handoff" }, "Draft transferred");
                }}
              >
                Hand off draft
              </button>
            )}
            {m.canHandle && m.canCompose && m.secondary.includes("reply") && (
              <button onClick={() => {
                setView("Conversation");
                requestAnimationFrame(() => composer.current?.());
              }}>Reply</button>
            )}
            <button onClick={() => save({ read: m.unread })}>{m.unread ? "Mark read" : "Mark unread"}</button>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(m.address);
                  props.notify("Sender address copied");
                } catch {
                  props.notify("Copy unavailable. Open recipient details to select the From address.");
                }
              }}
            >
              Copy sender address
            </button>
          </MenuButton>
          <button
            className="plain wideOnly"
            aria-label="Toggle inquiry details"
            title={closed ? "Show inquiry details" : "Hide inquiry details"}
            aria-expanded={!closed}
            onClick={() => setClosed(!closed)}
          >
            <PanelRight />
          </button>
          <button
            className="plain drawerOnly"
            aria-label="Inquiry details"
            title="Inquiry details"
            onClick={showDrawer}
          >
            <PanelRight /> <span>Inquiry details</span>
          </button>
        </div>
        <h2 tabIndex={-1}>{m.subject}</h2>
        <div className="inquiryContext">
          <strong>
            {inquiryStatus(m)}
            {m.status === "Junk" && " · Junk"}
            {m.flagged && " · Sender flagged"}
            {replyStatus(m) && " · " + replyStatus(m)}
            {m.edit.stage && " · " + m.edit.stage}
          </strong>
          <span>{m.reason}</span>
          {related.map((row) => (
            <button className="plain" key={row.id} onClick={() => props.openRecord(row)}>
              {m.edit.duplicateOf ? "Original" : "Duplicate"} #{row.number}
            </button>
          ))}
        </div>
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
              <TermHistory m={m} save={save} />
              <ConversationHistory m={m} restore={restore} />
            </>
          )}
          <div hidden={view !== "Notes"}>
            <InternalNotes key={m.creatorId} m={m} add={(note) => save({ note }, "Internal note added")} />
          </div>
          <div hidden={view !== "Conversation"} className="conversationBody">
            {m.delivery && <MailboxAction key={m.id} m={m} />}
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
                    save({ action: "acknowledge" }, "Changes reviewed · Fresh approval required for drafts")
                  }
                >
                  Mark reviewed
                </Button>
              </div>
            )}
            {active && m.canHandle && m.risk && !m.flagged && (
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
            {active && m.canHandle && m.analysisState === "failed" && (
              <div className="risk" role="status">
                {m.edit.retry === "pending" ? (
                  "Analyzing sample…"
                ) : (
                  <>
                    Analysis failed. <Button onClick={props.retry}>Retry analysis</Button>
                  </>
                )}
              </div>
            )}
            {active && m.canHandle && m.flagged ? (
              <div className="risk">
                <h3 tabIndex={-1}>
                  <TriangleAlert /> Suspicious payment request
                </h3>
                <p>Replies blocked. Verify the sender outside this thread before clearing this warning.</p>
                <div className="tools">
                  <>
                    <Button variant="secondary" onClick={() => save({ junk: true }, "Moved to Junk")}>
                      Mark as junk
                    </Button>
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
                  </>
                </div>
              </div>
            ) : !active || m.flagged ? null : !m.creatorId ? (
              <p className="assignmentHint">
                Assign a creator in Inquiry details to reply from their address.
              </p>
            ) : (
              (m.canCompose || m.canReview) && (
                <ReplyComposer
                  ref={composer}
                  key={m.creatorId + "-" + restored}
                  m={m}
                  save={save}
                  defaultTone={props.defaultTone}
                />
              )
            )}
          </div>
        </Tabs>
      </article>
      {!closed && !drawerOpen && (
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
