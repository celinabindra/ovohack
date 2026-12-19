import { Addresses, clean, Files, MessageBody } from "./EmailMessage";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  Paperclip,
  ChevronDown,
  Check,
  Copy,
  RefreshCw,
  Reply,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { Button, Input, Select } from "../components/ui";
import { suggestReply } from "../services/workspace";
import { tones, type ReplyData, type Edit, type Mail } from "./model";

type Props = {
  m: Mail;
  solo: boolean;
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
            <Select
              label="Reply intent"
              value={intent}
              onChange={(e) => setIntent(e.target.value)}
              required
            >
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
          <div
            className="suggestion prose"
            aria-label="Suggestion preview"
            role="region"
            aria-live="polite"
          >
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

function FormatTools({ attach }: { attach: () => void }) {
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
      <button
        className="plain"
        title="Attach files"
        aria-label="Attach files"
        type="button"
        onClick={attach}
      >
        <Paperclip />
      </button>
    </div>
  );
}

export function ReplyComposer({ m, defaultTone, save, solo }: Props) {
  const [assistant, setAssistant] = useState(false);
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [undo, setUndo] = useState<ReplyData>();
  const [blank, setBlank] = useState<ReplyData>({ text: "", to: m.address });
  const [cc, setCc] = useState(false);
  const [bcc, setBcc] = useState(false);
  const [options, setOptions] = useState(false);
  const editor = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const reply = m.edit.draft ?? blank;
  const from = m.creator + " <" + m.creatorAddress + ">";
  const approved = m.status === "Approved";
  const pending = m.status === "Needs review" && !!m.edit.draft;
  const locked = approved || pending;
  const editing = !locked && !review && (open || !!m.edit.draft);
  const request = m.approvalRequired && !(approved && m.edit.approvedBy === "creator");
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
      editor.current?.focus({ preventScroll: true });
      form.current?.scrollIntoView({ block: "nearest" });
    });
  }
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
    setOptions(false);
    setUndo(undefined);
    setBlank({ text: "", to: m.address });
    setCc(false);
    setBcc(false);
  }
  function deliver() {
    if (!active || (pending && request)) return;
    if (
      !request &&
      changedRecipient &&
      !window.confirm(
        `Send this simulated reply to ${reply.to}? The original sender was ${m.address}. Check the greeting, terms and attachments before continuing.`,
      )
    )
      return;
    reset();
    if (request) {
      save({ draft: reply, status: "Needs review", read: true });
    } else {
      const sent = [...(m.edit.sent ?? []), { ...reply, from, sentAt: new Date().toISOString() }];
      save(
        { sent, draft: undefined, approvedBy: undefined, status: "Sent", read: true },
        "Sent · Demo. Find replies in All → Filter conversations → Sent.",
      );
    }
    requestAnimationFrame(() => form.current?.scrollIntoView({ block: "nearest" }));
  }
  const label = request ? "Request approval" : "Send";
  return (
    <>
      <form
        className="compose"
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          if ((e.nativeEvent as SubmitEvent).submitter && editing) deliver();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOptions(false);
        }}
      >
        {locked || review ? (
          <section className="reply">
            <div className="replyBar">
              <h3 ref={reviewHeading} tabIndex={-1}>
                {approved ? (
                  <>
                    <Check /> Approved locally · Not sent
                  </>
                ) : pending ? (
                  "Awaiting creator approval"
                ) : (
                  "Review reply"
                )}
              </h3>
              {approved && (
                <Button size="sm" onClick={deliver}>
                  {label}
                </Button>
              )}
            </div>
            <Addresses reply={reply} from={from} />
            {changedRecipient && (
              <p>Recipient changed. Check the greeting and terms before continuing.</p>
            )}
            <MessageBody reply={reply} />
            <Files files={reply.files} />
            <div className="tools">
              {reply.text.trim() && <CopyReply text={reply.text} />}
              <button
                type="button"
                className="plain"
                onClick={() => {
                  if (locked) save({ draft: reply, approvedBy: undefined, status: "Priority" });
                  setOpen(true);
                  setReview(false);
                  focus();
                }}
              >
                {review ? "Back to editing" : "Edit reply"}
              </button>
              {review && request ? (
                <Button size="sm" onClick={deliver}>
                  {label}
                </Button>
              ) : (
                !approved &&
                !request && (
                  <Button
                    size="sm"
                    onClick={() => {
                      reset();
                      save({
                        draft: reply,
                        approvedBy: solo ? "creator" : "manager",
                        status: "Approved",
                        read: true,
                      });
                      requestAnimationFrame(() => reviewHeading.current?.focus());
                    }}
                  >
                    Approve reply
                  </Button>
                )
              )}
            </div>
          </section>
        ) : !editing ? (
          <div className="tools replyActions">
            <Button
              size="sm"
              onClick={() => {
                setOpen(true);
                focus();
              }}
            >
              <Reply /> Reply
            </Button>
          </div>
        ) : (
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
                  Writing assistant paused for a different recipient. Check the greeting and terms.
                </span>
                <button
                  type="button"
                  className="plain"
                  onClick={() => update({ ...reply, to: m.address })}
                >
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
              remove={(i) =>
                update({ ...reply, files: reply.files?.filter((_, index) => index !== i) })
              }
            />
            <div className="tools composeTools">
              <FormatTools attach={() => picker.current?.click()} />
              <button
                type="button"
                className="plain"
                disabled={changedRecipient}
                onClick={() => setAssistant(true)}
              >
                <Sparkles /> Writing assistant
              </button>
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
              <div
                className="sendGroup"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) setOptions(false);
                }}
              >
                <Button size="sm" disabled={!active} type="submit">
                  {label}
                </Button>
                <Button
                  size="sm"
                  disabled={!active}
                  aria-expanded={options}
                  aria-label="Send options"
                  onClick={() => setOptions(!options)}
                >
                  <ChevronDown />
                </Button>
                {options && active && (
                  <button
                    className="plain reviewOption"
                    type="button"
                    onClick={() => {
                      if (form.current?.reportValidity()) {
                        setReview(true);
                        setOptions(false);
                        requestAnimationFrame(() => reviewHeading.current?.focus());
                      }
                    }}
                  >
                    Review reply
                  </button>
                )}
              </div>
              {active && <small role="status">Draft saved</small>}
              <button
                className="plain"
                type="button"
                title="Discard draft"
                aria-label="Discard draft"
                onClick={() => {
                  if (active && !window.confirm("Discard this unsent draft?")) return;
                  reset();
                  if (m.edit.draft) save({ draft: undefined });
                }}
              >
                <Trash2 />
              </button>
            </div>
          </section>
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
              html:
                reply.html && reply.text.trim()
                  ? reply.html + "<br><br>" + el.innerHTML
                  : undefined,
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
