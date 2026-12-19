import {
  inbox,
  workspaceUser,
  useWorkspaceData,
  saveEdit,
  saveCreator,
  setTone,
  setEnabled,
} from "./services/workspace";
import { useState, useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Search,
  Users,
  Inbox,
  Settings,
  BookOpen,
  Bell,
  PanelLeft,
  Menu,
  ChevronDown,
  ArrowUpDown,
  ListFilter,
  CheckCircle2,
} from "lucide-react";
import { HeaderActions } from "./components/layout/AppHeader";
import { Button, Avatar, Badge, Input, Select, Tabs } from "./components/ui";
import { RecordWorkspace } from "./components/layout/RecordWorkspace";
import { MenuButton } from "./inbox/MenuButton";
import { Conversation, ConversationActions } from "./inbox/Conversation";
import { tabs, tones, type Edit, type Mail, type Tab } from "./inbox/model";

const all = "All creators";
const pages = [
  ["Inbox", Inbox],
  ["Playbook", BookOpen],
  ["Settings", Settings],
] as const;
const filterGroups = {
  "Conversation type": ["Sponsorship", "Follow-up", "Product launch", "Ambassador", "Spam"],
  Budget: ["Budget missing", "Budget stated"],
  Risk: ["Risk flagged", "No flags"],
  "Message state": ["Unread", "Starred"],
};
function inView(m: Mail, tab: Tab) {
  if (tab === "Drafts")
    return !!m.edit.draft && m.status !== "Approved" && m.status !== "Needs review";
  return tab === "All" || m.status === tab;
}
const priorityOrder = ["Priority", "Needs review", "Approved", "Sent", "Junk"];
const sorts = ["Priority", "Newest", "Oldest", "Highest offer", "Upcoming deadline"];
function matches(m: Mail, f: string) {
  switch (f) {
    case "Budget missing":
      return !m.fee;
    case "Budget stated":
      return !!m.fee;
    case "Risk flagged":
      return !!m.risk;
    case "No flags":
      return !m.risk;
    case "Unread":
      return m.unread;
    case "Starred":
      return !!m.edit.star;
    default:
      return m.kind === f;
  }
}
export default function Workspace({ preview = false }: { preview?: boolean }) {
  const [params] = useSearchParams();
  const solo = !preview && params.get("role") === "creator";
  return (
    <WorkspaceView
      key={solo ? "creator" : "manager"}
      solo={solo}
      preview={preview}
      defaultTone={params.get("tone") === "Formal" ? "Formal" : "Friendly"}
    />
  );
}

