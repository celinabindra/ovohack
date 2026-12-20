import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import fields from "./Fields.module.css";
import styles from "./MoneyInput.module.css";

type Props = {
  label: string;
  amount: string;
  currency: string;
  currencies: string[];
  errorId?: string;
  onAmount: (amount: string) => void;
  onCurrency: (currency: string) => void;
};

const names = new Intl.DisplayNames("en", { type: "currency" });

function displayAmount(amount: string, currency: string) {
  if (!/^(0|[1-9]\d*)(\.\d+)?$/.test(amount)) return amount;
  const digits = currency
    ? new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2
    : 2;
  const [whole, fraction = ""] = amount.split(".");
  // Never round away a precision error or write display separators back to the draft.
  if (fraction.length > digits) return amount;
  return BigInt(whole).toLocaleString("en-US") + (digits ? "." + fraction.padEnd(digits, "0") : "");
}

function CurrencyPicker({ label, currency, currencies, onCurrency, errorId }: Omit<Props, "amount" | "onAmount">) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const search = query.trim().toLowerCase();
  const options = open ? currencies.filter((code) =>
    !search || code.toLowerCase().includes(search) || names.of(code)?.toLowerCase().includes(search),
  ) : [];

  useLayoutEffect(() => {
    const popup = menu.current;
    if (!popup) return;
    const field = popup.parentElement!;
    function position() {
      const rect = field.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom;
      const above = below < 260 && rect.top > below;
      Object.assign(popup!.style, {
        width: rect.width + "px",
        left: rect.left + "px",
        top: above ? "auto" : rect.bottom + 4 + "px",
        bottom: above ? window.innerHeight - rect.top + 4 + "px" : "auto",
        maxHeight: Math.min(260, (above ? rect.top : below) - 8) + "px",
      });
    }
    position();
    popup.showPopover();
    popup.querySelector("input")!.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    menu.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, query, open]);

  function close(code?: string) {
    trigger.current?.focus({ preventScroll: true });
    setOpen(false);
    if (code) onCurrency(code);
  }

  return (
    <>
      <button
        ref={trigger}
        className={styles.currency}
        type="button"
        aria-label={label + " currency, " + (currency || "choose currency")}
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        onMouseDown={(event) => {
          if (open) event.preventDefault();
        }}
        onClick={() => {
          setQuery("");
          setIndex(currencies.indexOf(currency));
          setOpen(!open);
        }}
      >
        {currency || "Currency"} <ChevronDown aria-hidden />
      </button>
      {open && (
        <div
          ref={menu}
          popover="manual"
          className={styles.menu}
          onBlur={() => setOpen(false)}
        >
          <label className={styles.search}>
            <Search aria-hidden />
            <input
              role="combobox"
              aria-label="Search currencies"
              placeholder="Search currencies"
              autoComplete="off"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls={id}
              aria-activedescendant={options[index] ? id + index : undefined}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setIndex(0);
              }}
              onKeyDown={(event) => {
                const key = event.key;
                if (!["ArrowDown", "ArrowUp", "Escape", "Enter"].includes(key)) return;
                event.preventDefault();
                event.stopPropagation();
                if (key === "Escape") close();
                else if (key === "Enter") {
                  if (options[index]) close(options[index]);
                } else if (options.length) {
                  const last = options.length - 1;
                  setIndex(key === "ArrowDown" ? (index < last ? index + 1 : 0) : (index > 0 ? index - 1 : last));
                }
              }}
            />
          </label>
          <div id={id} role="listbox" aria-label={label + " currency"} className={styles.options}>
            {options.map((code, i) => (
              <div
                key={code}
                id={id + i}
                role="option"
                aria-selected={currency === code}
                data-active={i === index}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => close(code)}
              >
                <b>{code}</b> <span>{names.of(code)}</span>
                {currency === code && <Check aria-hidden />}
              </div>
            ))}
          </div>
          {!options.length && <div role="status" className={styles.empty}>No currencies found</div>}
        </div>
      )}
    </>
  );
}

export function MoneyInput({ label, amount, currency, currencies, errorId, onAmount, onCurrency }: Props) {
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const allowed = currencies.includes(currency);
  useLayoutEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  return (
    <div data-money="" className={fields.field + " " + styles.money}>
      <input
        ref={input}
        aria-label={label}
        aria-invalid={allowed && errorId ? true : undefined}
        aria-describedby={allowed ? errorId : undefined}
        inputMode="decimal"
        placeholder="Amount"
        value={editing ? amount : displayAmount(amount, allowed ? currency : "")}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(event) => onAmount(event.target.value)}
      />
      {allowed && currencies.length === 1 ? (
        <span className={styles.currency}>{currency}</span>
      ) : (
        <CurrencyPicker label={label} currency={currency} currencies={currencies}
          onCurrency={onCurrency} errorId={allowed ? undefined : errorId} />
      )}
    </div>
  );
}
