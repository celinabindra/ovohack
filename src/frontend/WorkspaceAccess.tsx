import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { Button, Select } from "./components/ui";
import { request, readWorkspace } from "./services/apiClient";
import { hasPending } from "./services/editQueue";
import { connectWorkspace, useWorkspaceData } from "./services/workspaceStore";
import { switchWorkspace } from "./services/session";
import type { Schema } from "./models/api.generated";

function checkSaved() {
  if (hasPending()) throw Error("Wait for inquiry edits to save first.");
}

async function refresh() {
  const data = await readWorkspace();
  checkSaved();
  connectWorkspace(data);
}

export function AccountSettings() {
  const { account, remote } = useWorkspaceData();
  const [session, show] = useState<Schema["Session"]>();
  const [error, report] = useState("");
  useEffect(() => {
    request("/api/auth/me", "get").then(show).catch((e) => report(e.message));
  }, []);
  return (
    <section className="accountPanel">
      <h3>{account.name}</h3>
      <p>{account.email}</p>
      {session && <label>Workspace
        <Select value={account.workspace} onChange={(e) => {
          try { switchWorkspace(e.target.value); } catch (error) { report((error as Error).message); }
        }}>
          {session.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.access === "delegate" ? "Shared inquiries" : w.access}</option>)}
        </Select>
      </label>}
      {error && <p role="alert">{error}</p>}
      {remote.admin && <MailboxSettings agency={!account.personal} />}
    </section>
  );
}

function MailboxSettings({ agency }: { agency: boolean }) {
  const [info, show] = useState<Schema["MailboxInfo"]>();
  const [notice, report] = useState(() => {
    const result = new URLSearchParams(location.search).get("gmail");
    if (result === "cancelled") return "Gmail connection cancelled or expired. You can try again.";
    if (result === "failed") return "Couldn’t connect Gmail. Check the account and allow both read and send access.";
    return "";
  });
  const [busy, wait] = useState(false);
  const [label, select] = useState("");
  const [aiSort, setAiSort] = useState(false);
  async function load() {
    const result = await request("/api/gmail/status", "get");
    show(result);
    select(result.label || "");
    setAiSort(!!result.aiSort);
  }
  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.has("gmail")) {
      url.searchParams.delete("gmail");
      history.replaceState(history.state, "", url);
    }
    load().catch((e) => report(e.message));
  }, []);
  useEffect(() => {
    if (busy || !info?.connected) return;
    let active = true;
    async function check(first = false) {
      if (document.hidden) return;
      try {
        const { lastSync, syncError } = first
          ? await request("/api/gmail/heartbeat", "post")
          : await request("/api/gmail/progress", "get");
        if (active) show((old) => old && { ...old, lastSync, syncError });
      } catch (e) {
        if (active) report((e as Error).message);
      }
    }
    if (!info.lastSync && !info.error) void check(true);
    const timer = setInterval(() => void check(), 5000);
    return () => { active = false; clearInterval(timer); };
  }, [busy, info?.connected]);
  async function apply(action: "connect" | "disconnect" | "intake") {
    if (action === "disconnect" && !confirm("Disconnect Gmail? Imported inquiries will stay in this workspace.")) return;
    report("");
    wait(true);
    try {
      checkSaved();
      if (action === "connect") {
        location.assign((await request("/api/gmail/connect", "post")).url);
        return;
      }
      const result = action === "intake" ? await request("/api/gmail/intake", "put", { label, aiSort })
        : await request("/api/gmail/disconnect", "delete");
      await refresh();
      await load();
      report(result.message);
    } catch (error) {
      report((error as Error).message);
    } finally {
      wait(false);
    }
  }
  const changed = label !== info?.label || aiSort !== !!info?.aiSort;
  return (
    <section>
      <h3>Gmail</h3>
      {info && <>
        {!info.configured && <p>Gmail connections are disabled on this server.</p>}
        {info.connected ? <>
          <p>{info.email}</p>
          {info.error ? <p role="alert">{info.error}</p> :
            <label>Import conversations from
              <Select value={label} disabled={busy} onChange={(e) => {
                select(e.target.value);
                setAiSort(false);
              }}>
                {Object.entries(info.labels ?? {}).map(([id, name]) => (
                  <option key={id} value={id}>{id === "INBOX" ? "Entire inbox" : name}</option>
                ))}
              </Select>
            </label>}
          {label && <>
            {changed && <p>{label === "INBOX"
              ? "Import all incoming conversations from the last 30 days."
              : "Import all conversations with this label."} Existing inquiries stay in Deal Desk.</p>}
            {label === "INBOX" && (info.aiAvailable || info.aiSort) && <div>
              <label className="syncOption">
                <input type="checkbox" checked={aiSort} disabled={busy || (!info.aiAvailable && !aiSort)}
                  onChange={(e) => setAiSort(e.target.checked)} />
                Use AI to flag conversations for review
              </label>
              <small>Shares the subject and up to 2,000 characters of new mail with Adaption. This can include personal mail. All conversations stay in your inbox.</small>
            </div>}
            {info.aiSort && !info.aiAvailable && <p role="alert">AI review is unavailable. Mail will still sync.</p>}
            {!info.error && info.syncError && <p role="alert">{info.syncError}</p>}
            {info.lastSync ? <small>Last sync · {new Date(info.lastSync).toLocaleString()}</small> :
              !info.error && !info.syncError && <small>Importing conversations…</small>}
          </>}
        </> : <p>Connect a dedicated inquiry mailbox. Deal Desk imports all incoming conversations,
          starting with the last 30 days of your inbox.{agency && " Matched inquiries are visible to the assigned creator."}</p>}
        <div className="tools">
          {info.connected && changed && !info.error &&
            <Button disabled={!label || busy} onClick={() => apply("intake")}>Save settings</Button>}
          {(!info.connected || info.error || info.syncError) &&
            <Button disabled={busy || !info.configured} onClick={() => apply("connect")}>
              {info.connected ? "Reconnect Gmail" : "Connect Gmail"}
            </Button>}
          {info.connected && <button className="plain" disabled={busy} onClick={() => apply("disconnect")}>Disconnect</button>}
        </div>
      </>}
      <p role="status">{notice}</p>
    </section>
  );
}

