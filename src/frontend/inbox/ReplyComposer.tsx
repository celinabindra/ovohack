import { MailboxAction } from "./MailboxAction";
import { Addresses, clean, MessageBody } from "./EmailMessage";
import { RecipientField } from "./RecipientField";
import { ReplySuggestion } from "./ReplySuggestion";
import { useLayoutEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  Check,
  Copy,
  Trash2,
} from "lucide-react";
import { Button } from "../components/ui";
import { draftVersion } from "./inquiryWorkflow";
import type { Contact } from "../models/email";
import type { ReplyData, OpenComposer } from "../models/reply";
import type { Edit, Inquiry } from "../models/inquiry";

type Props = {
  m: Inquiry;
  contacts: Contact[];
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

function FormatTools() {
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
    </div>
  );
}

export function ReplyComposer({ m, contacts, save, ref }: Props & { ref: Ref<OpenComposer> }) {
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const recipient = m.edit.inbound?.at(-1)?.address ?? m.address;
  const [blank, setBlank] = useState<ReplyData>({ text: "", to: recipient });
  const [cc, setCc] = useState(false);
  const [bcc, setBcc] = useState(false);
  const [expectResponse, setExpectResponse] = useState(true);
  const editor = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const reply = m.edit.draft ?? blank;
  const from = m.mailbox ?? "Draft only";
  const approved = m.edit.approval?.status === "approved";
  const pending = m.edit.approval?.status === "requested";
  const locked = approved || pending;
  const editing = !locked && !review && (open || !!m.edit.draft);
  const request = m.approvalRequired && !(approved && m.edit.approval?.by === "creator");
  const changedRecipient = reply.to.trim().toLowerCase() !== recipient.toLowerCase();
  const active = !!reply.text.trim();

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
  useImperativeHandle(ref, () => (recipients) => {
    if (!m.edit.draft) setBlank({ text: "", to: recipient, ...recipients });
    setOpen(true);
    focus();
  });
  function update(value: ReplyData) {
    setOpen(true);
    if (value.text.trim()) save({ draft: value });
    else {
      setBlank(value);
      if (m.edit.draft) save({ draft: undefined });
    }
  }
  function insertSuggestion(text: string) {
    const body = editor.current;
    if (!body || !editing || !m.canCompose) return;
    if (body.innerText.trim()) body.append(document.createElement("br"), document.createElement("br"));
    else body.replaceChildren();
    text.split(/\r?\n/).forEach((line, index) => {
      if (index) body.append(document.createElement("br"));
      body.append(document.createTextNode(line));
    });
    update({ ...reply, text: body.innerText, html: clean(body.innerHTML) });
    focus();
  }
  function reset() {
    setOpen(false);
    setReview(false);
    setExpectResponse(true);
    setBlank({ text: "", to: recipient });
    setCc(false);
    setBcc(false);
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
            {approved && m.canCompose && m.delivery?.enabled && (
              <label>
                <input
                  type="checkbox"
                  checked={expectResponse}
                  onChange={(event) => setExpectResponse(event.target.checked)}
                />{" "}
                Expect a response from {m.brand}
              </label>
            )}
            {approved && m.canCompose && !m.delivery?.enabled && (
              <p>Sending unavailable. Copy the approved reply to use it in your email account.</p>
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
              {review && request && !m.canRequest && <p>Reviewer unavailable. Restore access in Playbook.</p>}
            </div>
          </section>
        ) : (
          editing && (
            <section className="reply editorPanel" aria-label="Your reply">
              <div className="addressRow">
                <span>From</span>
                <span>{from}</span>
              </div>
              <RecipientField
                field="to"
                contacts={contacts}
                reply={reply}
                onChange={(to) => update({ ...reply, to })}
              >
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
              </RecipientField>
              {changedRecipient && (
                <div className="recipientNotice">
                  <span>
                    Recipient changed.{" "}
                    Check the greeting and terms.
                  </span>
                  <button type="button" className="plain" onClick={() => update({ ...reply, to: recipient })}>
                    Use {recipient}
                  </button>
                </div>
              )}
              {(["cc", "bcc"] as const).map(
                (field) =>
                  ((field === "cc" ? cc : bcc) || reply[field]) && (
                    <RecipientField
                      key={field}
                      field={field}
                      contacts={contacts}
                      reply={reply}
                      onChange={(value) => {
                        if (field === "cc") setCc(true);
                        else setBcc(true);
                        update({ ...reply, [field]: value });
                      }}
                    />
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
                  const body = e.currentTarget;
                  update({ ...reply, text: body.innerText, html: clean(body.innerHTML) });
                }}
              />
              <div className="tools composeTools">
                <FormatTools />
                {m.canCompose && <ReplySuggestion m={m} append={active} insert={insertSuggestion} />}
              </div>
              <div className="tools sendTools">
                <Button size="sm" disabled={!active} type="submit">
                  Review reply
                </Button>
                {active && (
                  <small role="status">
                    Draft · v{draftVersion(m.edit)}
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
    </>
  );
}
