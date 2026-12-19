import { Columns3 } from "lucide-react";
import { MenuButton } from "./MenuButton";
import { activeFields, agreement, proposal, termText } from "./terms";
import { Avatar } from "../components/ui";
import { StarButton } from "./StarButton";
import { MailTime } from "./MailTime";
import { inquiryStatus, replyStatus, type Edit, type Inquiry } from "./model";

type Props = {
  list: Inquiry[];
  extra: Map<string, string>;
  columns: string[];
  selected: string;
  showCreator: boolean;
  table: boolean;
  choose: (m: Inquiry) => void;
  save: (m: Inquiry, patch: Edit) => void;
};

export const defaultColumns = ["Brand", "Creator", "Status", "Offer", "Last email"];
const optionalColumns = [
  "Assigned to",
  "Type",
  "Deal stage",
  "Reply status",
  "Publication date",
  "Delivery deadline",
  "Deliverables",
  "Created date",
];

export function extraColumns(records: Inquiry[]) {
  const extra = new Map<string, string>();
  for (const { commercial } of records) {
    for (const field of commercial.template.fields) {
      if (!field.retired && !["base_fee", "publication", "deliverables"].includes(field.key))
        extra.set("term:" + field.key, field.label);
    }
  }
  return extra;
}

export function ColumnChooser({
  columns,
  change,
  showCreator,
  extra,
}: {
  columns: string[];
  change: (keys: string[]) => void;
  showCreator: boolean;
  extra: Map<string, string>;
}) {
  return (
    <MenuButton label="Choose columns" icon={<Columns3 />}>
      <div className="filterMenu" tabIndex={-1}>
        <div className="filterTitle">
          <strong>Columns</strong>
          <button onClick={() => change(defaultColumns)}>Reset</button>
        </div>
        <label>
          <input type="checkbox" disabled checked /> Inquiry
        </label>
        {[...defaultColumns, ...optionalColumns, ...extra.keys()].map((key) =>
          key === "Creator" && !showCreator ? null : (
            <label key={key}>
              <input
                type="checkbox"
                checked={columns.includes(key)}
                onChange={(event) =>
                  change(event.target.checked ? [...columns, key] : columns.filter((item) => item !== key))
                }
              />
              {extra.get(key) ?? key}
            </label>
          ),
        )}
      </div>
    </MenuButton>
  );
}

function Mention({ value }: { value: string }) {
  return (
    <span className="mention" title="Quoted from the email. Verify in Commercial terms.">
      {value} <small>In email</small>
    </span>
  );
}

function Offer({ m }: { m: Inquiry }) {
  if (m.verifiedOffer) return <b>{m.verifiedOffer}</b>;
  if (m.mentionedOffer) return <Mention value={m.mentionedOffer} />;
  if (m.commercial.multiple) return "Multiple options";
  return null;
}

function cell(m: Inquiry, key: string) {
  switch (key) {
    case "Brand":
      return (
        <span className="tableBrand">
          <Avatar name={m.brand} color={m.color} />
          {m.brand}
        </span>
      );
    case "Creator":
      return m.creator || "Unassigned";
    case "Status":
      return inquiryStatus(m);
    case "Offer":
      return m.verifiedOffer || m.mentionedOffer || m.commercial.multiple ? <Offer m={m} /> : null;
    case "Assigned to":
      return m.handler;
    case "Type":
      return m.kind;
    case "Deal stage":
      return m.edit.stage;
    case "Reply status":
      return replyStatus(m);
    case "Publication date":
      return m.date || (m.publicationMention && <Mention value={m.publicationMention} />);
    case "Delivery deadline":
      return m.deliveryDate || (m.deliveryMention && <Mention value={m.deliveryMention} />);
    case "Last email":
      return <MailTime date={m.lastActivity} compact />;
    case "Created date":
      return <MailTime date={m.received} compact />;
    default: {
      const fieldKey = key === "Deliverables" ? "deliverables" : key.slice(5);
      const p = agreement(m.commercial) ?? proposal(m.commercial);
      if (p.withdrawn || (m.commercial.multiple && p.position !== "agreement")) return;
      const field = activeFields(p).find((f) => f.key === fieldKey);
      const entry = p.entries[fieldKey];
      if (!field || !entry) return;
      if (entry.status === "verified") return termText(field, entry);
      if (entry.status === "suggested" && entry.source?.kind === "email")
        return <Mention value={entry.source.quote} />;
    }
  }
}

function Signals({ m }: { m: Inquiry }) {
  return (
    <>
      {m.status === "Junk" && <span className="mailFlag">Junk</span>}
      {m.flagged && <span className="mailFlag warning">Sender flagged</span>}
    </>
  );
}

export function InquiryList({ list, columns, extra, selected, showCreator, table, choose, save }: Props) {
  const visible = columns.filter(
    (key) => (key !== "Creator" || showCreator) && (!key.startsWith("term:") || extra.has(key)),
  );
  const star = (m: Inquiry) => <StarButton m={m} save={(patch) => save(m, patch)} />;
  if (table)
    return (
      <div className="tableScroll">
        <table className="inquiryTable" aria-label="Inquiries">
          <thead>
            <tr>
              <th aria-label="Starred" />
              <th>Inquiry</th>
              {visible.map((key) => (
                <th key={key}>{extra.get(key) ?? key}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((m) => (
              <tr
                key={m.id}
                className={m.unread ? "unread" : ""}
                onClick={(event) => {
                  if (!(event.target as HTMLElement).closest("button")) choose(m);
                }}
              >
                <td>{star(m)}</td>
                <th scope="row">
                  <button className="tableSubject" aria-current={m.id === selected} onClick={() => choose(m)}>
                    <span aria-label={m.unread ? "Unread, #" + m.number : undefined}>
                      #{m.number}
                      <Signals m={m} />
                    </span>
                    {m.subject}
                  </button>
                </th>
                {visible.map((key) => (
                  <td key={key}>{cell(m, key) || "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return list.map((m) => (
    <div className="item" key={m.id}>
      <button className="conversation" aria-pressed={m.id === selected} onClick={() => choose(m)}>
        <Avatar name={m.brand} color={m.color} />
        <span className={m.unread ? "summary unread" : "summary"}>
          <span className="rowIdentity">
            <strong aria-label={m.unread ? "Unread, " + m.brand : undefined}>{m.brand}</strong>
            <span>#{m.number}</span>
            <MailTime date={m.lastActivity} compact />
          </span>
          <span className="rowSubject" title={m.subject}>
            {m.subject}
          </span>
          {showCreator && (
            <span className="rowCreator">
              {m.creator ? "Creator · " + m.creator : "Creator · Unassigned"}
            </span>
          )}
          <span className="rowOutcome">
            <span className="inquiryStatus">
              {inquiryStatus(m)}
              <Signals m={m} />
              {!m.flagged && m.status !== "Junk" && replyStatus(m) && (
                <span className="mailFlag">{replyStatus(m)}</span>
              )}
            </span>
            <Offer m={m} />
          </span>
        </span>
      </button>
      {star(m)}
    </div>
  ));
}
