import { useRef, useState, useSyncExternalStore } from "react";
import { Check, LoaderCircle, Sparkles, X } from "lucide-react";
import type { Inquiry } from "../models/inquiry";
import type { Suggestion } from "../models/suggestion";
import type { Field, Value } from "../models/termFields";
import { hasPending, subscribeWrites } from "../services/editQueue";
import { useWorkspaceData } from "../services/workspaceStore";
import { preview, suggestField, suggestionKey } from "../services/suggestions";
import "./suggestions.css";

type Props = {
  m: Inquiry;
  field?: Field;
  accept: (value: Value, source: Suggestion["source"]) => void;
};

export function SuggestControl(props: Props) {
  const { remote, layout } = useWorkspaceData();
  const key = suggestionKey(props.m, remote.accountKey) + layout.version;
  return <Action key={key} {...props} types={layout.types} />;
}

function Action({ m, field, types, accept }: Props & { types: string[] }) {
  const [result, setResult] = useState<Suggestion>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const saving = useSyncExternalStore(subscribeWrites, hasPending);
  const label = field?.label ?? "inquiry type";
  const trigger = useRef<HTMLButtonElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const value = result && preview(result, types, field);

  async function suggest() {
    if (loading) return;
    setLoading(true);
    try {
      const proposal = await suggestField(m, field);
      setResult(proposal);
      if (proposal.value === null) setError(proposal.reason);
      else if (!preview(proposal, types, field)) setError("This suggestion no longer fits the field.");
      else if (!field && proposal.value === m.kind) setError("The current type matches.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suggestion unavailable.");
    } finally {
      const focused = trigger.current === document.activeElement;
      setLoading(false);
      if (focused) requestAnimationFrame(() => action.current?.focus({ preventScroll: true }));
    }
  }

  function dismiss() {
    setResult(undefined);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  if (!error && !value) {
    const hint = field
      ? "Send recent incoming messages and this field to Adaption"
      : "Send the subject, recent incoming messages and workspace inquiry types to Adaption";
    return (
      <button
        type="button"
        ref={trigger}
        className="suggestAction"
        title={"Suggest " + label + " · " + hint}
        aria-label={"Suggest " + label + ". " + hint}
        aria-busy={loading}
        disabled={saving}
        aria-disabled={loading || saving}
        onClick={suggest}
      >
        {loading ? <LoaderCircle className="suggestSpin" /> : <Sparkles />}
        <span>Suggest</span>
      </button>
    );
  }
  const cancel = "Dismiss " + label + " suggestion";
  const apply = "Accept " + label + " suggestion";
  return (
    <span
      className="suggestPreview"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          dismiss();
        }
      }}
    >
      <span role="status" className="suggestValue" title={result?.reason}>
        {error || value}
      </span>
      {!error && result && result.value !== null && (
        <button
          type="button"
          disabled={saving}
          aria-label={apply}
          title={apply}
          onClick={() => {
            if (hasPending() || result.value === null) return;
            accept(result.value, result.source);
            dismiss();
          }}
        >
          <Check />
        </button>
      )}
      <button ref={action} type="button" aria-label={cancel} title={cancel} onClick={dismiss}>
        <X />
      </button>
      {!error && <small>{result?.reason}</small>}
    </span>
  );
}
