import type { ComponentProps, ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import styles from "./Fields.module.css";

type Field = { label: string; icon?: ReactNode; className?: string };

export function Input({ label, icon, className = "", ...props }: Field & ComponentProps<"input">) {
  return (
    <label className={[styles.field, styles.input, className].join(" ")}>
      {icon}
      <input {...props} aria-label={label} />
    </label>
  );
}

export function Select({
  label,
  icon,
  className = "",
  ...props
}: Partial<Field> & Omit<ComponentProps<"select">, "multiple" | "size">) {
  return (
    <span className={[styles.select, className].join(" ")}>
      {icon}
      <select aria-label={label} {...props} />
      <ChevronDown aria-hidden />
    </span>
  );
}
