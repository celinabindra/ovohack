import { DealTerms } from "./DealTerms";
import { EmailMessage, threadMessages } from "./EmailMessage";
import { ReplyComposer } from "./ReplyComposer";
import { retryAnalysis } from "../services/workspace";
import { MenuButton } from "./MenuButton";
import { useState, useRef, useEffect, useEffectEvent } from "react";
import {
  Ellipsis,
  Archive,
  ArchiveRestore,
  Star,
  Sparkles,
  ArrowLeft,
  PanelRight,
  TriangleAlert,
} from "lucide-react";
import { Badge, Button, Select } from "../components/ui";
import { type Mail, type Edit, type DealStage, stages, money } from "./model";

type Props = {
  m: Mail;
  save: (patch: Edit, notice?: string, advance?: boolean) => void;
  back: () => void;
  defaultTone: string;
  notify: (message: string) => void;
  assignment?: {
    people: { id: string; name: string }[];
    assign: (id: string) => void;
  };
};

export function ConversationActions({ m, save }: Pick<Props, "m" | "save">) {
  return (
    <>
      <button
        className="plain"
        aria-label={(m.edit.star ? "Unstar " : "Star ") + m.brand}
        aria-pressed={!!m.edit.star}
        onClick={() => save({ star: !m.edit.star })}
      >
        <Star />
      </button>
      <button
        className="plain"
        aria-label={(m.edit.archived ? "Restore " : "Archive ") + m.brand}
        title={m.edit.archived ? "Restore" : "Archive"}
        onClick={() =>
          save({ archived: !m.edit.archived }, m.edit.archived ? "Restored" : "Archived", true)
        }
      >
        {m.edit.archived ? <ArchiveRestore /> : <Archive />}
      </button>
    </>
  );
}

export function Conversation(props: Props) {
  const { m, back, save, assignment } = props;
  const [highlight, setHighlight] = useState("");
  const [closed, setClosed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const source = useRef<HTMLLIElement>(null);
  const [pending, setPending] = useState(false);
  const retry = useEffectEvent((result: Edit) => {
    setPending(false);
    save(result, "Analysis ready", true);
  });
  useEffect(() => {
    if (pending) return retryAnalysis((result) => retry(result));
  }, [pending]);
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
  const spam = m.kind === "Spam" || (m.status === "Junk" && !m.risk);
  const insight = (
    <>
      {m.failed ? (
        <p>Deal terms unavailable until analysis succeeds.</p>
      ) : spam ? (
        <p>{m.recommendation}</p>
      ) : m.risk ? (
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
          {m.creatorId && m.amount > 0 && !m.edit.archived && (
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
          <Badge variant={m.risk ? "danger" : "info"}>{m.kind}</Badge>
          <ConversationActions m={m} save={save} />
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
                  props.notify("Copy unavailable. Select the address manually.");
                }
              }}
            >
              Copy sender address
            </button>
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
        {m.risk ? (
          <div className="risk">
            <h3>
              <TriangleAlert /> Suspicious payment request
            </h3>
            <p>Approval blocked. Verify the sender outside this thread.</p>
            <Button
              variant="secondary"
              onClick={() =>
                save(
                  { status: m.status === "Junk" ? "Needs review" : "Junk" },
                  "Review status updated",
                  true,
                )
              }
            >
              {m.status === "Junk" ? "Return to review" : "Mark as junk"}
            </Button>
          </div>
        ) : m.failed ? (
          <div className="risk" role="status">
            {pending ? (
              "Analyzing sample…"
            ) : (
              <>
                Analysis failed. <Button onClick={() => setPending(true)}>Retry analysis</Button>
              </>
            )}
          </div>
        ) : spam ? (
          <p>Classified as junk. Replies disabled.</p>
        ) : !m.creatorId ? (
          assignment && (
            <form
              className="reply"
              onSubmit={(event) => {
                event.preventDefault();
                const id = new FormData(event.currentTarget).get("creator");
                if (typeof id === "string" && id) assignment.assign(id);
              }}
            >
              <h3>Who should reply?</h3>
              <p>Assign a creator to use their Playbook and reply from their address.</p>
              <div className="tools">
                <Select label="Creator for this inquiry" name="creator" required defaultValue="">
                  <option value="" disabled>
                    Select creator
                  </option>
                  {assignment.people.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </Select>
                <Button size="sm" type="submit">
                  Assign creator
                </Button>
              </div>
            </form>
          )
        ) : (
          <ReplyComposer m={m} save={save} defaultTone={props.defaultTone} />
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
