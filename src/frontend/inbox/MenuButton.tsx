import { useRef, type ReactNode } from "react";
export function MenuButton({
  label,
  icon,
  children,
}: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details
      className="popup"
      ref={ref}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        const menu = e.currentTarget;
        if (e.key === "Escape") {
          menu.open = false;
          menu.querySelector("summary")?.focus();
          return;
        }
        if (!menu.open || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
        const choices = Array.from(
          menu.querySelectorAll<HTMLButtonElement>(":scope > div > button[aria-pressed]:enabled"),
        );
        if (!choices.length) return;
        e.preventDefault();
        if (e.key === "ArrowUp") choices.reverse();
        const index = choices.findIndex((choice) => choice === e.target);
        choices[(index + 1) % choices.length].focus();
      }}
    >
      <summary aria-label={label} title={label}>
        {icon}
      </summary>
      <div
        onClick={(e) => {
          const item = (e.target as HTMLElement).closest("button,a");
          const menu = ref.current;
          if (!menu || !item) return;
          menu.open = false;
          if (item.hasAttribute("aria-pressed")) menu.querySelector("summary")?.focus();
        }}
      >
        {children}
      </div>
    </details>
  );
}