function WorkspaceView({
  solo,
  preview,
  defaultTone,
}: {
  solo: boolean;
  preview: boolean;
  defaultTone: string;
}) {
  const data = useWorkspaceData(preview);
  const { identity, people } = workspaceUser(data, solo);
  const { enabled } = data;
  const work = useRef<HTMLElement>(null);
  const [tab, setTab] = useState<Tab>("Priority");
  const [creator, setCreator] = useState(all);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<string[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const filterCount = filters.length + Number(showArchived);
  const hasFilters = filterCount > 0;
  function clearFilters() {
    preservePreview();
    setFilters([]);
    setShowArchived(false);
  }
  const [sort, setSort] = useState(sorts[0]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [reading, setReading] = useState(false);
  function select(id: string) {
    setSelected(id);
    setReading(!!id);
  }
  const [notice, notify] = useState("");

  const [collapsed, collapse] = useState(false);
  const [menu, setMenu] = useState(false);
  const [page, setPage] = useState("Inbox");

  const [setting, setSetting] = useState("My account");
  const tone = data.tone || defaultTone;
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(""), 2600);
    return () => clearTimeout(timer);
  }, [notice]);
  const records = enabled ? inbox(data, solo) : [];
  const visible = records.filter((m) => !m.edit.archived);
  const priority = visible.filter((m) => m.status === "Priority");
  const review = visible.filter((m) => m.status === "Needs review");
  const found = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase());
  const groups = Object.entries(filterGroups).map(([name, options]) => ({
    name,
    selected: options.filter((option) => filters.includes(option)),
  }));
  const results = records.filter(
    (m) =>
      (creator === all || m.creator === creator) &&
      (found([m.creator, m.subject, m.brand, m.sender, m.message, m.address].join(" ")) ||
        m.history?.some((message) => found(message.message)) ||
        m.edit.sent?.some((reply) => found(reply.text))),
  );
  const count = (t: Tab) => results.filter((m) => !m.edit.archived && inView(m, t)).length;
  const list = results
    .filter(
      (m) =>
        inView(m, tab) &&
        !!m.edit.archived === showArchived &&
        groups.every(({ name, selected }) =>
          name === "Message state"
            ? selected.every((option) => matches(m, option))
            : !selected.length || selected.some((option) => matches(m, option)),
        ),
    )
    .sort((a, b) => {
      if (sort === "Oldest") return b.minutes - a.minutes;
      if (sort === "Highest offer") return b.amount - a.amount;
      if (sort === "Upcoming deadline")
        return (parseInt(a.date.split(" ")[1]) || 99) - (parseInt(b.date.split(" ")[1]) || 99);
      if (sort === "Priority")
        return (
          priorityOrder.indexOf(a.status) - priorityOrder.indexOf(b.status) ||
          Number(!!b.edit.star) - Number(!!a.edit.star) ||
          a.minutes - b.minutes
        );
      return a.minutes - b.minutes;
    });
  const mail = list.find((m) => m.id === selected) ?? list[0];
  // Pin the default preview without opening the mobile reader.
  function preservePreview() {
    if (mail) setSelected(mail.id);
  }
  function changeTab(t: Tab) {
    clearFilters();
    setTab(t);
    select("");
  }
  function reset(t: Tab = "All") {
    setCreator(all);
    setSearch("");
    changeTab(t);
    setPage("Inbox");
  }
  function open(m: Mail) {
    reset("All");
    select(m.id);
    if (m.unread) save(m, { read: true });
  }
  function save(m: Mail, patch: Edit, message = "", advance = false) {
    if (preview) return;
    saveEdit(m.id, patch);
    if (message) notify(message);
    if ("draft" in patch && (patch.status || (tab === "Drafts" && !patch.draft))) {
      // Keep the same thread open when a reply leaves its current view.
      if (tab !== "All") {
        setTab(
          patch.status === "Approved"
            ? "Approved"
            : patch.status === "Needs review"
              ? "Needs review"
              : "All",
        );
        setFilters([]);
      } else if (filters.includes("Unread") && patch.read) {
        setFilters(filters.filter((f) => f !== "Unread"));
      }
      select(m.id);
      requestAnimationFrame(() => {
        work.current
          ?.querySelector('[role="tab"][aria-selected="true"]')
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
        work.current
          ?.querySelector('.conversation[aria-pressed="true"]')
          ?.scrollIntoView({ block: "nearest" });
      });
    } else if (advance) {
      const i = list.indexOf(m);
      select(list.length > 1 ? list[(i + 1) % list.length].id : "");
    }
  }
  function go(name: string) {
    setSetting("My account");
    setPage(name);
    setSearch("");
    setMenu(false);
  }
  const archived = records.length - visible.length;
  const active = !!(search || hasFilters || creator !== all);
  const empty = !records.length
    ? "No conversations yet"
    : search
      ? "No matching conversations"
      : hasFilters
        ? "No conversations match these filters"
        : creator !== all
          ? "No conversations for " + creator + " in this view"
          : tab === "Priority"
            ? "You’re all caught up"
            : "No conversations in " + tab;
  return (
    <div
      className={
        "workspace " +
        (preview ? "preview " : "") +
        (collapsed ? "mini " : "") +
        (menu ? "expanded " : "") +
        (reading && mail ? "reading" : "")
      }
      onKeyDown={(e) => {
        if (e.key === "Escape") setMenu(false);
      }}
    >
      <HeaderActions preview={preview}>
        {!preview && (
          <button
            className="plain mobileNav"
            aria-label="Workspace navigation"
            onClick={() => {
              collapse(false);
              setMenu(!menu);
            }}
          >
            <Menu />
          </button>
        )}
        {page !== "Settings" && !(solo && page === "Playbook") && (
          <Input
            className="deskSearch"
            label="Search workspace"
            type="search"
            icon={<Search />}
            placeholder={page === "Playbook" ? "Search creators" : "Search conversations, brands…"}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              select("");
            }}
          />
        )}
        <div className="account">
          {!preview && (
            <span
              className="simulationNotice"
              title="Sending is simulated. No email leaves this tab."
            >
              Demo<span> · Sending simulated</span>
            </span>
          )}
          <MenuButton label="Notifications" icon={<Bell />}>
            <b>Notifications</b>
            {review.map((m) => (
              <button key={m.id} onClick={() => open(m)}>
                {m.brand} · Needs review
              </button>
            ))}
            {!review.length && "No pending reviews"}
          </MenuButton>
          <MenuButton
            label="Account menu"
            icon={
              <>
                <Avatar name={identity} />
                <ChevronDown />
              </>
            }
          >
            <b>{identity}</b>
            <small>{solo ? "Creator" : "Talent manager"} · Local demo</small>
            <hr />
            <Link to={solo ? "/inbox?role=manager" : "/inbox?role=creator"}>
              Switch to {workspaceUser(data, !solo).identity}
            </Link>
            <Link to="/login">Sign out</Link>
          </MenuButton>
        </div>
      </HeaderActions>
      <div className="desk">
        {!preview && (
          <>
            {menu && (
              <button
                className="scrim"
                aria-label="Close navigation"
                onClick={() => setMenu(false)}
              />
            )}
            <nav className="rail" aria-label="Workspace">
              {pages.map(([name, Icon]) => (
                <button
                  className="plain"
                  key={name}
                  aria-current={name === page ? "page" : undefined}
                  aria-label={name}
                  onClick={() => go(name)}
                >
                  <Icon />
                  <span>{name}</span>
                  {name === "Inbox" && priority.length > 0 && (
                    <Badge variant="info">{priority.length}</Badge>
                  )}
                </button>
              ))}
              <button
                className="plain collapse"
                aria-label={
                  menu ? "Close navigation" : collapsed ? "Expand sidebar" : "Collapse sidebar"
                }
                aria-expanded={menu || !collapsed}
                onClick={() => {
                  if (!menu) collapse(!collapsed);
                  setMenu(false);
                }}
              >
                <PanelLeft />
              </button>
            </nav>
          </>
        )}
        <main className="work" ref={work}>
          {page === "Settings" ? (
            <section className="secondaryPage">
              <h2>{page}</h2>
              <div className="tools">
                {(solo
                  ? ["My account", "Connected inboxes"]
                  : ["My account", "Workspace settings", "Connected inboxes"]
                ).map((section) => (
                  <button
                    className="plain"
                    key={section}
                    aria-pressed={setting === section}
                    onClick={() => setSetting(section)}
                  >
                    {section}
                  </button>
                ))}
              </div>
              {setting === "My account" ? (
                <p>
                  {identity} · {solo ? "Creator" : "Talent manager"}
                </p>
              ) : setting === "Workspace settings" ? (
                <label>
                  Default reply tone{" "}
                  <select value={tone} onChange={(e) => setTone(e.target.value)}>
                    <option>Friendly</option>
                    <option>Formal</option>
                  </select>
                </label>
              ) : (
                <>
                  <p>Local demo · No mailbox connected. Sending is simulated in this tab.</p>
                  {!solo && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (
                          enabled &&
                          !window.confirm("Unload sample conversations? Saved drafts will remain.")
                        )
                          return;
                        setEnabled(!enabled);
                        reset();
                      }}
                    >
                      {enabled ? "Unload sample inbox" : "Load sample inbox"}
                    </Button>
                  )}
                </>
              )}
            </section>
          ) : page === "Playbook" ? (
            <RecordWorkspace
              title="Playbook"
              single={solo}
              items={people.filter((p) => found(p.name + " " + p.focus))}
              empty="No matching creators"
              row={(p) => (
                <>
                  <Avatar name={p.name} />
                  <span className="recordName">
                    <b>{p.name}</b>
                    <small>{p.focus}</small>
                  </span>
                </>
              )}
              detail={(p) => (
                <form
                  className="profileEditor"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const values = new FormData(event.currentTarget);
                    saveCreator({
                      ...p,
                      minimum: Number(values.get("minimum")),
                      tone: String(values.get("tone")),
                      organicOnly: values.has("organic"),
                      approvalRequired: solo ? values.has("approval") : p.approvalRequired,
                    });
                    notify("Preferences updated for this session");
                  }}
                >
                  <div className="recordIdentity">
                    <Avatar name={p.name} />
                    <div>
                      <h2>{p.name}</h2>
                      <small>{p.focus}</small>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        reset();
                        if (!solo) setCreator(p.name);
                      }}
                    >
                      View inbox
                    </Button>
                  </div>
                  <section>
                    <h3>Commercial preferences</h3>
                    <div className="preference">
                      <span>Minimum rate ($)</span>
                      <Input
                        type="number"
                        name="minimum"
                        label="Minimum rate ($)"
                        min="0"
                        required
                        defaultValue={p.minimum}
                      />
                    </div>
                    <label className="organic">
                      <input type="checkbox" name="organic" defaultChecked={p.organicOnly} />{" "}
                      Organic usage only
                    </label>
                  </section>
                  <section>
                    <h3>Communication preferences</h3>
                    {solo && (
                      <label className="organic">
                        <input
                          type="checkbox"
                          name="approval"
                          defaultChecked={p.approvalRequired}
                        />
                        Require my approval before my manager sends replies
                      </label>
                    )}
                    <div className="preference">
                      <span>Reply tone</span>
                      <Select label="Reply tone" name="tone" defaultValue={p.tone}>
                        <option value="">Default ({tone})</option>
                        {tones.slice(1).map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    </div>
                  </section>
                  <Button size="sm" type="submit">
                    Save preferences
                  </Button>
                </form>
              )}
            />
          ) : (
            <Tabs
              label="Inbox views"
              items={tabs}
              value={tab}
              count={count}
              onChange={(next) => {
                if (next !== tab) changeTab(next);
              }}
              actions={
                !solo && (
                  <MenuButton
                    label="Filter by creator"
                    icon={
                      <>
                        <Users />
                        {creator}
                        <ChevronDown />
                      </>
                    }
                  >
                    <input
                      aria-label="Search creators"
                      placeholder="Search creators"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {[all, ...people.map((p) => p.name)]
                      .filter((x) => x === all || x.toLowerCase().includes(query.toLowerCase()))
                      .map((x) => (
                        <button
                          key={x}
                          aria-pressed={creator === x}
                          onClick={() => {
                            setCreator(x);
                            setQuery("");
                            select("");
                          }}
                        >
                          {x}
                        </button>
                      ))}
                  </MenuButton>
                )
              }
            >
              <div className="panels">
                <section className="queue">
                  <div className="listHead">
                    <b>{showArchived ? "Archived" : "Conversations"}</b>
                    <MenuButton label="Sort conversations" icon={<ArrowUpDown />}>
                      {sorts.map((x) => (
                        <button
                          key={x}
                          aria-pressed={x === sort}
                          onClick={() => {
                            preservePreview();
                            setSort(x);
                          }}
                        >
                          {x}
                        </button>
                      ))}
                    </MenuButton>
                    <MenuButton
                      label={
                        filterCount
                          ? `Filter conversations, ${filterCount} active`
                          : "Filter conversations"
                      }
                      icon={
                        <span className="filterIcon">
                          <ListFilter />
                          {filterCount > 0 && <span className="filterCount">{filterCount}</span>}
                        </span>
                      }
                    >
                      <div className="filterMenu" tabIndex={-1}>
                        <div className="filterTitle">
                          <strong>{hasFilters ? "Filters" : "All conversations"}</strong>
                          {hasFilters && <button onClick={clearFilters}>Clear all</button>}
                        </div>
                        <label>
                          <input
                            type="checkbox"
                            checked={showArchived}
                            onChange={(e) => {
                              setShowArchived(e.target.checked);
                              preservePreview();
                            }}
                          />
                          Archived only
                        </label>
                        {Object.entries(filterGroups).map(([name, options]) => (
                          <fieldset key={name}>
                            <legend>{name}</legend>
                            {options.map((option) => (
                              <label key={option}>
                                <input
                                  type="checkbox"
                                  checked={filters.includes(option)}
                                  onChange={(e) => {
                                    setFilters(
                                      e.target.checked
                                        ? [...filters, option]
                                        : filters.filter((item) => item !== option),
                                    );
                                    preservePreview();
                                  }}
                                />
                                {option}
                              </label>
                            ))}
                          </fieldset>
                        ))}
                      </div>
                    </MenuButton>
                  </div>
                  {!list.length && (
                    <section className="zero">
                      <CheckCircle2 />
                      <p role="status">{empty}</p>
                      {!records.length ? (
                        !solo && (
                          <Button
                            onClick={() => {
                              setEnabled(true);
                              reset("All");
                            }}
                          >
                            Load sample inbox
                          </Button>
                        )
                      ) : active ? (
                        <Button onClick={() => (hasFilters ? clearFilters() : reset(tab))}>
                          {hasFilters
                            ? "Clear filters"
                            : search
                              ? "Clear search"
                              : "Show all creators"}
                        </Button>
                      ) : (
                        <>
                          {tab === "Priority" && <p>No priority conversations remaining.</p>}
                          <p>
                            {count("Approved")} approved · {count("Needs review")} need review
                          </p>
                          {review.length > 0 && tab !== "Needs review" && (
                            <Button onClick={() => changeTab("Needs review")}>
                              View items needing review
                            </Button>
                          )}
                          <button className="plain" onClick={() => reset()}>
                            View all emails
                          </button>
                          {archived > 0 && (
                            <button
                              className="plain"
                              onClick={() => {
                                changeTab("All");
                                setShowArchived(true);
                              }}
                            >
                              View archived ({archived})
                            </button>
                          )}
                        </>
                      )}
                    </section>
                  )}
                  {list.map((m) => (
                    <div className="item" key={m.id}>
                      <button
                        className="conversation"
                        aria-pressed={m.id === mail?.id}
                        onClick={() => {
                          select(m.id);
                          if (m.unread && !filters.includes("Unread")) save(m, { read: true });
                        }}
                      >
                        <Avatar name={m.brand} color={m.color} />
                        <span className="summary">
                          <time>{m.time}</time>
                          <strong
                            className={m.unread ? "unread" : ""}
                            aria-label={m.unread ? "Unread, " + m.brand : undefined}
                          >
                            {m.brand} {m.edit.star && "★"}
                          </strong>
                          <span>{m.subject}</span>
                          <small>
                            {m.status === "Approved" ? (
                              tab !== "Approved" && <b className="approvedCue">Approved · </b>
                            ) : m.edit.draft ? (
                              <b>
                                {m.status === "Needs review" ? "Approval requested" : "Draft"}{" "}
                                ·{" "}
                              </b>
                            ) : m.edit.sent?.length ? (
                              <b>Sent · </b>
                            ) : null}
                            {m.edit.draft?.text || m.edit.sent?.at(-1)?.text || m.message}
                          </small>
                          <span className="meta">
                            {!solo &&
                              (m.creatorId ? (
                                <span>{m.creator}</span>
                              ) : (
                                <Badge variant="warning">Unassigned</Badge>
                              ))}
                            {m.risk ? (
                              <Badge variant="danger">Suspicious</Badge>
                            ) : m.failed ? (
                              <Badge variant="warning">Analysis failed</Badge>
                            ) : m.status === "Junk" ? (
                              <Badge>Junk</Badge>
                            ) : m.low ? (
                              <Badge variant="warning">{m.fee} · Low offer</Badge>
                            ) : (
                              <b>{m.fee || "Budget missing"}</b>
                            )}
                          </span>
                        </span>
                      </button>
                      {m.id !== mail?.id && (
                        <div className="quick">
                          <ConversationActions
                            m={m}
                            save={(patch, notice) => save(m, patch, notice)}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </section>
                {mail ? (
                  <Conversation
                    key={mail.id}
                    m={mail}
                    save={(...args) => save(mail, ...args)}
                    notify={notify}
                    assignment={
                      !solo && !mail.creatorId
                        ? {
                            people,
                            assign: (id) => {
                              save(mail, { creatorId: id }, "Creator assigned");
                              if (!mail.edit.archived) open(mail);
                            },
                          }
                        : undefined
                    }
                    defaultTone={mail.creatorTone || tone}
                    back={() => setReading(false)}
                  />
                ) : (
                  <>
                    <article className="thread" aria-hidden="true" />
                    <aside className="analysisPanel" aria-hidden="true" />
                  </>
                )}
              </div>
            </Tabs>
          )}
        </main>
      </div>
      {notice && (
        <div role="status" className="deskNotice">
          {notice}
        </div>
      )}
    </div>
  );
}
