import { MailboxAction } from "./MailboxAction";
import { Addresses, clean, Files, MessageBody } from "./EmailMessage";
import { useLayoutEffect, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  Paperclip,
  Check,
  Copy,
  RefreshCw,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { Button, Input, Select } from "../components/ui";
import { suggestReply } from "../services/workspace";
import { draftVersion, tones, type ReplyData, type Edit, type Inquiry } from "./model";

type Props = {
  m: Inquiry;
  defaultTone: string;
  save: (patch: Edit, notice?: string) => void;
};

function CopyReply({ text }: { text: string }) {
  const [status, setStatus] = useState("");
  return (
    <button
      className="plain"
      type="button"
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus("Copied");
        } catch {
          setStatus("Select the text to copy");
        }
      }}
    >
      <Copy /> {status || "Copy"}
    </button>
  );
}

function WritingAssistant({
  m,
  defaultTone,
  insert,
  dismiss,
}: Pick<Props, "m" | "defaultTone"> & {
  insert: (text: string) => void;
  dismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [intent, setIntent] = useState("");
  const [preview, setPreview] = useState("");
  const [alternate, setAlternate] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="assistant" aria-label="Writing assistant" onClose={dismiss}>
      <div className="replyBar">
        <h3>
          <Sparkles /> Writing assistant
        </h3>
        <button className="plain" aria-label="Dismiss" onClick={() => dialog.current?.close()}>
          <X />
        </button>
      </div>
      <p>
        {m.edit.draft?.text.trim()
          ? `Suggest a paragraph for ${m.creator}’s draft`
          : `Reply as ${m.creator} to ${m.sender}`}
      </p>
      <form
        onChange={() => {
          setPreview("");
          setAlternate(false);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const tone = String(values.get("tone") || defaultTone);
          const rate = Number(values.get("rate")) || undefined;
          setPreview(suggestReply(m, intent, tone, alternate, rate));
          setAlternate(!alternate);
        }}
      >
        <div className="assistantFields">
          <div>
            Reply intent
            <Select label="Reply intent" value={intent} onChange={(e) => setIntent(e.target.value)} required>
              <option value="" hidden>
                Choose an intent
              </option>
              <option value="Interest">Express interest</option>
              <option value="Negotiate">Negotiate compensation</option>
              <option value="Clarify">Request clarification</option>
              <option value="Decline">Decline politely</option>
            </Select>
          </div>
          <div>
            Tone
            <Select label="Tone" name="tone" defaultValue="">
              <option value="">Default ({defaultTone})</option>
              {tones.slice(1).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          </div>
          {intent === "Negotiate" && (
            <div>
              Requested fee ($, optional)
              <Input
                name="rate"
                label="Requested fee"
                type="number"
                min="1"
                defaultValue={m.low ? m.minimum : undefined}
                placeholder="Ask about flexibility"
              />
            </div>
          )}
        </div>
        {preview && (
          <div className="suggestion prose" aria-label="Suggestion preview" role="region" aria-live="polite">
            {preview}
          </div>
        )}
        <div className="tools">
          {preview ? (
            <>
              <button className="plain" type="submit">
                <RefreshCw /> Regenerate
              </button>
              <CopyReply key={preview} text={preview} />
              <Button size="sm" onClick={() => insert(preview)}>
                {m.edit.draft?.text.trim() ? "Append to draft" : "Insert into draft"}
              </Button>
            </>
          ) : (
            <Button size="sm" type="submit" disabled={!intent}>
              Generate suggestion
            </Button>
          )}
        </div>
      </form>
    </dialog>
  );
}

function FormatTools({ attach }: { attach?: () => void }) {
  const tools = [
    ["bold", "Bold", Bold],
    ["italic", "Italic", Italic],
    ["underline", "Underline", Underline],
    ["insertUnorderedList", "Bulleted list", List],
    ["insertOrderedList", "Numbered list", ListOrdered],
    ["createLink", "Insert link", Link2],
  ] as const;
  return (
    <div className="formatTools" role="group" aria-label="Formatting">
      {tools.map(([cmd, label, Icon]) => (
        <button
          type="button"
          key={cmd}
          title={label}
          aria-label={label}
          className="plain"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            const body = e.currentTarget.closest("form")!.querySelector<HTMLElement>(".editor")!;
            body.focus();
            if (cmd !== "createLink") {
              document.execCommand(cmd);
              return;
            }
            const url = window.prompt("Enter a link starting with https://")?.trim();
            if (!url) return;
            if (!/^https?:\/\/\S+$/i.test(url)) {
              window.alert("Enter an HTTP or HTTPS link.");
              return;
            }
            if (window.getSelection()?.isCollapsed) {
              const anchor = document.createElement("a");
              anchor.href = url;
              anchor.textContent = url;
              document.execCommand("insertHTML", false, anchor.outerHTML);
            } else document.execCommand(cmd, false, url);
          }}
        >
          <Icon />
        </button>
      ))}
      {attach && (
        <button
          className="plain"
          title="Attach files"
          aria-label="Attach files"
          type="button"
          onClick={attach}
        >
          <Paperclip />
        </button>
      )}
    </div>
  );
}

