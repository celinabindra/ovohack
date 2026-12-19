import { DealTerms } from "./DealTerms";
import { EmailMessage, threadMessages } from "./EmailMessage";
import { ReplyComposer } from "./ReplyComposer";
import { MenuButton } from "./MenuButton";
import { useState, useRef, useEffect } from "react";
import { Ellipsis, Star, Sparkles, ArrowLeft, PanelRight, TriangleAlert } from "lucide-react";
import { Badge, Button, Select } from "../components/ui";
import { type Mail, type Edit, type DealStage, stages, money } from "./model";

type Props = {
  m: Mail;
  solo: boolean;
  identity: string;
  retry: () => void;
  save: (patch: Edit, notice?: string) => void;
  back: () => void;
  defaultTone: string;
  notify: (message: string) => void;
  assignment?: {
    people: { id: string; name: string }[];
    assign: (person: { id: string; name: string }) => void;
  };
};

export function StarButton({ m, save }: Pick<Props, "m" | "save">) {
  return (
    <button
      className="plain"
      aria-label={(m.edit.star ? "Unstar " : "Star ") + m.brand}
      aria-pressed={!!m.edit.star}
      onClick={() => save({ star: !m.edit.star })}
    >
      <Star />
    </button>
  );
}

export function Conversation(props: Props) {
  const { m, back, save, assignment } = props;
  const [highlight, setHighlight] = useState("");
  const [closed, setClosed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [changingCreator, setChangingCreator] = useState(false);
  const assignmentForm = useRef<HTMLFormElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const source = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (changingCreator) assignmentForm.current?.querySelector("select")?.focus();
  }, [changingCreator]);
  function reveal(value: string) {
    setHighlight(value);
    drawer.current?.close();
    requestAnimationFrame(() =>
      source.current?.querySelector("mark")?.scrollIntoView({ block: "center" }),
    );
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
  const spam = m.kind === "Spam" || (m.status === "Junk" && !m.flagged);
  const insight = (
    <>
      {m.failed ? (
        <p>Deal terms unavailable until analysis succeeds.</p>
      ) : spam ? (
        <p>{m.recommendation}</p>
      ) : m.flagged && m.risk ? (
        <section>
          <h3>Risk evidence</h3>
          <p>The sender requests an upfront payment ({evidence(m.risk)}).</p>
        </section>
      ) : (
        <>
          <div className="amount">{m.fee ? evidence(m.fee) : "Ask for budget"}</div>
          {m.fee && <small>Proposed compensation</small>}
          {m.amount > 0 && m.minimum !== undefined && (
            <p>
              <Badge variant={m.low ? "warning" : "success"}>
                {m.low ? "Below" : "Meets"} {money(m.minimum)} creator minimum
              </Badge>
            </p>
          )}
          {m.creatorId && m.amount > 0 && (
            <div className="preference">
              <span>Deal stage</span>
              <Select
                label="Deal stage"
                value={m.edit.stage ?? stages[0]}
                onChange={(e) => save({ stage: e.target.value as DealStage })}
              >
                {stages.map((stage) => (
                  <option key={stage}>{stage}</option>
                ))}
              </Select>
            </div>
          )}
          {m.recommendation && (
            <section className="advice">
              <h4>Recommended next step</h4>
              <p>{m.recommendation}</p>
            </section>
          )}
          <DealTerms m={m} evidence={evidence} />
        </>
      )}
    </>
  );
  const messages = threadMessages(m);
  return (
    <>
      <article className="thread">
        <div className="tools">
          <button className="plain mobileOnly" aria-label="Back to conversations" onClick={back}>
            <ArrowLeft />
          </button>
          <Badge variant={m.flagged ? "danger" : "info"}>{m.kind}</Badge>
          <StarButton m={m} save={save} />
          <MenuButton icon={<Ellipsis />} label="More actions">
            <button onClick={() => save({ read: m.unread })}>
              {m.unread ? "Mark read" : "Mark unread"}
            </button>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(m.address);
                  props.notify("Sender address copied");
                } catch {
                  props.notify(
                    "Copy unavailable. Open recipient details to select the From address.",
                  );
                }
              }}
            >
              Copy sender address
            </button>
            {assignment && m.creatorId && !changingCreator && (
              <button onClick={() => setChangingCreator(true)}>Change creator</button>
            )}
          </MenuButton>
          <button
            className="plain wideOnly"
            aria-label="Toggle deal intelligence"
            aria-expanded={!closed}
            onClick={() => setClosed(!closed)}
          >
            <PanelRight />
          </button>
          <button
            className="plain drawerOnly"
            aria-label="Deal intelligence"
            onClick={() => {
              setDrawerOpen(true);
              drawer.current?.showModal();
            }}
          >
            <Sparkles /> <span>Deal intelligence</span>
          </button>
        </div>
        <h2>{m.subject}</h2>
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
        {m.risk && !m.flagged && (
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
                save(
                  { riskReviewedBy: undefined, approvedBy: undefined, status: "Needs review" },
                  "Warning reopened · Replies blocked",
                );
              }}
            >
              Reopen warning
            </Button>
          </div>
        )}
        {m.flagged ? (
          <div className="risk">
            <h3>
              <TriangleAlert /> Suspicious payment request
            </h3>
            <p>
              Replies blocked. Verify the sender outside this thread before clearing this warning.
            </p>
            <div className="tools">
              {m.status === "Junk" ? (
                <Button
                  variant="secondary"
                  onClick={() => save({ status: "Needs review" }, "Returned to Needs review")}
                >
                  Return to review
                </Button>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => save({ status: "Junk" }, "Moved to Junk")}
                  >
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
                      save(
                        {
                          riskReviewedBy: props.identity,
                          status: m.edit.sent?.length && !m.edit.draft ? "Sent" : "Priority",
                        },
                        "Warning cleared · Replies enabled",
                      );
                    }}
                  >
                    Clear warning
                  </Button>
                </>
              )}
            </div>
          </div>
        ) : m.failed ? (
          <div className="risk" role="status">
            {m.edit.retry === "pending" ? (
              "Analyzing sample…"
            ) : (
              <>
                Analysis failed. <Button onClick={props.retry}>Retry analysis</Button>
              </>
            )}
          </div>
        ) : spam ? (
          <p>Classified as junk. Replies disabled.</p>
        ) : !m.creatorId || changingCreator ? (
          assignment && (
            <form
              ref={assignmentForm}
              className="reply"
              onSubmit={(event) => {
                event.preventDefault();
                const id = new FormData(event.currentTarget).get("creator");
                const person = assignment.people.find((p) => p.id === id);
                if (!person || person.id === m.creatorId) return;
                if (
                  changingCreator &&
                  !window.confirm(
                    `Move this conversation from ${m.creator} to ${person.name}? This clears the previous creator’s draft, approval and deal stage.`,
                  )
                )
                  return;
                assignment.assign(person);
                setChangingCreator(false);
              }}
            >
              <h3>{changingCreator ? "Change creator" : "Who should reply?"}</h3>
              <p>Assign a creator to use their Playbook and reply from their address.</p>
              <div className="tools">
                <Select label="Creator for this inquiry" name="creator" required defaultValue="">
                  <option value="" disabled>
                    Select creator
                  </option>
                  {assignment.people
                    .filter((person) => person.id !== m.creatorId)
                    .map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name}
                      </option>
                    ))}
                </Select>
                <Button size="sm" type="submit">
                  Assign creator
                </Button>
                {changingCreator && (
                  <Button size="sm" variant="secondary" onClick={() => setChangingCreator(false)}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          )
        ) : (
          <ReplyComposer m={m} solo={props.solo} save={save} defaultTone={props.defaultTone} />
        )}
      </article>
      {!closed && !drawerOpen && (
        <aside className="analysisPanel">
          <h3>
            <Sparkles /> Deal intelligence
          </h3>
          {insight}
        </aside>
      )}
      <dialog ref={drawer} className="analysisPanel" onClose={() => setDrawerOpen(false)}>
        <button className="plain" onClick={() => drawer.current?.close()}>
          Close
        </button>
        <h3>Deal intelligence</h3>
        {drawerOpen && insight}
      </dialog>
    </>
  );
}
