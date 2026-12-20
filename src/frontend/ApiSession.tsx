import { useRef, useState, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { History } from "lucide-react";
import { Navigate } from "react-router";
import { readWorkspace, request, selectWorkspace, SignedOut } from "./services/apiClient";
import {
  reviewPending,
  needsReview,
  hasPending,
  flush,
  subscribeWrites,
  writeStatus,
  abandon,
} from "./services/editQueue";
import { connectWorkspace, disconnectWorkspace, useWorkspaceData } from "./services/workspaceStore";
import type { Schema } from "./models/api.generated";
import { switchWorkspace } from "./services/session";
import { InvitationForm } from "./AccountForms";

type Review = Awaited<ReturnType<typeof reviewPending>>;

export function ConnectionStatus({ onRefresh }: { onRefresh: () => void }) {
  const local = useWorkspaceData();
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, show] = useState<Review>();
  const [copies, keep] = useState<{ id: string; title: string; text: string }[]>([]);
  const [notice, report] = useState("");
  const [loading, wait] = useState(false);
  async function compare() {
    show(undefined);
    report("");
    wait(true);
    dialog.current?.showModal();
    try {
      show(await reviewPending(local));
    } catch (error) {
      report((error as Error).message);
    } finally {
      wait(false);
    }
  }
  function refresh() {
    if (!review?.accept()) {
      report("More edits arrived. Close and review again before refreshing.");
      return;
    }
    const saved = copies.filter((c) => review.latest.messages.some((m) => m.id === c.id));
    for (const { id, title, text } of review.rows) {
      if (title && text) saved.push({ id, title, text });
    }
    keep(saved);
    dialog.current?.close();
    connectWorkspace(review.latest);
    onRefresh();
  }
  const status = useSyncExternalStore(subscribeWrites, writeStatus);
  const error = status.startsWith("Unsaved");
  return (
    <div className="apiStatus" role="status">
      <span className="saveStatus">API · {error ? "Unsaved" : status}</span>
      {copies.length > 0 && (
        <button
          className="recoveryButton"
          title="Recovered edits"
          aria-label="Recovered edits"
          disabled={loading}
          onClick={() => {
            report("");
            show(undefined);
            dialog.current?.showModal();
          }}
        >
          <History size={16} aria-hidden="true" />
          <span>Recovered edits</span>
        </button>
      )}
      <dialog
        ref={dialog}
        className="assistant recovery"
        aria-label="Edit recovery"
        onClose={() => show(undefined)}
      >
        {loading ? (
          <p>Checking server changes…</p>
        ) : review ? (
          <>
            <h2>Review unsaved changes</h2>
            <p>
              Refreshing replaces pending edits with the server version. You can copy your text from Recovered
              edits in this tab. No actions will be replayed.
            </p>
            {review.rows.map((row) =>
              row.title ? (
                <section key={row.id}>
                  <h3>{row.title}</h3>
                  <b>On the server</b>
                  <pre>{row.server}</pre>
                  <b>Your unsaved changes</b>
                  <pre>{row.text}</pre>
                </section>
              ) : (
                <p key={row.id}>
                  An inquiry is no longer accessible. Its edits will be discarded on refresh.
                </p>
              ),
            )}
            <button disabled={!!notice} onClick={refresh}>
              Use server version
            </button>
          </>
        ) : (
          !notice && (
            <>
              <h2>Recovered edits</h2>
              <p>
                Copy any text you still need. These copies disappear when you leave or reload this workspace.
              </p>
              {copies.map((copy, i) => (
                <section key={i}>
                  <h3>{copy.title}</h3>
                  <pre>{copy.text}</pre>
                </section>
              ))}
              <button
                onClick={() => {
                  if (window.confirm("Delete all recovered copies in this tab?")) {
                    keep([]);
                    dialog.current?.close();
                  }
                }}
              >
                Delete copies
              </button>
            </>
          )
        )}
        {notice && <p role="status">{notice}</p>}
        <button onClick={() => dialog.current?.close()}>Close</button>
      </dialog>
      {error && (
        <div role="alert">
          {status}{" "}
          {needsReview() ? (
            <button disabled={loading} onClick={compare}>
              Review changes
            </button>
          ) : (
            <button onClick={() => void flush(true)}>Retry</button>
          )}
          <button
            onClick={() => {
              if (window.confirm("Discard unsaved edits and reload the server copy?") && abandon())
                location.reload();
            }}
          >
            Discard and reload
          </button>
        </div>
      )}
    </div>
  );
}

export function ApiSession({ children }: { children: ReactNode }) {
  const [status, show] = useState<"loading" | "login" | "invited" | "ready">("loading");
  const [error, report] = useState("");
  const [link] = useState(() => new URLSearchParams(location.hash.slice(1)));
  const [account, setAccount] = useState<Schema["Session"]>();
  useEffect(() => {
    let active = true;
    function warn(e: BeforeUnloadEvent) {
      if (hasPending()) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    async function load() {
      if (link.has("invite")) {
        sessionStorage.setItem("invite", link.get("invite")!);
        history.replaceState(history.state, "", location.pathname);
      }
      const session = await request("/api/auth/me", "get");
      if (!active) return;
      const owner = session.workspaces.find((w) => w.access === "owner");
      if (!owner) throw Error("Your workspace is unavailable.");
      const selected = session.workspaces.find((w) => w.id === sessionStorage.getItem("workspace"))
        ?? owner;
      selectWorkspace(session.userId, selected.id);
      if (sessionStorage.getItem("invite")) {
        setAccount(session);
        show("invited");
        return;
      }
      const data = await readWorkspace();
      if (active) {
        connectWorkspace(data);
        show("ready");
      }
    }
    function followLink() {
      if (location.hash.startsWith("#invite=")) location.reload();
    }
    window.addEventListener("hashchange", followLink);
    window.addEventListener("beforeunload", warn);
    load().catch((e) => {
      if (active) {
        if (e instanceof SignedOut) show("login");
        else report(e.message);
      }
    });
    return () => {
      active = false;
      window.removeEventListener("hashchange", followLink);
      window.removeEventListener("beforeunload", warn);
      disconnectWorkspace();
    };
  }, [link]);
  if (status === "ready") return children;
  if (status === "login") return <Navigate to="/login" replace />;
  return (
    <main className="apiLogin accountPanel">
      {status === "invited" && account ? <InvitationForm session={account} /> :
       error ? <>
         <p role="alert">{error}</p>
         <button className="plain" onClick={() => switchWorkspace("")}>Reload my workspace</button>
       </> : <p role="status">Opening Deal Desk…</p>}
    </main>
  );
}