export function NewInquiry({ opened }: { opened: (id: string) => void }) {
  const { profiles, account } = useWorkspaceData();
  const modal = useRef<HTMLDialogElement>(null);
  const [notice, report] = useState("");
  const [busy, wait] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    wait(true);
    report("");
    try {
      checkSaved();
      const result = await request("/api/emails", "post", {
        address: value("address"), brand: value("brand"), sender: value("sender"), subject: value("subject"),
        message: value("message"), creatorId: value("creator") || null,
      });
      await refresh();
      form.reset();
      modal.current?.close();
      opened(result.id);
    } catch (error) {
      report((error as Error).message);
      if (!modal.current?.open) modal.current?.showModal();
    } finally {
      wait(false);
    }
  }
  return <>
    <button type="button" className="plain" aria-label="New inquiry" title="New inquiry" onClick={() => modal.current?.showModal()}><Plus /></button>
    <dialog ref={modal} className="accountPanel newInquiry" aria-label="New inquiry">
      <form onSubmit={submit}>
        <h2>New inquiry</h2>
        <p>Manual inquiries support drafts. Import a Gmail thread to send replies.</p>
        <label>Brand<input name="brand" maxLength={120} /></label>
        <label>Contact<input name="sender" maxLength={200} /></label>
        <label>Email<input name="address" type="email" required /></label>
        {!account.personal && <label>Creator
          <Select name="creator" defaultValue="">
            <option value="">Unassigned</option>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </label>}
        <label>Subject<input required name="subject" /></label>
        <label>Message<textarea name="message" rows={6} required /></label>
        {notice && <p role="alert">{notice}</p>}
        <div className="tools">
          <Button type="submit" disabled={busy}>Create inquiry</Button>
          <Button variant="secondary" disabled={busy} type="button" onClick={() => modal.current?.close()}>Cancel</Button>
        </div>
      </form>
    </dialog>
  </>;
}

export function Sharing({ uid }: { uid: string }) {
  const { account } = useWorkspaceData();
  const [entries, show] = useState<Schema["ManagerAccess"][]>([]);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    if (!account.personal || account.delegated) return;
    request("/api/messages/{uid}/managers", "get", { uid }).then(show).catch((e) => report(e.message));
  }, [account, uid]);
  async function change(agency: string, value: string) {
    if (value === "send" && !confirm("Allow this manager to send approved replies from your mailbox for this inquiry?")) return;
    wait(true);
    report("");
    try {
      checkSaved();
      await request("/api/messages/{uid}/managers/{agency}", "put", { uid, agency },
        { shared: value !== "private", send: value === "send" });
      await refresh();
    } catch (error) {
      report((error as Error).message);
    } finally {
      wait(false);
    }
  }
  if (!entries.length && !error) return null;
  return <section className="sharing">
    <h3>Manager access</h3>
    {entries.map((entry) => <label key={entry.id}>{entry.name} · {entry.agency}
      <Select value={entry.send ? "send" : entry.shared ? "draft" : "private"} disabled={busy}
        onChange={(e) => change(entry.id, e.target.value)}>
        <option value="private">Private</option>
        <option value="draft">Manage inquiry without sending</option>
        <option value="send">Manage and send approved replies</option>
      </Select>
    </label>)}
    {error && <p role="alert">{error}</p>}
  </section>;
}
