import { draft, retryAnalysis } from "../services/workspace";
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
  Check,
  RefreshCw,
  Copy,
  TriangleAlert,
  Paperclip,
  ArrowRight,
  CalendarDays,
  Film,
  Megaphone,
  Lock,
  Clock,
} from "lucide-react";
import { Avatar, Badge, Button } from "../components/ui";
import { type Mail, type Edit, tones, strategies, money } from "./model";

type Props = {
  m: Mail;
  save: (patch: Edit, notice?: string, advance?: boolean) => void;
  back: () => void;
  defaultTone: string;
  notify: (message: string) => void;
  history: Mail[];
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

function Composer({ m, save, defaultTone, notify }: Props) {
  const { edit } = m;
  const strategy = edit.strategy ?? m.suggestedStrategy;
  const tone = edit.tone ?? "Creator default";
  const generate = (s: string, t: string, alt = false) =>
    draft(m, s, t === "Creator default" ? defaultTone : t, alt);
  const value =
    edit.draft ?? (m.status === "Approved" ? m.approvedReply : generate(strategy, tone));
  function regenerate(s: string, t: string) {
    const next = generate(s, t);
    const text = next === value ? generate(s, t, true) : next;
    if (
      edit.manual &&
      value !== text &&
      !window.confirm("Replace your edits with a new suggestion? You can restore your last edit.")
    )
      return;
    save(
      {
        strategy: s,
        tone: t,
        draft: text,
        manual: false,
        previous: edit.manual ? { draft: value, strategy, tone } : edit.previous,
      },
      "Draft regenerated locally",
    );
  }
  if (m.status === "Approved")
    return (
      <section className="reply">
        <h3>
          <Check /> Approved · Not sent
        </h3>
        <p className="prose">{value}</p>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => save({ status: "Priority", draft: value }, "Draft reopened", true)}
        >
          Reopen draft
        </Button>
      </section>
    );
  return (
    <section className="reply">
      <div className="line">
        <h3>
          <Sparkles /> Reply draft
        </h3>
        <small role="status">
          {edit.draft !== undefined ? "Saved this session" : "Auto-saves this session"}
        </small>
      </div>
      <div className="who">
        Reply as <Avatar name={m.creator} />
        <b>{m.creator}</b>
      </div>
      <div className="choices">
        <label>
          Strategy{" "}
          <select value={strategy} onChange={(e) => regenerate(e.target.value, tone)}>
            {strategies.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Tone{" "}
          <select value={tone} onChange={(e) => regenerate(strategy, e.target.value)}>
            {tones.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <textarea
        aria-label="Reply draft"
        rows={8}
        value={value}
        onChange={(e) => save({ draft: e.target.value, manual: true, previous: undefined })}
      />
      {edit.previous !== undefined && (
        <button
          className="plain"
          onClick={() => save({ ...edit.previous, manual: true, previous: undefined })}
        >
          Restore last edit
        </button>
      )}
      <div className="tools">
        <button className="plain" onClick={() => regenerate(strategy, tone)}>
          <RefreshCw /> Regenerate
        </button>
        <button
          className="plain"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              notify("Copied");
            } catch {
              notify("Copy unavailable. Select the draft and copy manually.");
            }
          }}
        >
          <Copy /> Copy
        </button>
        <Button
          size="sm"
          disabled={!value.trim()}
          onClick={() =>
            save(
              { draft: value, status: "Approved", read: true },
              "Approved · Not sent · Nothing sent",
              true,
            )
          }
        >
          Approve reply <ArrowRight />
        </Button>
      </div>
    </section>
  );
}
export function Conversation(props: Props) {
  const { m, back, save, history } = props;
  const [highlight, setHighlight] = useState("");
  const [closed, setClosed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const source = useRef<HTMLParagraphElement>(null);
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
    source.current?.scrollIntoView({ block: "center" });
  }
  const terms = [
    { icon: Film, name: "Deliverables", value: m.work },
    { icon: CalendarDays, name: "Publish by", value: m.date },
    { icon: Megaphone, name: "Usage rights", value: m.rights },
    { icon: Lock, name: "Exclusivity", value: m.exclusive },
    { icon: Clock, name: "Payment terms", value: m.payment },
  ];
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
  const openTerms = m.missing.filter((term) => term !== "budget");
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
          {m.amount > 0 && (
            <p>
              <Badge variant={m.low ? "warning" : "success"}>
                {m.low ? "Below" : "Meets"} {money(m.minimum)} creator minimum
              </Badge>
            </p>
          )}
          <section className="advice">
            <h4>Recommended next step</h4>
            <p>{m.recommendation}</p>
          </section>
          <section>
            <h4>Deal terms</h4>
            {terms
              .filter((term) => term.value)
              .map(({ icon: Icon, name, value }) => (
                <div className="term" key={name}>
                  <Icon />
                  <div>
                    <small>{name}</small>
                    {value && evidence(value)}
                  </div>
                </div>
              ))}
            {openTerms.length > 0 && (
              <div className="openTerms">
                <h4 className="warn">
                  <TriangleAlert /> To confirm
                </h4>
                <p>{new Intl.ListFormat("en").format(openTerms)}.</p>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
  const offset = m.message.indexOf(highlight);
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
        <div className="byline">
          <Avatar warm name={m.sender} />
          <div>
            <b>{m.sender}</b> · {m.brand}
            <small>{m.address}</small>
            <small>To {m.creator}</small>
          </div>
          <small>
            {m.received.toLocaleString("en-US", {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: "UTC",
            })}{" "}
            UTC
          </small>
        </div>
        <div className="prose">
          {m.greeting}
          <p ref={source}>
            {highlight && offset >= 0 ? (
              <>
                {m.message.slice(0, offset)}
                <mark>{highlight}</mark>
                {m.message.slice(offset + highlight.length)}
              </>
            ) : (
              m.message
            )}
          </p>
          {m.signature}
        </div>
        {m.attachment && (
          <a
            className="plain"
            download={m.attachment}
            href={"data:text/plain;charset=utf-8," + encodeURIComponent(m.brief!)}
          >
            <Paperclip />
            {m.attachment}
          </a>
        )}
        {(m.history?.length || history.length > 0) && (
          <details className="history">
            <summary>
              Earlier messages with {m.brand} ({(m.history?.length ?? 0) + history.length})
            </summary>
            {m.history?.map((entry) => {
              const [name, ...parts] = entry.split(" · ");
              return (
                <div key={entry}>
                  <b>{name}</b>
                  <p>{parts.join(" · ")}</p>
                </div>
              );
            })}
            {history.map((prior) => (
              <div key={prior.id}>
                <b>{prior.sender}</b>
                <small>
                  {prior.subject} · {prior.time}
                </small>
                <p>{prior.message}</p>
              </div>
            ))}
          </details>
        )}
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
        ) : (
          <Composer {...props} />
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
