import { Playbook } from "./Playbook";
import { ApiSession, ConnectionStatus } from "./ApiSession";
import { signOut } from "./services/session";
import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { AccountSettings, NewInquiry } from "./WorkspaceAccess";
import {
  Search,
  Users,
  Inbox,
  BookOpen,
  Settings,
  Bell,
  PanelLeft,
  Menu,
  ChevronDown,
  ArrowUpDown,
  ListFilter,
  Table2,
  Columns2,
  CheckCircle2,
} from "lucide-react";
import { HeaderActions } from "./components/layout/AppHeader";
import { Button, Avatar, Badge, Input, Tabs } from "./components/ui";
import { MenuButton } from "./inbox/MenuButton";
import { InboxClock } from "./inbox/MailTime";
import { InboxPanels, InboxLayoutSettings } from "./inbox/InboxPanels";
import { ColumnChooser, defaultColumns, extraColumns, InquiryList } from "./inbox/InquiryList";
import { inbox } from "./inbox/buildInbox";
import {
  useWorkspaceData,
  watchMailbox,
  saveEdit,
  setPanePreferences,
} from "./services/workspaceStore";
import { inView, priority } from "./inbox/inquiryWorkflow";
import type { PanePreferences } from "./models/workspace";
import { tabs, type Edit, type Inquiry, type Tab } from "./models/inquiry";
import type { ReplyData } from "./models/reply";

const TemplateSettings = lazy(() => import("./TemplateSettings"));
const Conversation = lazy(() => import("./inbox/Conversation").then((m) => ({ default: m.Conversation })));

const all = "All creators";
const pages = [
  ["Inbox", Inbox],
  ["Playbook", BookOpen],
  ["Settings", Settings],
] as const;
const coreFilters = {
  "Inquiry lifecycle": ["New", "Open", "Waiting", "Closed"],
  Budget: ["Budget missing", "Budget stated"],
  Reply: ["Awaiting approval", "Approved"],
  Risk: ["Risk flagged", "No flags"],
  "Message state": ["Unread", "Starred", "Sent"],
};
const sorts = ["Newest first", "Priority", "Oldest first", "Highest offer", "Earliest publish date"];
function deadline(m: Inquiry) {
  return m.date ? Date.parse(m.date) : Infinity;
}
function matches(m: Inquiry, f: string) {
  switch (f) {
    case "New":
    case "Open":
    case "Waiting":
    case "Closed":
      return (m.edit.lifecycle ?? "New") === f;
    case "Budget missing":
      return !m.verifiedOffer;
    case "Budget stated":
      return !!m.verifiedOffer;
    case "Risk flagged":
      return m.flagged;
    case "No flags":
      return !m.flagged;
    case "Awaiting approval":
      return m.edit.approval?.status === "requested";
    case "Approved":
      return m.edit.approval?.status === "approved";
    case "Unread":
      return m.unread;
    case "Sent":
      return !!m.edit.sent?.length || !!m.history?.some((message) => message.outgoing);
    case "Starred":
      return !!m.edit.star;
    default:
      return "type:" + m.kind === f;
  }
}
export default function Workspace() {
  return (
    <ApiSession>
      <InboxClock>
        <WorkspaceView />
      </InboxClock>
    </ApiSession>
  );
}

