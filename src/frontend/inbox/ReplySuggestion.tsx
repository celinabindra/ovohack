import { useState, useSyncExternalStore } from "react";
import { LoaderCircle, Sparkles, X } from "lucide-react";
import { Button } from "../components/ui";
import type { Inquiry } from "../models/inquiry";
import type { Intent } from "../models/suggestion";
import { hasPending, subscribeWrites } from "../services/editQueue";
import { suggestReply, suggestionKey } from "../services/suggestions";
import { useWorkspaceData } from "../services/workspaceStore";
import "./suggestions.css";

type Props = { m: Inquiry; append: boolean; insert: (text: string) => void };

export function ReplySuggestion(props: Props) {
  const { remote } = useWorkspaceData();
  return <Assistant key={suggestionKey(props.m, remote.accountKey)} {...props} />;
}

function Assistant({ m, append, insert }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="plain suggestReply"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Sparkles /> Suggest reply
      </button>
      {open && <Options m={m} append={append} insert={insert} close={() => setOpen(false)} />}
    </>
  );
}

function Options({ m, append, insert, close }: Props & { close: () => void }) {
  const [intent, setIntent] = useState<Intent | "">("");
  const [tone, setTone] = useState(m.creatorTone.slice(0, 200));
  const [instructions, setInstructions] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useSyncExternalStore(subscribeWrites, hasPending);

  async function generate() {
    if (!intent || busy) return;
    setError("");
    setBusy(true);
    try {
      const reply = await suggestReply(m, { intent, tone, instructions });
      setText(reply.text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reply unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="replySuggestion"
      role="group"
      aria-label="Suggest reply"
      onChange={() => {
        setText("");
        setError("");
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <label>
        Intent
        <select disabled={busy} value={intent} onChange={(e) => setIntent(e.target.value as Intent)}>
          <option value="" disabled>
            Choose an intent
          </option>
          <option value="negotiate">Negotiate</option>
          <option value="clarify">Clarify</option>
          <option value="interest">Express interest</option>
          <option value="decline">Decline</option>
        </select>
      </label>
      <label>
        Tone
        <input
          disabled={busy}
          maxLength={200}
          placeholder="Use your own voice"
          value={tone}
          onChange={(e) => setTone(e.target.value)}
        />
      </label>
      <button type="button" className="plain" aria-label="Dismiss reply suggestion" onClick={close}>
        <X />
      </button>
      <label className="replyInstructions">
        Extra instructions (optional)
        <textarea
          disabled={busy}
          maxLength={1000}
          rows={2}
          value={instructions}
          placeholder="Ask about usage rights and timing…"
          onChange={(e) => setInstructions(e.target.value)}
        />
      </label>
      <small>Generating a reply shares recent messages, verified terms and your instructions with Adaption.</small>
      {error && <small role="alert">{error}</small>}
      {text && (
        <div role="status" className="replyPreview">
          {text}
        </div>
      )}
      <div className="replyActions">
        <Button
          size="sm"
          variant="secondary"
          disabled={!intent || saving}
          aria-busy={busy}
          onClick={generate}
        >
          {busy && <LoaderCircle className="suggestSpin" />}
          {busy ? "Generating…" : text ? "Regenerate" : "Generate"}
        </Button>
        {text && (
          <Button
            size="sm"
            disabled={busy || saving}
            onClick={() => {
              if (hasPending()) return;
              insert(text);
              close();
            }}
          >
            {append ? "Append to draft" : "Insert into draft"}
          </Button>
        )}
      </div>
    </div>
  );
}
