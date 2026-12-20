import { useId, type ReactNode } from "react";
import styles from "./Tabs.module.css";

type TabsProps<T extends string> = {
  label: string;
  items: readonly T[];
  dividerBefore?: T;
  value: T;
  onChange: (value: T) => void;
  count?: (value: T) => number;
  actions?: ReactNode;
  children: ReactNode;
};

export function Tabs<T extends string>({
  label,
  items,
  dividerBefore,
  value,
  onChange,
  count,
  actions,
  children,
}: TabsProps<T>) {
  const id = useId();
  const panel = id + "-panel";
  return (
    <>
      <div className={styles.bar}>
        <div className={styles.tabs} role="tablist" aria-label={label}>
          {items.map((item, i) => (
            <button
              type="button"
              key={item}
              className={item === dividerBefore ? styles.divided : undefined}
              id={id + i}
              role="tab"
              aria-selected={item === value}
              tabIndex={item === value ? 0 : -1}
              aria-controls={panel}
              onClick={() => onChange(item)}
              onKeyDown={(e) => {
                let next: number;
                switch (e.key) {
                  case "ArrowLeft":
                    next = (i + items.length - 1) % items.length;
                    break;
                  case "ArrowRight":
                    next = (i + 1) % items.length;
                    break;
                  case "Home":
                    next = 0;
                    break;
                  case "End":
                    next = items.length - 1;
                    break;
                  default:
                    return;
                }
                e.preventDefault();
                document.getElementById(id + next)?.focus();
                onChange(items[next]);
              }}
            >
              {item}
              {count && <span>{count(item)}</span>}
            </button>
          ))}
        </div>
        {actions}
      </div>
      <div role="tabpanel" id={panel} aria-labelledby={id + items.indexOf(value)} tabIndex={0}>
        {children}
      </div>
    </>
  );
}
