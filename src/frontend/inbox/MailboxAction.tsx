import { useState } from "react";
import { hasPending } from "../services/editQueue";
import { request, readWorkspace } from "../services/apiClient";
import { connectWorkspace } from "../services/workspaceStore";
import type { Inquiry } from "../models/inquiry";

export function MailboxAction({
  m,
  sending = false,
  expectResponse,
}: {
  m: Inquiry;
  sending?: boolean;
  expectResponse?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [result, report] = useState("");
  const [unknown, hold] = useState(false);
  const status = m.delivery?.status;
  async function apply() {
    if (hasPending()) {
      report("Finish saving edits first.");
      return;
    }
    if (
      sending &&
      !window.confirm("Send this approved reply from " + m.creatorAddress + " through Gmail now?")
    )
      return;
    setBusy(true);
    try {
      const response = sending
        ? await request("/api/messages/{uid}/deliver", "post", { uid: m.id }, {
            version: m.edit.approval!.version,
            expectedRevision: m.edit.revision ?? 0,
            commandId: crypto.randomUUID(),
            expectResponse,
          })
        : await request("/api/messages/{uid}/sync", "post", { uid: m.id });
      const refreshed = await readWorkspace();
      if (hasPending()) throw Error("Other edits pending. Reload to check delivery.");
      connectWorkspace(refreshed);
      report("status" in response ? "Delivery · " + response.status : response.received + " new messages");
    } catch (e) {
      report((e as Error).message + (sending ? " Sync Gmail before another attempt." : ""));
      hold(sending);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="tools">
      {!sending && status && (
        <small>
          Delivery {status} · {status === "failed" ? "Draft retained" : "Check status before retrying"}
        </small>
      )}
      <button type="button" className="plain" disabled={busy || unknown} onClick={apply}>
        {busy ? "Checking…" : sending ? "Send via Gmail" : "Sync Gmail"}
      </button>
      <small role="status">{result}</small>
    </div>
  );
}
