import { lazy, Suspense, useRef, useState, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { History } from "lucide-react";
import { readWorkspace, setToken } from "./services/apiClient";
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

const TemplateSettings = lazy(() => import("./TemplateSettings"));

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
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<Schema["RecordRef"][]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const warn = (e: BeforeUnloadEvent) => {
      if (hasPending()) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    readWorkspace()
      .then((data) => {
        if (active) {
          if (data.remote.configurationRecords) setSettings(data.remote.configurationRecords);
          else connectWorkspace(data);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      window.removeEventListener("beforeunload", warn);
      disconnectWorkspace();
    };
  }, [attempt]);
  useEffect(
    () => () => {
      setToken("");
      abandon();
    },
    [],
  );
  if (settings)
    return (
      <main className="apiLogin">
        <a href="/">Sign out</a>
        <h2>Deal Desk · Inquiry configuration</h2>
        <Suspense fallback={<p>Loading commercial terms…</p>}>
          <TemplateSettings records={settings} />
        </Suspense>
      </main>
    );
  if (loaded) return children;
  return (
    <main className="apiLogin">
      <h2>Deal Desk · API workspace</h2>
      {error ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setToken(String(new FormData(e.currentTarget).get("credential") ?? ""));
            setError("");
            retry(attempt + 1);
          }}
        >
          <p role="alert">{error}</p>
          <label>
            Access token <input name="credential" type="password" autoComplete="off" />
          </label>
          <button className="plain">Retry</button>
        </form>
      ) : (
        <p role="status">Loading workspace…</p>
      )}
    </main>
  );
}
