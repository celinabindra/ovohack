import DOMPurify from "dompurify";
import { downloadFile as fetchFile } from "../services/apiClient";
import { useState, useId, type Ref } from "react";
import { ChevronDown, Download, File as FileIcon, FileImage, FileText, Paperclip, X } from "lucide-react";
import { Avatar } from "../components/ui";
import { MailTime, fullTimestamp } from "./MailTime";
import { mailboxes } from "./recipients";
import type { Inquiry } from "../models/inquiry";
import type { ReplyData } from "../models/reply";
import type { ThreadMessageView } from "../models/email";

export function clean(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ["strong", "b", "i", "em", "u", "div", "br", "p", "ol", "ul", "li", "a"],
    ALLOWED_ATTR: ["href"],
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
  });
}

export function MessageBody({ reply, highlight = "" }: { reply: ReplyData; highlight?: string }) {
  const offset = reply.text.indexOf(highlight);
  if (highlight && offset >= 0) {
    return (
      <p className="prose">
        {reply.text.slice(0, offset)}
        <mark>{highlight}</mark>
        {reply.text.slice(offset + highlight.length)}
      </p>
    );
  }
  return reply.html ? (
    <div className="prose rich" dangerouslySetInnerHTML={{ __html: clean(reply.html) }} />
  ) : (
    <p className="prose">{reply.text}</p>
  );
}

function fileSize(bytes: number) {
  if (bytes < 1000) return bytes + " B";
  const unit = bytes >= 1e9 ? "GB" : bytes >= 1e6 ? "MB" : "KB";
  const divisor = { KB: 1e3, MB: 1e6, GB: 1e9 }[unit];
  return Number((bytes / divisor).toFixed(1)) + " " + unit;
}

