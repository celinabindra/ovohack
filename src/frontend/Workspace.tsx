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
  Archive,
  ArchiveRestore,
  Star,
  Search,
  Users,
  Inbox,
  Settings,
  LayoutDashboard,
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
import { Conversation } from "./inbox/Conversation";
import { money, tabs, tones, type Edit, type Mail, type Tab } from "./inbox/model";

const all = "All creators";
const filters = [
  "Sponsorship",
  "Follow-up",
  "Product launch",
  "Ambassador",
  "Spam",
  "Budget missing",
  "Budget stated",
  "Risk flagged",
  "No flags",
  "Unread",
  "Starred",
  "Archived",
];
const sorts = ["Priority", "Newest", "Oldest", "Highest offer", "Upcoming deadline"];
function matches(m: Mail, f: string) {
  switch (f) {
    case "Archived":
      return !!m.edit.archived;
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
      return !f || m.kind === f;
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
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState(sorts[0]);
  const [search, setSearch] = useState("");
  const [selected, select] = useState("");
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
  const results = records.filter(
    (m) =>
      !!m.edit.archived === (filter === "Archived") &&
      (creator === all || m.creator === creator) &&
      matches(m, filter) &&
      found([m.creator, m.subject, m.brand, m.sender, m.message, m.address].join(" ")),
  );
  const count = (t: Tab) => results.filter((m) => t === "All" || m.status === t).length;
  const list = results
    .filter((m) => tab === "All" || m.status === tab)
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
  function changeTab(t: Tab) {
    setTab(t);
    select("");
  }
  function reset(t: Tab = "All") {
    setFilter("");
    setCreator(all);
    setSearch("");
    changeTab(t);
    setPage("Inbox");
  }
  function open(m: Mail) {
    reset("All");
    select(m.id);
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
    ["Overview", LayoutDashboard],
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
  const deals = visible.filter((m) => !m.risk && !m.failed && m.kind !== "Spam" && m.amount);
  const archived = records.length - visible.length;
  const active = !!(search || filter || creator !== all);
  const empty = !records.length
    ? "No conversations yet"
    : search
      ? "No matching conversations"
      : filter
        ? "No conversations match this filter"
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
        (selected && mail ? "reading" : "")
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
            placeholder={page === profile ? "Search creators" : "Search conversations, brands…"}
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
                  {page === "Overview" && (
                    <div className="tools">
                      <Button onClick={() => reset("Priority")}>
                        {priority.length} awaiting reply
                      </Button>
                      <Button variant="secondary" onClick={() => reset("Needs review")}>
                        {review.length} need review
                      </Button>
                      <h3>Upcoming publication dates</h3>
                    </div>
                  )}
                  {(page === "Deals"
                    ? deals
                    : priority
                        .filter((m) => m.date)
                        .sort((a, b) => a.date.localeCompare(b.date, "en", { numeric: true }))
                  )
                    .filter((m) => found([m.subject, m.brand, m.creator].join(" ")))
                    .map((m) => (
                      <button key={m.id} className="plain record" onClick={() => open(m)}>
                        <Avatar name={m.brand} color={m.color} />
                        <b>{m.brand}</b>
                        {m.creator} · {m.subject}
                        <span>
                          {m.date || "Date pending"} · {m.fee || "Budget missing"}
                        </span>
                        <Badge>{m.status}</Badge>
                      </button>
                    ))}
                  <Button variant="secondary" onClick={() => go("Inbox")}>
                    Return to inbox
                  </Button>
                </>
              )}
            </section>
          ) : (
            <Tabs
              label="Inbox views"
              items={tabs}
              value={tab}
              count={count}
              onChange={changeTab}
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
              {!mail ? (
                <section className="zero">
                  <CheckCircle2 />
                  <h2>{empty}</h2>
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
                    <Button onClick={() => reset(tab)}>
                      {search
                        ? "Clear search and filters"
                        : filter
                          ? "Reset filters"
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
                            setFilter("Archived");
                          }}
                        >
                          View archived ({archived})
                        </button>
                      )}
                    </>
                  )}
                </section>
              ) : (
                <div className="panels">
                  <section className="queue">
                    <div className="listHead">
                      <b>Conversations</b>
                      <MenuButton label="Sort conversations" icon={<ArrowUpDown />}>
                        {sorts.map((x) => (
                          <button key={x} aria-pressed={x === sort} onClick={() => setSort(x)}>
                            {x}
                          </button>
                        ))}
                      </MenuButton>
                      <MenuButton label="Filter conversations" icon={<ListFilter />}>
                        {["", ...filters].map((x) => (
                          <button
                            key={x}
                            aria-pressed={x === filter}
                            onClick={() => {
                              setFilter(x);
                              changeTab("All");
                            }}
                          >
                            {x || "All conversations"}
                          </button>
                        ))}
                      </MenuButton>
                    </div>
                    {filter && (
                      <button className="plain" onClick={() => setFilter("")}>
                        {filter} ×
                      </button>
                    )}
                    {list.map((m) => (
                      <div className="item" key={m.id}>
                        <button
                          className="conversation"
                          aria-pressed={m.id === mail.id}
                          onClick={() => {
                            select(m.id);
                            if (m.unread && filter !== "Unread") save(m, { read: true });
                          }}
                        >
                          <Avatar name={m.brand} color={m.color} />
                          <span className="summary">
                            <time>{m.time}</time>
                            <strong className={m.unread ? "unread" : ""}>
                              {m.brand} {m.edit.star && "★"}
                            </strong>
                            <span>{m.subject}</span>
                            <small>{m.message}</small>
                            <span className="meta">
                              {!solo && m.creator + " · "}
                              {m.fee || "Budget missing"}{" "}
                              {(m.fee || m.risk || m.failed || m.kind === "Spam") && (
                                <Badge
                                  variant={
                                    m.risk ? "danger" : m.low || m.failed ? "warning" : "neutral"
                                  }
                                >
                                  {m.risk
                                    ? "Suspicious"
                                    : m.failed
                                      ? "Retry"
                                      : m.low
                                        ? "Low offer"
                                        : m.kind}
                                </Badge>
                              )}
                            </span>
                          </span>
                        </button>
                        <div className="quick">
                          <button
                            className="plain"
                            aria-label={"Star " + m.brand}
                            aria-pressed={!!m.edit.star}
                            onClick={() => save(m, { star: !m.edit.star })}
                          >
                            <Star />
                          </button>
                          <button
                            className="plain"
                            aria-label={(m.edit.archived ? "Restore " : "Archive ") + m.brand}
                            onClick={() =>
                              save(
                                m,
                                { archived: !m.edit.archived },
                                m.edit.archived ? "Restored" : "Archived",
                                m.id === mail.id,
                              )
                            }
                          >
                            {m.edit.archived ? <ArchiveRestore /> : <Archive />}
                          </button>
                        </div>
                      </div>
                    ))}
                  </section>
                  <Conversation
                    key={mail.id}
                    m={mail}
                    save={(...args) => save(mail, ...args)}
                    notify={notify}
                    defaultTone={mail.creatorTone || tone}

                    back={() => select("")}
                    history={records.filter(
                      (x) => x.brand === mail.brand && x.minutes > mail.minutes,
                    )}
                  />
                </div>
              )}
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