export function ReplyComposer({ m, defaultTone, save, ref }: Props & { ref: Ref<() => void> }) {
  const [assistant, setAssistant] = useState(false);
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [undo, setUndo] = useState<ReplyData>();
  const [blank, setBlank] = useState<ReplyData>({ text: "", to: m.address });
  const [cc, setCc] = useState(false);
  const [bcc, setBcc] = useState(false);
  const [expectResponse, setExpectResponse] = useState(true);
  const editor = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const reply = m.edit.draft ?? blank;
  const from = m.creator + " <" + m.creatorAddress + ">";
  const approved = m.edit.approval?.status === "approved";
  const pending = m.edit.approval?.status === "requested";
  const locked = approved || pending;
  const editing = !locked && !review && (open || !!m.edit.draft);
  const request = m.approvalRequired && !(approved && m.edit.approval?.by === "creator");
  const changedRecipient = reply.to.trim().toLowerCase() !== m.address.toLowerCase();
  const active = !!reply.text.trim() || !!reply.files?.length;

  function showBody(value: ReplyData) {
    if (!editor.current) return;
    if (value.html) editor.current.innerHTML = clean(value.html);
    else editor.current.textContent = value.text;
  }
  // Initialize on opening only. Replacing the DOM on every keystroke loses the caret.
  useLayoutEffect(() => {
    if (editing) showBody(reply);
  }, [editing]);
  function focus() {
    requestAnimationFrame(() => {
      (editor.current ?? reviewHeading.current)?.focus({ preventScroll: true });
      form.current?.scrollIntoView({ block: "nearest" });
    });
  }
  useImperativeHandle(ref, () => () => {
    setOpen(true);
    focus();
  });
  function update(value: ReplyData) {
    setOpen(true);
    if (value.text.trim() || value.files?.length) save({ draft: value });
    else {
      setBlank(value);
      if (m.edit.draft) save({ draft: undefined });
    }
  }
  function reset() {
    setOpen(false);
    setReview(false);
    setExpectResponse(true);
    setUndo(undefined);
    setBlank({ text: "", to: m.address });
    setCc(false);
    setBcc(false);
  }
  function send() {
    if (!approved || !m.canCompose) return;
    if (
      changedRecipient &&
      !window.confirm(
        "Send this simulated reply to " + reply.to + "? The original sender was " + m.address + ".",
      )
    )
      return;
    save(
      {
        action: "send",
        read: true,
        version: m.edit.approval!.version,
        commandId: crypto.randomUUID(),
        expectResponse,
      },
      expectResponse ? "Sent in demo · Waiting for " + m.brand : "Sent in demo · Review outcome",
    );
    reset();
  }
  function decide(action: "approve" | "request" | "changes" | "withdraw" | "edit") {
    const reason =
      action === "changes" ? window.prompt("What should change before you can approve?")?.trim() : undefined;
    if (action === "changes" && !reason) return;
    save(
      { action, version: draftVersion(m.edit), reason, read: true },
      {
        approve: "Reply approved · Not sent",
        request: "Approval requested from " + m.creator,
        changes: "Changes requested",
        withdraw: "Request withdrawn",
        edit: "Approval cleared",
      }[action],
    );
    setReview(false);
    setOpen(action === "edit" || action === "withdraw");
    focus();
  }
  return (
    <>
      <form
        className="compose"
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          if (editing && active && form.current?.reportValidity()) {
            save({ action: "checkpoint" });
            setReview(true);
            focus();
          }
        }}
      >
        {locked || review ? (
          <section className="reply">
            <div className="replyBar">
              <h3 ref={reviewHeading} tabIndex={-1}>
                {approved ? (
                  <>
                    <Check /> Approved · Not sent
                  </>
                ) : pending ? (
                  m.canReview ? (
                    "Your approval requested"
                  ) : (
                    "Awaiting " + m.creator + "’s approval"
                  )
                ) : (
                  "Review reply"
                )}
                {" · v"}
                {draftVersion(m.edit)}
              </h3>
            </div>
            <Addresses reply={reply} from={from} subject={m.subject} />
            {changedRecipient && <p>Recipient changed. Check the greeting and terms before continuing.</p>}
            <MessageBody reply={reply} />
            <Files files={reply.files} />
            {approved && m.canCompose && (!m.integrated || m.delivery?.enabled) && (
              <label>
                <input
                  type="checkbox"
                  checked={expectResponse}
                  onChange={(event) => setExpectResponse(event.target.checked)}
                />{" "}
                Expect a response from {m.brand}
              </label>
            )}
            <div className="tools">
              {reply.text.trim() && <CopyReply text={reply.text} />}
              {pending && m.canReview && (
                <Button variant="secondary" size="sm" onClick={() => decide("changes")}>
                  Request changes
                </Button>
              )}
              {pending && m.canCompose && (
                <Button variant="secondary" size="sm" onClick={() => decide("withdraw")}>
                  Withdraw request
                </Button>
              )}
              {!pending && m.canCompose && (
                <button
                  type="button"
                  className="plain"
                  onClick={() => {
                    if (approved) decide("edit");
                    else {
                      setOpen(true);
                      setReview(false);
                      focus();
                    }
                  }}
                >
                  {approved ? "Edit reply" : "Back to editing"}
                </button>
              )}
              {approved && m.canCompose && m.delivery?.enabled && (
                <MailboxAction m={m} sending expectResponse={expectResponse} />
              )}
              {approved && m.canCompose && !m.integrated && (
                <Button size="sm" onClick={send}>
                  Send · Demo
                </Button>
              )}
              {review && request && m.canRequest && (
                <Button size="sm" onClick={() => decide("request")}>
                  Request approval
                </Button>
              )}
              {(m.canReview || (review && !request)) && (
                <Button size="sm" onClick={() => decide("approve")}>
                  Approve reply
                </Button>
              )}
              {review && request && !m.canRequest && <p>Reviewer unavailable. Restore access in Settings.</p>}
            </div>
          </section>
        ) : (
          editing && (
            <section className="reply editorPanel" aria-label="Your reply">
              <div className="addressRow">
                <span>From</span>
                <span>{from}</span>
              </div>
              <div className="addressRow">
                <label>
                  To
                  <input
                    aria-label="To"
                    type="email"
                    required
                    multiple
                    value={reply.to}
                    onChange={(e) => update({ ...reply, to: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.preventDefault();
                    }}
                  />
                </label>
                {!cc && !reply.cc && (
                  <button type="button" className="plain" onClick={() => setCc(true)}>
                    Cc
                  </button>
                )}
                {!bcc && !reply.bcc && (
                  <button type="button" className="plain" onClick={() => setBcc(true)}>
                    Bcc
                  </button>
                )}
              </div>
              {changedRecipient && (
                <div className="recipientNotice">
                  <span>
                    {m.analysisState === "ready"
                      ? "Writing assistant paused for a different recipient."
                      : "Recipient changed."}{" "}
                    Check the greeting and terms.
                  </span>
                  <button type="button" className="plain" onClick={() => update({ ...reply, to: m.address })}>
                    Use {m.address}
                  </button>
                </div>
              )}
              {(["cc", "bcc"] as const).map(
                (field) =>
                  ((field === "cc" ? cc : bcc) || reply[field]) && (
                    <div key={field} className="addressRow">
                      <label>
                        {field === "cc" ? "Cc" : "Bcc"}
                        <input
                          type="email"
                          multiple
                          value={reply[field] ?? ""}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.preventDefault();
                          }}
                          onChange={(e) => update({ ...reply, [field]: e.target.value })}
                        />
                      </label>
                    </div>
                  ),
              )}
              <div
                className="editor rich"
                contentEditable
                suppressContentEditableWarning
                ref={editor}
                role="textbox"
                aria-label="Reply draft"
                aria-multiline="true"
                data-placeholder="Write your reply…"
                onDrop={(e) => e.preventDefault()}
                onPaste={(e) => {
                  e.preventDefault();
                  document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
                }}
                onInput={(e) => {
                  setUndo(undefined);
                  const body = e.currentTarget;
                  update({ ...reply, text: body.innerText, html: clean(body.innerHTML) });
                }}
              />
              <input
                ref={picker}
                hidden
                type="file"
                multiple
                onChange={(e) => {
                  update({
                    ...reply,
                    files: [...(reply.files ?? []), ...Array.from(e.target.files ?? [])],
                  });
                  e.target.value = "";
                }}
              />
              <Files
                files={reply.files}
                remove={(i) => update({ ...reply, files: reply.files?.filter((_, index) => index !== i) })}
              />
              <div className="tools composeTools">
                <FormatTools attach={m.integrated ? undefined : () => picker.current?.click()} />
                {m.assistant && m.analysisState === "ready" && (
                  <button
                    type="button"
                    className="plain"
                    disabled={changedRecipient}
                    onClick={() => setAssistant(true)}
                  >
                    <Sparkles /> Writing assistant
                  </button>
                )}
                {undo && (
                  <button
                    type="button"
                    className="plain"
                    onClick={() => {
                      const value = { ...reply, text: undo.text, html: undo.html };
                      showBody(value);
                      update(value);
                      setUndo(undefined);
                      focus();
                    }}
                  >
                    <Undo2 /> Undo insertion
                  </button>
                )}
              </div>
              <div className="tools sendTools">
                <Button size="sm" disabled={!active} type="submit">
                  Review reply
                </Button>
                {active && (
                  <small role="status">
                    {m.integrated ? "Draft" : "Draft saved"} · v{draftVersion(m.edit)}
                  </small>
                )}
                <button
                  className="plain"
                  type="button"
                  title="Discard draft"
                  aria-label="Discard draft"
                  onClick={() => {
                    if (
                      active &&
                      !window.confirm(
                        "Discard this draft? You can restore it from History until you reload the page.",
                      )
                    )
                      return;
                    reset();
                    if (m.edit.draft || m.edit.restoreWait) save({ action: "discard" });
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            </section>
          )
        )}
      </form>
      {assistant && (
        <WritingAssistant
          m={m}
          defaultTone={defaultTone}
          dismiss={() => setAssistant(false)}
          insert={(suggestion) => {
            const text = reply.text.trim() ? reply.text + "\n\n" + suggestion : suggestion;
            const el = document.createElement("div");
            el.textContent = suggestion;
            const value = {
              ...reply,
              text,
              html: reply.html && reply.text.trim() ? reply.html + "<br><br>" + el.innerHTML : undefined,
            };
            setAssistant(false);
            setUndo(reply);
            showBody(value);
            update(value);
            focus();
          }}
        />
      )}
    </>
  );
}