function downloadFile(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function Files({ files, remove }: { files?: File[]; remove?: (i: number) => void }) {
  if (!files?.length) return null;
  return (
    <ul className="attachments" aria-label="Attachments">
      {files.map((file, i) => {
        const extension = file.name.match(/.\.([a-z0-9]+)$/i)?.[1].toUpperCase();
        const Icon = file.type.startsWith("image/")
          ? FileImage
          : file.type.startsWith("text/") || extension === "PDF"
            ? FileText
            : FileIcon;
        return (
          <li className="attachment" key={i}>
            <button
              type="button"
              className="attachmentDownload"
              title={"Download " + file.name}
              aria-label={"Download " + file.name}
              onClick={() => downloadFile(file)}
            >
              <Icon />
              <span>
                <strong>{file.name}</strong>
                <small>{fileSize(file.size)}</small>
              </span>
              <Download />
            </button>
            {remove && (
              <button
                type="button"
                className="plain"
                aria-label={"Remove " + file.name}
                onClick={() => remove(i)}
              >
                <X />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Addresses({
  reply,
  from,
  subject,
  date,
}: {
  reply: ReplyData;
  from: string;
  subject?: string;
  date?: string;
}) {
  return (
    <dl className="envelope">
      <dt>From</dt>
      <dd>{from}</dd>
      <dt>To</dt>
      <dd>{reply.to || "Undisclosed recipients"}</dd>
      {reply.cc && (
        <>
          <dt>Cc</dt>
          <dd>{reply.cc}</dd>
        </>
      )}
      {reply.bcc && (
        <>
          <dt>Bcc</dt>
          <dd>{reply.bcc}</dd>
        </>
      )}
      {date && (
        <>
          <dt>Date</dt>
          <dd>{date}</dd>
        </>
      )}
      {subject && (
        <>
          <dt>Subject</dt>
          <dd>{subject}</dd>
        </>
      )}
    </dl>
  );
}

function attachments(item: { attachment?: string; brief?: string }) {
  return item.attachment && item.brief !== undefined
    ? [new File([item.brief], item.attachment, { type: "text/plain" })]
    : undefined;
}

export function threadMessages(m: Inquiry): ThreadMessageView[] {
  const earlier = (m.history ?? []).map((entry) => ({
    id: entry.id,
    sender: entry.sender,
    from: entry.sender + " <" + entry.address + ">",
    to: entry.recipient || (entry.outgoing ? m.sender + " <" + m.address + ">" : m.recipient),
    cc: entry.cc,
    outgoing: entry.outgoing,
    sentAt: entry.sentAt,
    text: entry.message,
    files: attachments(entry),
    attachments: entry.files?.map((file) => ({ ...file, uid: m.id })),
  }));
  const inquiry = {
    id: m.id,
    sender: m.sender,
    from: m.sender + " <" + m.address + ">",
    to: m.recipient,
    cc: m.cc,
    outgoing: false,
    sentAt: m.received.toISOString(),
    text: [m.greeting, m.message, m.signature].filter(Boolean).join("\n\n"),
    files: attachments(m),
    attachments: m.files?.map((file) => ({ ...file, uid: m.id })),
  };
  const replies = (m.edit.sent ?? []).map((reply) => ({
    ...reply,
    id: reply.id,
    sender: reply.from,
    to: reply.to === m.address ? inquiry.from : reply.to,
    outgoing: true,
  }));
  const incoming = (m.edit.inbound ?? []).map((entry) => ({
    ...inquiry,
    id: entry.id,
    to: entry.recipient ?? (mailboxes(m.recipient).length === 1 ? m.recipient : m.originalMailbox),
    cc: entry.cc,
    text: entry.message,
    sentAt: entry.sentAt,
    sender: entry.sender ?? inquiry.sender,
    from: entry.address ? (entry.sender ?? "") + " <" + entry.address + ">" : inquiry.from,
    files: undefined,
    attachments: entry.files?.map((file) => ({ ...file, uid: m.id })),
  }));
  return [...earlier, inquiry, ...replies, ...incoming].sort(
    (a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt),
  );
}

export function EmailMessage({
  message,
  subject,
  highlight,
  source,
}: {
  message: ThreadMessageView;
  subject: string;
  highlight?: string;
  source?: Ref<HTMLLIElement>;
}) {
  const detailsId = useId();
  const [error, report] = useState("");
  const to = mailboxes(message.to);
  const recipient = to[0]?.name;
  const others = to.length - 1 + mailboxes(message.cc).length;
  const sentAt = new Date(message.sentAt);
  return (
    <li className="emailMessage" ref={source}>
      <div className="messageHeader">
        <Avatar warm={!message.outgoing} name={message.sender} />
        <span className="messageIdentity">
          <b>{message.sender}</b>
          {message.outgoing && <span className="delivery">Sent</span>}
        </span>
        <span className="messageMeta">
          {(!!message.files?.length || !!message.attachments?.length) && <Paperclip aria-label="Attachment" />}
          <MailTime date={sentAt} />
        </span>
      </div>
      <div className="messageContent">
        <button className="recipients" popoverTarget={detailsId} title="Show message details">
          {recipient ? "to " + recipient + (others > 0 ? " +" + others : "") : "Recipient details"}
          <span className="recipientChevron">
            <ChevronDown />
          </span>
        </button>
        <div
          popover="auto"
          id={detailsId}
          className="messageDetails"
          role="group"
          aria-label="Message details"
        >
          <Addresses reply={message} from={message.from} subject={subject} date={fullTimestamp(sentAt)} />
        </div>
        <MessageBody reply={message} highlight={highlight} />
        <Files files={message.files} />
        {!!message.attachments?.length && <ul className="attachments">
          {message.attachments.map((file, index) => (
            <li key={file.attachmentId || `${file.messageId}-${index}`} className="attachment">
              <button className="attachmentDownload" onClick={async () => {
                report("");
                try {
                  const blob = await fetchFile(file.uid, file.messageId, index);
                  downloadFile(new File([blob], file.name));
                } catch (error) { report((error as Error).message); }
              }}>
                <FileIcon /><span><strong>{file.name}</strong><small>{fileSize(file.size)}</small></span><Download />
              </button>
            </li>
          ))}
        </ul>}
        {error && <p role="alert">{error}</p>}
      </div>
    </li>
  );
}
