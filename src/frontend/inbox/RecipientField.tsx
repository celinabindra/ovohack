import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { addresses, mailboxes, recipientError, usedAddresses } from "./recipients";
import type { ReplyData } from "../models/reply";
import type { Contact, RecipientFieldName } from "../models/email";

type Props = {
  field: RecipientFieldName;
  contacts: Contact[];
  reply: ReplyData;
  onChange: (value: string) => void;
  children?: ReactNode;
};

export function RecipientField({ field, contacts, reply, onChange, children }: Props) {
  const label = { to: "To", cc: "Cc", bcc: "Bcc" }[field];
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const selected = addresses(reply[field]);
  const used = usedAddresses(reply);
  const options = contacts.filter(({ name, address }) =>
    !used.includes(address.toLowerCase()) &&
    (name + " " + address).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const expanded = open && options.length > 0;
  const error = recipientError(reply, field);
  useLayoutEffect(() => input.current?.setCustomValidity(error), [error]);
  useLayoutEffect(() => {
    if (expanded && index >= 0) document.getElementById(id + "-" + index)?.scrollIntoView({ block: "nearest" });
  }, [expanded, index, id]);

  function commit(value: string) {
    const added = mailboxes(value).map((person) => person.address);
    if (added.length) onChange([...selected, ...added].join(", "));
    setQuery("");
    setIndex(-1);
    setOpen(false);
  }

  return (
    <div className="addressRow">
      <label htmlFor={id}>{label}</label>
      <div className="recipientList">
        {selected.map((address, i) => (
          <span className="recipientChip" key={i}>
            {address}
            <button
              className="plain"
              type="button"
              aria-label={"Remove " + address + " from " + label}
              onClick={() => {
                onChange(selected.filter((_, j) => i !== j).join(", "));
                input.current?.focus();
              }}
            >
              <X />
            </button>
          </span>
        ))}
        <input
          id={id}
          ref={input}
          type="text"
          inputMode="email"
          autoFocus={field !== "to" && !selected.length}
          autoComplete="off"
          spellCheck={false}
          placeholder={selected.length ? "" : "Add recipient"}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? id + "-list" : undefined}
          aria-activedescendant={expanded && options[index] ? id + "-" + index : undefined}
          aria-required={field === "to"}
          value={query}
          onFocus={() => setOpen(true)}
          onBlur={() => commit(query)}
          onPaste={(event) => {
            const text = event.clipboardData.getData("text");
            if (!query && /[,;<\r\n]/.test(text)) {
              event.preventDefault();
              commit(text);
            }
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(-1);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            const key = event.key;
            if (key === "Escape") {
              setOpen(false);
              setIndex(-1);
            } else if (options.length && (key === "ArrowDown" || key === "ArrowUp")) {
              event.preventDefault();
              setOpen(true);
              if (key === "ArrowDown") setIndex((index + 1) % options.length);
              else setIndex(index <= 0 ? options.length - 1 : index - 1);
            } else if (key === "Enter" || key === "," || key === ";") {
              event.preventDefault();
              commit(expanded && options[index] ? options[index].address : query);
            }
          }}
        />
        {expanded && (
          <div id={id + "-list"} role="listbox" aria-label="People in this inquiry" className="recipientOptions">
            {options.map(({ name, address }, i) => (
              <div
                key={address}
                id={id + "-" + i}
                role="option"
                aria-selected={index === i}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => commit(address)}
              >
                {name && <strong>{name}</strong>} {address}
              </div>
            ))}
          </div>
        )}
        {error && selected.length > 0 && <span role="alert">{error}</span>}
      </div>
      {children}
    </div>
  );
}
