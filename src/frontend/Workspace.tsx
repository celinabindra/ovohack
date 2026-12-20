import { ApiSession, ConnectionStatus } from "./ApiSession";
import {
  inbox,
  workspaceUser,
  useWorkspaceData,
  saveEdit,
  retryAnalysis,
  saveCreator,
  setPreferenceDraft,
  setPanePreferences,
  setTone,
  setEnabled,
  resetDemo,
  demoDuplicate,
  setReviewer,
  setAssistant,
} from "./services/workspace";
import { lazy, Suspense, useState, useEffect, useRef } from "react";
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
  Table2,
  Columns2,
  CheckCircle2,
} from "lucide-react";
import { HeaderActions } from "./components/layout/AppHeader";
import { Button, Avatar, Badge, Input, Select, Tabs } from "./components/ui";
import { currencies, standardDefaults } from "./inbox/fields";
import { RecordWorkspace } from "./components/layout/RecordWorkspace";
import { MenuButton } from "./inbox/MenuButton";
import { InboxClock } from "./inbox/MailTime";
import { InboxPanels, InboxLayoutSettings } from "./inbox/InboxPanels";
import type { PanePreferences } from "./inbox/panes";
import { ColumnChooser, defaultColumns, extraColumns, InquiryList } from "./inbox/InquiryList";
import {
  tabs,
  tones,
  inView,
  priority,
  type Edit,
  type Inquiry,
  type ReplyData,
  type Tab,
} from "./inbox/model";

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
  // Demo deadlines contain a month and day only.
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
      return m.analysisState === "ready" && !m.verifiedOffer && !m.mentionedOffer;
    case "Budget stated":
      return !!(m.verifiedOffer || m.mentionedOffer);
    case "Risk flagged":
      return m.flagged;
    case "No flags":
      return m.analysisState === "ready" && !m.flagged;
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
export default function Workspace({ preview = false }: { preview?: boolean }) {
  const [params] = useSearchParams();
  return !preview && params.get("source") === "api" ? (
    <ApiSession>
      <WorkspaceMode preview={false} />
    </ApiSession>
  ) : (
    <WorkspaceMode preview={preview} />
  );
}
function WorkspaceMode({ preview }: { preview: boolean }) {
  const [params] = useSearchParams();
  const session = useWorkspaceData(preview);
  const solo =
    !preview && (session.remote?.solo ?? (session.independent || params.get("role") === "creator"));
  return (
    <InboxClock>
      <WorkspaceView
        key={solo ? "creator" : "manager"}
        solo={solo}
        preview={preview}
        defaultTone={params.get("tone") === "Formal" ? "Formal" : "Friendly"}
      />
    </InboxClock>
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
  const { enabled, preferenceDrafts } = data;
  const preferenceKey = (id: string) => (solo ? "creator:" : "manager:") + id;
  const paneKey = data.remote?.accountKey ?? preferenceKey(identity);
  const work = useRef<HTMLElement>(null);
  const records = enabled ? inbox(data, solo) : [];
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
  const actionable = records.filter((m) => m.status === "Action needed");
  const review = actionable.filter(
    (m) =>
      m.flagged ||
      !m.creatorId ||
      m.analysisState !== "ready" ||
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
    change: (next: PanePreferences) => setPanePreferences(paneKey, next),
  };
  function choose(m: Inquiry) {
    select(m.id);
    if (m.unread && !filters.includes("Unread")) save(m, { read: true });
    if (table) requestAnimationFrame(() => work.current?.querySelector<HTMLElement>(".thread h2")?.focus());
  }
  const openedId = !preview && page === "Inbox" ? mail?.id : undefined;
  useEffect(() => {
    return () => {
      if (openedId && !data.remote) saveEdit(openedId, { action: "checkpoint" }, solo);
    };
  }, [openedId, solo, data.remote]);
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
  function save(m: Inquiry, patch: Edit, message = "") {
    if (preview) return false;
    const next = saveEdit(m.id, { expectedRevision: m.edit.revision ?? 0, ...patch }, solo);
    if (next.revision !== (m.edit.revision ?? 0) + 1) {
      if (patch.action !== "checkpoint")
        notify("Change unavailable. Check the current inquiry and try again.");
      return false;
    }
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
    const replyChanged = patch.action && patch.action !== "checkpoint";
    if (
      moved ||
      patch.inbound ||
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
    return true;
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
    ? "No inquiries yet"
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
            placeholder={
              page === "Playbook"
                ? "Search creators"
                : tab === "Spam"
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
          {data.remote ? (
            <ConnectionStatus onRefresh={() => refreshReader((v) => v + 1)} />
          ) : (
            !preview && (
              <span className="simulationNotice" title="Sending is simulated. No email leaves this tab.">
                Demo<span> · Sending simulated</span>
              </span>
            )
          )}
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
              {solo ? "Creator" : "Talent manager"} · {data.remote ? "Connected to API" : "Local demo"}
            </small>
            <hr />
            {!data.remote && (
              <>
                {openedId && mail?.canHandle && (
                  <div className="inquiryDemo">
                    <b>Demo tools · #{mail.number}</b>
                    {mail.creatorId && !["Spam", "Closed"].includes(mail.status) && (
                      <button
                        onClick={() => {
                          const id = demoDuplicate(mail.id);
                          reset("All");
                          select(id);
                          notify("Demo copy created. Close as Duplicate to link the original.");
                        }}
                      >
                        Create demo copy
                      </button>
                    )}
                    <button
                      onClick={() => {
                        const message = window.prompt("Simulate an incoming message from " + mail.sender)?.trim();
                        if (message)
                          save(
                            mail,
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
                    <hr />
                  </div>
                )}
                {!data.independent && data.reviewerAvailable && (
                  <Link to={solo ? "/inbox?role=manager" : "/inbox?role=creator"}>
                    Switch to {workspaceUser(data, !solo).identity}
                  </Link>
                )}
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        "Reset the demo to switch workspaces? Unsent edits and session history will be cleared.",
                      )
                    ) {
                      resetDemo(!data.independent);
                      reset();
                    }
                  }}
                >
                  {data.independent ? "Use managed demo" : "Use independent creator demo"}
                </button>
              </>
            )}
            <Link reloadDocument={!!data.remote} to="/login">
              Sign out
            </Link>
          </MenuButton>
        </div>
      </HeaderActions>
      <div className="desk">
        {!preview && (
          <>
            {menu && (
              <button className="scrim" aria-label="Close navigation" onClick={() => setMenu(false)} />
            )}
            <nav className="rail" aria-label="Workspace">
              {pages
                .filter(([name]) => !data.remote || name !== "Playbook")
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
          </>
        )}
        <main className="work" ref={work}>
          {page === "Settings" ? (
            <section className="secondaryPage">
              <h2>{page}</h2>
              <div className="tools">
                {[
                  "My account",
                  "Appearance",
                  ...(!data.remote && !solo ? ["Workspace settings"] : []),
                  ...(!data.remote ? ["Connected inboxes"] : []),
                  ...((data.remote ? data.remote.admin : !solo) ? ["Inquiry configuration"] : []),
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
              {setting !== "Inquiry configuration" && setting !== "Appearance" && (
                <>
                  <p>
                    <label>
                      <input
                        type="checkbox"
                        checked={data.assistant}
                        onChange={(e) => setAssistant(e.target.checked)}
                      />{" "}
                      Enable writing assistant
                    </label>
                  </p>
                  {!solo && !data.remote && (
                    <p>
                      <label>
                        <input
                          type="checkbox"
                          checked={data.reviewerAvailable}
                          onChange={(e) => setReviewer(e.target.checked)}
                        />{" "}
                        Allow {workspaceUser(data, true).identity} to review replies
                      </label>
                    </p>
                  )}
                </>
              )}
              {setting === "Inquiry configuration" && (data.remote ? data.remote.admin : !solo) ? (
                <Suspense fallback={<p>Loading commercial terms…</p>}>
                  <TemplateSettings records={records} demo={!data.remote} />
                </Suspense>
              ) : setting === "Appearance" ? (
                <InboxLayoutSettings {...paneProps} work={work} />
              ) : setting === "My account" ? (
                <p>
                  {identity} · {solo ? "Creator" : "Talent manager"}
                </p>
              ) : setting === "Workspace settings" ? (
                <label className="preference">
                  Default reply tone
                  <Select value={tone} onChange={(e) => setTone(e.target.value)}>
                    <option>Friendly</option>
                    <option>Formal</option>
                  </Select>
                </label>
              ) : (
                <>
                  <p>Local demo · No mailbox connected. Sending is simulated in this tab.</p>
                  {!solo && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (enabled && !window.confirm("Unload sample inquiries? Saved drafts will remain."))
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
                    <small>{preferenceDrafts[preferenceKey(p.id)] ? "Unsaved changes" : p.focus}</small>
                  </span>
                </>
              )}
              detail={(p) => {
                const key = preferenceKey(p.id);
                const draft = preferenceDrafts[key];
                const saved = {
                  minimum: String(p.minimum),
                  minimumCurrency: p.minimumCurrency ?? standardDefaults.currency,
                  tone: p.tone,
                  organicOnly: p.organicOnly,
                  approvalRequired: p.approvalRequired,
                };
                const values = { ...saved, ...draft };
                function change<K extends keyof typeof saved>(field: K, value: (typeof saved)[K]) {
                  const next = { ...draft, [field]: value };
                  if (value === saved[field]) delete next[field];
                  setPreferenceDraft(key, next);
                }
                return (
                  <form
                    className="profileEditor"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const moved = saveCreator({
                        ...p,
                        ...values,
                        minimum: Number(values.minimum),
                      });
                      setPreferenceDraft(key);
                      notify(
                        moved
                          ? `${moved} ${moved === 1 ? "reply" : "replies"} ${values.approvalRequired ? "awaiting your approval" : "returned to editing"}`
                          : "Preferences updated for this session",
                      );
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
                        <span>Minimum rate</span>
                        <Input
                          type="number"
                          name="minimum"
                          label="Minimum rate"
                          min="0"
                          required
                          value={values.minimum}
                          onChange={(event) => change("minimum", event.target.value)}
                        />
                      </div>
                      <div className="preference">
                        <span>Rate currency</span>
                        <Select
                          label="Rate currency"
                          value={values.minimumCurrency}
                          onChange={(event) => change("minimumCurrency", event.target.value)}
                        >
                          {currencies.map((code) => <option key={code}>{code}</option>)}
                        </Select>
                      </div>
                      <label className="organic">
                        <input
                          type="checkbox"
                          name="organic"
                          checked={values.organicOnly}
                          onChange={(event) => change("organicOnly", event.target.checked)}
                        />{" "}
                        Organic usage only
                      </label>
                    </section>
                    <section>
                      <h3>Communication preferences</h3>
                      {solo && !data.independent && (
                        <label className="organic">
                          <input
                            type="checkbox"
                            name="approval"
                            checked={values.approvalRequired}
                            onChange={(event) => change("approvalRequired", event.target.checked)}
                          />
                          Require my approval before my manager sends replies
                        </label>
                      )}
                      {solo && values.approvalRequired !== p.approvalRequired && (
                        <p role="status">
                          {values.approvalRequired
                            ? "Unsent replies approved without you will need your review in Action needed."
                            : "Replies awaiting your approval will become editable drafts."}
                        </p>
                      )}
                      <div className="preference">
                        <span>Reply tone</span>
                        <Select
                          label="Reply tone"
                          name="tone"
                          value={values.tone}
                          onChange={(event) => change("tone", event.target.value)}
                        >
                          <option value="">Default ({tone})</option>
                          {tones.slice(1).map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </Select>
                      </div>
                    </section>
                    {draft && (
                      <p role="status">Unsaved changes. The inbox still uses your saved preferences.</p>
                    )}
                    <div className="tools">
                      <Button size="sm" type="submit" disabled={!draft}>
                        Save preferences
                      </Button>
                      {draft && (
                        <Button size="sm" variant="secondary" onClick={() => setPreferenceDraft(key)}>
                          Discard changes
                        </Button>
                      )}
                    </div>
                  </form>
                );
              }}
            />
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
                    {!preview && (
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
                    )}
                    {table && (
                      <ColumnChooser
                        columns={columns}
                        extra={extra}
                        change={setColumns}
                        showCreator={!solo && creator === all}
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
                  {!solo && (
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
              <InboxPanels {...paneProps} preview={preview}>
                <section
                  aria-label="Inquiries"
                  className={table ? "queue tableQueue" : "queue"}
                  hidden={table && !!mail}
                >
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
                      ) : (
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
                      showCreator={!solo && creator === all}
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
                        go("Settings");
                        setSetting(data.remote ? "My account" : "Workspace settings");
                      }}
                      identity={identity}
                      table={table}
                      retry={async () => {
                        select(mail.id);
                        await retryAnalysis(mail.id, solo);
                        notify(`${mail.brand} · Analysis ready`);
                      }}
                      save={(...args) => save(mail, ...args)}
                      notify={notify}
                      assignment={
                        !solo &&
                        !mail.edit.sent?.length &&
                        !mail.edit.duplicates?.length &&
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
                      defaultTone={mail.creatorTone || tone}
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
