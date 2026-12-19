import type { ReactNode } from "react";
import styles from "./Identity.module.css";

type BadgeProps = {
  children: ReactNode;
  variant?: "neutral" | "info" | "success" | "warning" | "danger";
  className?: string;
};

export function Badge({ children, variant = "neutral", className = "" }: BadgeProps) {
  return <span className={[styles.badge, styles[variant], className].join(" ")}>{children}</span>;
}

export function Avatar({
  name,
  color,
  warm = false,
}: {
  name: string;
  color?: string;
  warm?: boolean;
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, color ? 1 : 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden
      className={[styles.avatar, color ? styles.square : warm ? styles.warm : ""].join(" ")}
      style={{ backgroundColor: color }}
    >
      {initials}
    </span>
  );
}
