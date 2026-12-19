import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Search,
  Sparkles,
  Users,
  CalendarDays,
  Wallet,
  Film,
  Megaphone,
  AlertTriangle,
  Inbox,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { HeaderActions } from "./components/layout/AppHeader";
import { Avatar, Badge, Button, Input, Select, Tabs } from "./components/ui";

const tabs = ["Priority", "All", "Needs review", "Approved", "Junk"] as const;
type Tab = (typeof tabs)[number];
const ava = "Ava Chen",
  leo = "Leo Park";
const samples = [
  {
    brand: "Northline",
    sender: "Mia Ellis",
    subject: "Summer campaign partnership",
    creator: ava,
    time: "2m",
    color: "#234c3d",
    fee: "$4,500",
    work: "2 Instagram Reels",
    date: "June 12",
    rights: "Paid ads",
    status: "Priority",
    message:
      "We love your recent travel series and would love to partner with you on our summer launch. We’re offering $4,500 for 2 Instagram Reels, with the first going live on June 12. We’d also like to use the content in paid ads.",
    reply:
      "Thanks for thinking of me for the summer launch! How long would the paid usage run, and is there a separate budget for it? I’ll check the June 12 date.",
  },
  {
    brand: "Forma",
    sender: "Theo Lin",
    subject: "Studio tour collaboration",
    creator: leo,
    time: "14m",
    color: "#f26839",
    fee: "$2,800",
    work: "1 YouTube video",
    date: "June 16",
    rights: "Organic only",
    status: "Priority",
    message:
      "We’re looking for 1 YouTube video about your studio setup by June 16. Our budget is $2,800. Organic only. Does this interest you?",
    reply:
      "Thanks for reaching out. Could you share the brief and expected revision rounds before I confirm the timing?",
  },
  {
    brand: "Orbit Audio",
    sender: "Liv Diaz",
    subject: "Headphone launch",
    creator: ava,
    time: "32m",
    color: "#694cd0",
    fee: "Missing",
    work: "1 short video",
    date: "Missing",
    rights: "Missing",
    status: "Priority",
    message: "Would you be interested in making 1 short video featuring our new headphones?",
    reply: "I’d love to hear more. Could you share the budget, timeline and usage rights?",
  },
  {
    brand: "Moss Supply",
    sender: "Cal Bell",
    subject: "Paid ambassador invitation",
    creator: ava,
    time: "1h",
    color: "#98642c",
    fee: "$3,000",
    work: "Missing",
    date: "Missing",
    rights: "Missing",
    status: "Needs review",
    message:
      "We have a $3,000 ambassador offer. Please pay a shipping deposit before receiving your brief.",
    reply: "Could you provide an official campaign brief? I don’t pay fees to receive a brief.",
  },
  {
    brand: "Paperwave",
    sender: "Sam Dean",
    subject: "Design series follow-up",
    creator: leo,
    time: "2h",
    color: "#1e6cba",
    fee: "$1,600",
    work: "1 tutorial",
    date: "June 22",
    rights: "Missing",
    status: "Approved",
    message: "Can you do 1 tutorial on June 22 for $1,600?",
    reply: "Thanks for the details. Could you clarify your usage requirements?",
  },
  {
    brand: "Reach Club",
    sender: "Alex Fox",
    subject: "Grow followers overnight",
    creator: ava,
    time: "3h",
    color: "#696e81",
    fee: "Missing",
    work: "Missing",
    date: "Missing",
    rights: "Missing",
    status: "Junk",
    message: "Buy a follower bundle today for instant growth.",
    reply: "",
  },
] as const;
type Edits = Record<string, { draft: string; status: Exclude<Tab, "All"> }>;
const key = "dealdesk.edits.v1";