function WorkspaceView() {
  const data = useWorkspaceData();
  const { solo, actor: identity, accountKey: paneKey } = data.remote;
  const people = data.profiles;
  const agency = data.remote.admin && !data.account.personal;
  const work = useRef<HTMLElement>(null);
  const records = inbox(data);
  const [tab, setTab] = useState<Tab>("Action needed");
  const [table, setTable] = useState(false);
  const [columns, setColumns] = useState(defaultColumns);
  const extra = table ? extraColumns(records) : new Map<string, string>();
  const filterGroups = {
    "Inquiry type": data.layout.types.map((name) => "type:" + name),
    ...coreFilters,
  };
  const [creator, setCreator] = useState(all);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<string[]>([]);
  const filterCount = filters.length;
  const hasFilters = filterCount > 0;
  function clearFilters() {
    preservePreview();
    setFilters([]);
  }
  const [sort, setSort] = useState(sorts[0]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [readerVersion, refreshReader] = useState(0);
  const [reading, setReading] = useState(false);
  function select(id: string) {
    setSelected(id);
    setReading(!!id);
  }
  const [notice, notify] = useState("");
  const [mailError, setMailError] = useState("");

  const [collapsed, collapse] = useState(false);
  const [menu, setMenu] = useState(false);
  const [page, setPage] = useState(location.hash === "#mailbox" ? "Settings" : "Inbox");

  const [setting, setSetting] = useState("My account");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(""), 2600);
    return () => clearTimeout(timer);
  }, [notice]);
  const actionable = records.filter((m) => m.status === "Action needed");
  const review = actionable.filter(
    (m) =>
      m.flagged ||
      m.needsReview ||
      !m.creatorId ||
      m.edit.approval?.status === "requested" ||
      m.edit.approval?.by === "creator",
  );
  const found = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase());
  const groups = Object.entries(filterGroups).map(([name, options]) => ({
    name,
    selected: options.filter((option) => filters.includes(option)),
  }));
  function matchesSearch(m: Inquiry, edit = m.edit) {
    const matchesReply = (reply: ReplyData) =>
      found(reply.text) || reply.files?.some((file) => found(file.name));
    return (
      found(
        ["#" + m.number, m.creator, m.subject, m.brand, m.contact, m.sender, m.message, m.address].join(" "),
      ) ||
      m.history?.some((message) => found(message.message)) ||
      edit.inbound?.some((entry) => found(entry.message)) ||
      edit.sent?.some(matchesReply) ||
      (edit.draft && matchesReply(edit.draft))
    );
  }
  const results = records.filter((m) => (creator === all || m.creator === creator) && matchesSearch(m));
  const count = (t: Tab) => results.filter((m) => inView(m, t)).length;
  const list = results
    .filter(
      (m) =>
        inView(m, tab) &&
        groups.every(({ name, selected }) =>
          name === "Message state"
            ? selected.every((option) => matches(m, option))
            : !selected.length || selected.some((option) => matches(m, option)),
        ),
    )
    .sort((a, b) => {
      const newest = b.lastActivity.getTime() - a.lastActivity.getTime();
      if (sort === "Priority") return priority(a) - priority(b) || newest;
      if (sort === "Oldest first") return -newest;
      if (sort === "Highest offer") return b.amount - a.amount || newest || a.id.localeCompare(b.id);
      if (sort === "Earliest publish date") return deadline(a) - deadline(b) || newest;
      return newest;
    });
  const mail = table && !reading ? undefined : (list.find((m) => m.id === selected) ?? list[0]);
  const showTable = table && !mail;
  const paneProps = {
    table,
    showTable,
    preferences: data.panePreferences[paneKey] ?? { defaults: {}, current: {} },
    change: (next: PanePreferences) => setPanePreferences(paneKey, next, notify),
  };
  function choose(m: Inquiry) {
    select(m.id);
    if (m.unread && !filters.includes("Unread")) save(m, { read: true });
    if (table) requestAnimationFrame(() => work.current?.querySelector<HTMLElement>(".thread h2")?.focus());
  }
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
  function open(m: Inquiry) {
    reset(m.status === "Spam" ? "Spam" : "All");
    select(m.id);
    if (m.unread) saveEdit(m.id, { read: true }, solo);
  }
  const activeMail = useRef(mail?.id);
  activeMail.current = mail?.id;
  useEffect(() => {
    if (page !== "Inbox" || !data.remote.admin) return;
    return watchMailbox(() => {
      if (activeMail.current) setSelected(activeMail.current);
    }, setMailError);
  }, [page, paneKey, data.remote.admin]);
  function save(m: Inquiry, patch: Edit, message = "") {
    const queued = saveEdit(m.id, { expectedRevision: m.edit.revision ?? 0, ...patch }, solo, (next) => {
      if (activeMail.current !== m.id) return;
      afterSave(m, patch, message, next);
    });
    if (!queued && patch.action !== "checkpoint")
      notify("Change unavailable. Check the current inquiry and try again.");
    return queued;
  }
  function afterSave(m: Inquiry, patch: Edit, message: string, next: Inquiry["edit"]) {
    if (message) notify(message);
    if (search && next.draft !== m.edit.draft && !matchesSearch(m, next)) {
      setSearch("");
      select(m.id);
      if (!message) notify("Search cleared to keep this inquiry open");
    }
    const changed = inbox({ ...data, edits: { ...data.edits, [m.id]: next } }, solo).find(
      (item) => item.id === m.id,
    )!;
    if (patch.attributes && search && !matchesSearch(changed, next)) setSearch("");
    const moved = !inView(changed, tab);
    if (moved && tab === "Action needed" && patch.close === "No further action") {
      // Keep the current queue and filters while clearing new mail.
      const index = list.findIndex((item) => item.id === m.id);
      select(table ? "" : list[index + 1]?.id ?? list[index - 1]?.id ?? "");
      return;
    }
    const replyChanged = patch.action && patch.action !== "checkpoint";
    if (
      moved ||
      patch.close ||
      patch.terms ||
      patch.attributes ||
      replyChanged ||
      patch.restore ||
      patch.creatorId ||
      "riskReviewedBy" in patch ||
      "junk" in patch
    ) {
      if (moved) {
        setTab(changed.status === "Closed" ? "All" : changed.status);
        setFilters([]);
      } else if (hasFilters) {
        // Keep unrelated filters when approval, assignment or a warning changes.
        setFilters(
          groups.flatMap(({ name, selected }) => {
            const matching = selected.filter((option) => matches(changed, option));
            return name === "Message state" || !matching.length ? matching : selected;
          }),
        );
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
    }
  }
  function go(name: string) {
    notify("");
    setSetting("My account");
    setPage(name);
    setSearch("");
    setMenu(false);
  }
  const active = !!(search || hasFilters || creator !== all);
  const empty = !records.length
    ? "No inquiries yet. Imported emails will appear here."
    : search
      ? "No matching inquiries"
      : hasFilters
        ? "No inquiries match these filters"
        : creator !== all
          ? "No inquiries for " + creator + " in this view"
          : tab === "Action needed"
            ? "You’re all caught up"
            : "No inquiries in " + tab;
  return (
    <div
      className={
        "workspace " +
        (collapsed ? "mini " : "") +
        (menu ? "expanded " : "") +
        (reading && mail ? "reading" : "")
      }
      onKeyDown={(e) => {
        if (e.key === "Escape") setMenu(false);
      }}
    >
      <HeaderActions>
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
        {page === "Inbox" && (
          <Input
            className="deskSearch"
            label="Search workspace"
            type="search"
            icon={<Search />}
            placeholder={
              tab === "Spam"
                  ? "Search spam"
                  : "Search inquiries by #, campaign, brand or creator"
            }
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              select("");
            }}
          />
        )}
        <div className="account">
          {page === "Inbox" && mailError &&
            <button className="plain" title={mailError} onClick={() => go("Settings")}>
              {mailError.includes("Reconnect") ? "Reconnect Gmail" : "Gmail sync delayed"}
            </button>}
          <ConnectionStatus onRefresh={() => refreshReader((v) => v + 1)} />
          <MenuButton label="Notifications" icon={<Bell />}>
            <b>Notifications</b>
            {review.map((m) => (
              <button key={m.id} onClick={() => open(m)}>
                <span className="reviewItem">
                  <b>
                    {m.brand} · {m.subject}
                  </b>
                  <small>
                    {m.creator && m.creator + " · "}
                    {m.nextAction}
                  </small>
                </span>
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
            <small>
              {data.account.workspaceName} · {data.account.delegated ? "Shared" : solo || data.account.personal ? "Creator" : "Talent manager"}
            </small>
            <hr />
            <button onClick={() => go("Settings")}>My account &amp; workspaces</button>
            <button onClick={() => signOut().catch((e) => notify(e.message))}>Sign out</button>
          </MenuButton>
        </div>
      </HeaderActions>
      <div className="desk">
            {menu && (
              <button className="scrim" aria-label="Close navigation" onClick={() => setMenu(false)} />
            )}
            <nav className="rail" aria-label="Workspace">
              {pages.filter(([label]) => label !== "Playbook" || !data.account.delegated)
                .map(([name, Icon]) => (
                  <button
                    className="plain"
                    key={name}
                    aria-current={name === page ? "page" : undefined}
                    aria-label={name}
                    onClick={() => go(name)}
                  >
                    <Icon />
                    <span>{name}</span>
                    {name === "Inbox" && actionable.length > 0 && (
                      <Badge variant="info">{actionable.length}</Badge>
                    )}
                  </button>
                ))}
              <button
                className="plain collapse"
                aria-label={menu ? "Close navigation" : collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-expanded={menu || !collapsed}
                onClick={() => {
                  if (!menu) collapse(!collapsed);
                  setMenu(false);
                }}
              >
                <PanelLeft />
              </button>
            </nav>
        <main className="work" ref={work}>
          {page === "Playbook" ? (
            <section className="secondaryPage">
              <h2>Playbook</h2>
              <Playbook />
            </section>
          ) : page === "Settings" ? (
            <section className="secondaryPage">
              <h2>{page}</h2>
              <div className="tools">
                {[
                  "My account",
                  "Appearance",
                  ...(data.remote.admin ? ["Inquiry configuration"] : []),
                ].map((section) => (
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
              {setting === "Inquiry configuration" && data.remote.admin ? (
                <Suspense fallback={<p>Loading commercial terms…</p>}>
                  <TemplateSettings records={records} />
                </Suspense>
              ) : setting === "Appearance" ? (
                <InboxLayoutSettings {...paneProps} work={work} />
              ) : (
                <AccountSettings />
              )}
            </section>
          ) : (
            <Tabs
              label="Inbox views"
              items={tabs}
              dividerBefore="Spam"
              value={tab}
              count={count}
              onChange={(next) => {
                if (next !== tab) changeTab(next);
              }}
              actions={
                <div className="inboxActions">
                  <div className="inquiryTools" hidden={table && !!mail}>
                    {data.remote.admin && <NewInquiry opened={(id) => { reset(); select(id); }} />}
                      <button
                        className="plain viewToggle"
                        aria-label={table ? "Show split view" : "Show table view"}
                        title={table ? "Show split view" : "Show table view"}
                        onClick={() => {
                          preservePreview();
                          setTable(!table);
                          setReading(false);
                        }}
                      >
                        {table ? <Columns2 /> : <Table2 />}
                      </button>
                    {table && (
                      <ColumnChooser
                        columns={columns}
                        extra={extra}
                        change={setColumns}
                        showCreator={agency && creator === all}
                      />
                    )}
                    <MenuButton label="Sort inquiries" icon={<ArrowUpDown />}>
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
                      label={filterCount ? `Filter inquiries, ${filterCount} active` : "Filter inquiries"}
                      icon={
                        <span className="filterIcon">
                          <ListFilter />
                          {filterCount > 0 && <span className="filterCount">{filterCount}</span>}
                        </span>
                      }
                    >
                      <div className="filterMenu" tabIndex={-1}>
                        <div className="filterTitle">
                          <strong>{hasFilters ? "Filters" : "All inquiries"}</strong>
                          {hasFilters && <button onClick={clearFilters}>Clear all</button>}
                        </div>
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
                                {option.replace(/^type:/, "")}
                              </label>
                            ))}
                          </fieldset>
                        ))}
                      </div>
                    </MenuButton>
                  </div>
                  {agency && (
                    <MenuButton
                      label="Filter by creator"
                      icon={
                        <>
                          <Users />
                          <span>{creator}</span>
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
                  )}
                </div>
              }
            >
              <InboxPanels {...paneProps}>
                <section
                  aria-label="Inquiries"
                  className={table ? "queue tableQueue" : "queue"}
                  hidden={table && !!mail}
                >
                  {!list.length && (
                    <section className="zero">
                      <CheckCircle2 />
                      <p role="status">{empty}</p>
                      {!records.length && data.remote.admin && <>
                        {agency && !people.length && <Button onClick={() => go("Playbook")}>Add a creator</Button>}
                        <Button variant="secondary" onClick={() => go("Settings")}>Gmail settings</Button>
                      </>}
                      {active ? (
                        <Button
                          onClick={() => {
                            if (hasFilters) clearFilters();
                            else if (search) setSearch("");
                            else setCreator(all);
                            select("");
                          }}
                        >
                          {hasFilters ? "Clear filters" : search ? "Clear search" : "Show all creators"}
                        </Button>
                      ) : !!records.length && (
                        <button className="plain" onClick={() => reset()}>
                          View all inquiries
                        </button>
                      )}
                    </section>
                  )}
                  {!!list.length && (
                    <InquiryList
                      columns={columns}
                      extra={extra}
                      list={list}
                      selected={mail?.id ?? selected}
                      showCreator={agency && creator === all}
                      table={table}
                      choose={choose}
                      save={save}
                    />
                  )}
                </section>
                {mail ? (
                  <Suspense fallback={<article className="thread" aria-busy="true" />}>
                    <Conversation
                      key={readerVersion + ":" + mail.id}
                      m={mail}
                      records={records}
                      openRecord={open}
                      resolveReview={() => {
                        go("Playbook");
                      }}
                      identity={identity}
                      table={table}
                      save={(...args) => save(mail, ...args)}
                      onSent={(edit) => {
                        if (activeMail.current === mail.id) afterSave(mail, {}, "Reply sent", edit);
                      }}
                      notify={notify}
                      assignment={
                        agency &&
                        (!mail.creatorId || !mail.edit.sent?.length) &&
                        (!mail.creatorId || !mail.edit.duplicates?.length) &&
                        mail.status !== "Closed"
                          ? {
                              people,
                              assign: ({ id, name }) => {
                                save(
                                  mail,
                                  { creatorId: id, read: true, confirmed: true },
                                  `Assigned to ${name}`,
                                );
                                if (creator !== all) setCreator(name);
                                setSearch("");
                              },
                            }
                          : undefined
                      }
                      back={() => {
                        setReading(false);
                        requestAnimationFrame(() =>
                          work.current
                            ?.querySelector<HTMLElement>(
                              '[aria-pressed="true"].conversation, .inquiryTable [aria-current="true"]',
                            )
                            ?.focus(),
                        );
                      }}
                    />
                  </Suspense>
                ) : (
                  !showTable && (
                    <>
                      <article className="thread" aria-hidden="true" />
                      <aside className="dealDetails" aria-hidden="true" />
                    </>
                  )
                )}
              </InboxPanels>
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
