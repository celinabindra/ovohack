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

export function Avatar({ name, warm = false }: { name: string; warm?: boolean }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return (
    <span aria-hidden className={[styles.avatar, warm ? styles.warm : ""].join(" ")}>
      {initials}
    </span>
  );
}