export default function Workspace({ preview = false }: { preview?: boolean }) {
  const [params] = useSearchParams();
  const solo = params.get("role") === "creator";
  const [creator, setCreator] = useState(solo ? ava : "All creators");
  const [tab, setTab] = useState<Tab>("Priority");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [edits, setEdits] = useState<Edits>(() =>
    preview ? {} : JSON.parse(localStorage.getItem(key) ?? "{}"),
  );
  const items = samples
    .filter(
      (m) =>
        (creator === "All creators" || m.creator === creator) &&
        [m.creator, m.brand, m.subject, m.sender]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .map((m) => {
      const formal = m.status !== "Approved" && params.get("tone") === "Formal";
      const draft =
        (formal ? "Dear " + m.sender : "Hi " + m.sender.split(" ")[0]) +
        ",\n\n" +
        m.reply +
        "\n\n" +
        (formal ? "Kind regards" : "Best") +
        ",\n" +
        m.creator;
      return { ...m, ...(edits[m.brand] ?? { draft, status: m.status }) };
    });
  const forTab = (name: Tab) => items.filter((m) => name === "All" || m.status === name);
  const list = forTab(tab);
  const mail = list.find((m) => m.brand === selected) ?? list[0];

  function resetSelection() {
    setSelected("");
    setReading(false);
    setNotice("");
  }
  function save(status: Edits[string]["status"], draft = mail.draft) {
    const next = { ...edits, [mail.brand]: { draft, status } };
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      if (status === mail.status) setEdits(next);
      setNotice("Storage unavailable. Changes could not be saved.");
      return;
    }
    setEdits(next);
    if (status === mail.status) {
      setNotice("Saved locally");
      return;
    }
    const index = list.indexOf(mail);
    const following = list[index + 1] ?? list[index - 1];
    setSelected(following?.brand ?? "");
    if (!following) setReading(false);
    setNotice(status === "Approved" ? "Approved locally · Nothing sent" : "Moved to " + status);
  }

  return (
    <div className={"workspace" + (reading ? " reading" : "")}>
      <HeaderActions preview={preview}>
        <strong className="inbox-title">
          <Inbox /> Inbox
        </strong>
        <Input
          className="search"
          icon={<Search />}
          type="search"
          placeholder="Search inbox"
          label="Search inbox"
          value={search}
          onChange={(e) => {
            resetSelection();
            setSearch(e.target.value);
          }}
        />
        <Badge variant="info" className="demo">
          Demo workspace
        </Badge>
        <Link to="/login" aria-label="Switch demo profile">
          <Avatar name={solo ? ava : "Talent Manager"} />
        </Link>
      </HeaderActions>
      <Tabs
        label="Inbox views"
        items={tabs}
        value={tab}
        count={(t) => forTab(t).length}
        onChange={(t) => {
          resetSelection();
          setTab(t);
        }}
        actions={
          !solo && (
            <Select
              icon={<Users />}
              label="Filter by creator"
              value={creator}
              onChange={(e) => {
                resetSelection();
                setCreator(e.target.value);
              }}
            >
              {["All creators", ava, leo].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )
        }
      >
        <div className="panes">
          <aside>
            {list.map((m) => (
              <button
                className="mail"
                key={m.brand}
                aria-pressed={mail === m}
                onClick={() => {
                  setSelected(m.brand);
                  setReading(true);
                  setNotice("");
                }}
              >
                <Avatar name={m.brand} color={m.color} />
                <span>
                  <strong>{m.brand}</strong>
                  <time>{m.time}</time>
                  <span className="subject">{m.subject}</span>
                  <small>
                    {m.creator} · {m.fee === "Missing" ? "Budget missing" : m.fee}
                  </small>
                </span>
              </button>
            ))}
            {!list.length && <p className="empty">No emails in this view.</p>}
          </aside>
          {mail && (
            <div className="detail" key={mail.brand}>
              <article className="reader">
                <button className="back" onClick={() => setReading(false)}>
                  <ArrowLeft /> Conversations
                </button>
                <h2>{mail.subject}</h2>
                <div className="sender">
                  <Avatar name={mail.sender} warm />
                  <div>
                    <strong>{mail.sender}</strong> · {mail.brand}
                    <small>to {mail.creator}</small>
                  </div>
                </div>
                <p>Hi {mail.creator.split(" ")[0]},</p>
                <p>{mail.message}</p>
                <p>{mail.sender}</p>
              </article>
              <section className="intel">
                <h3>
                  <Sparkles /> Deal intelligence
                </h3>
                <Badge
                  className="classification"
                  variant={
                    mail.status === "Needs review"
                      ? "warning"
                      : mail.status === "Junk"
                        ? "neutral"
                        : "success"
                  }
                >
                  {mail.status === "Needs review"
                    ? "Verify sender"
                    : mail.status === "Junk"
                      ? "Junk"
                      : "Sponsorship"}
                </Badge>
                <dl>
                  {[
                    ["Offer", mail.fee, Wallet],
                    ["Deliverables", mail.work, Film],
                    ["Publish by", mail.date, CalendarDays],
                    ["Usage rights", mail.rights, Megaphone],
                  ].map(([name, value, Icon]) => (
                    <div key={String(name)}>
                      <dt>
                        <Icon />
                        {String(name)}
                      </dt>
                      <dd>{String(value)}</dd>
                    </div>
                  ))}
                </dl>
                {mail.status === "Priority" && (
                  <p>
                    {mail.rights === "Paid ads"
                      ? "Ask about ad duration and licensing fees."
                      : mail.fee === "Missing"
                        ? "Ask for budget and timeline."
                        : "Confirm the scope before committing."}
                  </p>
                )}
              </section>
              <section className="composer">
                {mail.status === "Needs review" ? (
                  <>
                    <h3>
                      <AlertTriangle /> Upfront payment requested
                    </h3>
                    <p>Verify the sender independently before replying.</p>
                    <Button variant="danger" onClick={() => save("Junk")}>
                      Mark as junk
                    </Button>{" "}
                    <Button variant="secondary" onClick={() => save("Priority")}>
                      Clear warning
                    </Button>
                  </>
                ) : mail.status === "Junk" ? (
                  <p>Filed as junk. No reply needed.</p>
                ) : (
                  <>
                    <h3>
                      {mail.status === "Approved" ? "Approved locally" : "Reply as " + mail.creator}
                    </h3>
                    <textarea
                      aria-label="Reply draft"
                      value={mail.draft}
                      readOnly={mail.status === "Approved"}
                      onChange={(e) => save("Priority", e.target.value)}
                    />
                    {mail.status === "Approved" ? (
                      <Button variant="secondary" onClick={() => save("Priority")}>
                        Reopen draft
                      </Button>
                    ) : (
                      <Button disabled={!mail.draft.trim()} onClick={() => save("Approved")}>
                        <Check /> Approve & next <ArrowRight />
                      </Button>
                    )}
                  </>
                )}
              </section>
            </div>
          )}
        </div>
      </Tabs>
      {notice && (
        <div className="notice" role="status">
          {notice}
          <Button
            variant="contrast"
            size="sm"
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            ×
          </Button>
        </div>
      )}
    </div>
  );
}
