import {
  inbox,
  workspaceUser,
  useWorkspaceData,
  saveEdit,
  saveCreator,
  setTone,
  setEnabled,
} from "./services/workspace";
import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Search,
  Users,
  Inbox,
  Settings,
  BriefcaseBusiness,
  Bell,
  PanelLeft,
  Menu,
  ChevronDown,
  ArrowUpDown,
  ListFilter,
  CheckCircle2,
  UserRound,
} from "lucide-react";
import { HeaderActions } from "./components/layout/AppHeader";
import { Button, Avatar, Badge, Input, Tabs } from "./components/ui";
import { MenuButton } from "./inbox/MenuButton";
import { Conversation, ConversationActions } from "./inbox/Conversation";
import {
  stages,
  type DealStage,
  money,
  tabs,
  tones,
  type Edit,
  type Mail,
  type Tab,
} from "./inbox/model";

const all = "All creators";
const filterGroups = {
  "Conversation type": ["Sponsorship", "Follow-up", "Product launch", "Ambassador", "Spam"],
  Budget: ["Budget missing", "Budget stated"],
  Risk: ["Risk flagged", "No flags"],
  "Message state": ["Unread", "Starred"],
};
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
  const data = useWorkspaceData(preview);
  const { identity, people } = workspaceUser(data, solo);
  const { enabled } = data;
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
  const tone = data.tone || (params.get("tone") === "Formal" ? "Formal" : "Friendly");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(""), 2600);
    return () => clearTimeout(timer);
  }, [notice]);
  const records = enabled ? inbox(data).filter((m) => !solo || m.creator === identity) : [];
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
      found([m.creator, m.subject, m.brand, m.sender, m.message, m.address].join(" ")),
  );
  const count = (t: Tab) =>
    results.filter((m) => !m.edit.archived && (t === "All" || m.status === t)).length;
  const list = results
    .filter(
      (m) =>
        (tab === "All" || m.status === tab) &&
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
          tabs.indexOf(a.status as Tab) - tabs.indexOf(b.status as Tab) ||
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
    if (advance) {
      const i = list.indexOf(m);
      const rest = [...list.slice(i + 1), ...list.slice(0, i)];
      const target =
        patch.status === "Approved" ? rest.find((x) => x.status === "Priority") : rest[0];
      select(target?.id ?? "");
      if (patch.status === "Approved" && !target) changeTab("Priority");
    }
  }
  const profile = solo ? "My profile" : "Creators";
  const pages = [
    ["Inbox", Inbox],
    ["Deals", BriefcaseBusiness],
    [profile, solo ? UserRound : Users],
    ["Settings", Settings],
  ] as const;
  function go(name: string) {
    setSetting("My account");
    setPage(name);
    setSearch("");
    setMenu(false);
  }
  const deals = visible.filter(
    (m) =>
      !m.risk &&
      !m.failed &&
      m.status !== "Junk" &&
      m.kind !== "Spam" &&
      m.amount &&
      found([m.subject, m.brand, m.creator].join(" ")),
  );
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
        {page !== "Settings" && (
          <Input
            className="deskSearch"
            label="Search workspace"
            type="search"
            icon={<Search />}
            placeholder={
              page === "Deals"
                ? "Search brands, campaigns or creators"
                : page === profile
                  ? "Search creators"
                  : "Search conversations, brands…"
            }
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              select("");
            }}
          />
        )}
        <div className="account">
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
        <main className="work">
          {page !== "Inbox" ? (
            <section className="secondaryPage">
              <h2>{page}</h2>
              {page === "Settings" ? (
                <>
                  <div className="tools">
                    {["My account", "Workspace settings", "Connected inboxes"].map((section) => (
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
                  <h3>{setting}</h3>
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
                      <p>Local demo · No mailbox connected. Approval never sends email.</p>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          if (
                            enabled &&
                            !window.confirm(
                              "Unload sample conversations? Saved drafts will remain.",
                            )
                          )
                            return;
                          setEnabled(!enabled);
                          reset();
                        }}
                      >
                        {enabled ? "Unload sample inbox" : "Load sample inbox"}
                      </Button>
                    </>
                  )}
                </>
              ) : page === profile ? (
                <>
                  {people
                    .filter((p) => found(p.name + " " + p.focus))
                    .map((p) => (
                      <div className="record" key={p.name}>
                        <Avatar name={p.name} />
                        <div>
                          <b>{p.name}</b>
                          <small>
                            {p.focus} · {money(p.minimum)} minimum
                          </small>
                        </div>
                        <details key={JSON.stringify(p)}>
                          <summary>Preferences</summary>
                          <form
                            className="tools"
                            onSubmit={(event) => {
                              event.preventDefault();
                              const values = new FormData(event.currentTarget);
                              saveCreator({
                                ...p,
                                minimum: Number(values.get("minimum")),
                                tone: String(values.get("tone")),
                                organicOnly: values.has("organic"),
                              });
                              notify("Preferences updated for this session");
                            }}
                          >
                            <label>
                              Minimum rate ($){" "}
                              <input
                                type="number"
                                name="minimum"
                                min="0"
                                required
                                defaultValue={p.minimum}
                              />
                            </label>
                            <label>
                              Reply tone{" "}
                              <select name="tone" defaultValue={p.tone}>
                                <option value="">Workspace default</option>
                                {tones.slice(1).map((t) => (
                                  <option key={t}>{t}</option>
                                ))}
                              </select>
                            </label>
                            <label>
                              <input
                                type="checkbox"
                                name="organic"
                                defaultChecked={p.organicOnly}
                              />{" "}
                              Organic usage only
                            </label>
                            <Button size="sm" type="submit">
                              Save preferences
                            </Button>
                          </form>
                        </details>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            reset();
                            setCreator(p.name);
                          }}
                        >
                          View inbox
                        </Button>
                      </div>
                    ))}
                  {!people.some((p) => found(p.name + " " + p.focus)) && "No matching profiles"}
                </>
              ) : (
                <>
                  {deals.length ? (
                    <div className="pipeline">
                      <div className="dealRow dealLabels" aria-hidden="true">
                        <span>Campaign</span>
                        <span>Creator</span>
                        <span>Offer</span>
                        <span>Deadline</span>
                        <span>Stage</span>
                      </div>
                      {deals.map((m) => (
                        <div className="dealRow" key={m.id}>
                          <button
                            className="plain campaign"
                            onClick={() => open(m)}
                            title="Open conversation"
                          >
                            <Avatar name={m.brand} color={m.color} />
                            <span>
                              <b>{m.brand}</b>
                              <small>{m.subject}</small>
                            </span>
                          </button>
                          <span>{m.creator}</span>
                          <strong>{m.fee}</strong>
                          <span className={m.date ? "publishDate" : undefined}>
                            {m.date || "Date pending"}
                          </span>
                          <select
                            aria-label={`Stage for ${m.brand} · ${m.subject}`}
                            value={m.edit.stage ?? stages[0]}
                            onChange={(e) => save(m, { stage: e.target.value as DealStage })}
                          >
                            {stages.map((stage) => (
                              <option key={stage}>{stage}</option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p>{search ? "No matching deals" : "No active offers with a stated budget."}</p>
                  )}
                </>
              )}
            </section>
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
                        <Button
                          onClick={() => {
                            setEnabled(true);
                            reset("All");
                          }}
                        >
                          Load sample inbox
                        </Button>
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
                              Review flagged emails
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
                          <small>{m.message}</small>
                          <span className="meta">
                            {!solo && <span>{m.creator}</span>}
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
                    defaultTone={mail.creatorTone || tone}
                    back={() => setReading(false)}
                    history={records.filter(
                      (x) =>
                        x.brand === mail.brand &&
                        x.creator === mail.creator &&
                        x.minutes > mail.minutes,
                    )}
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
