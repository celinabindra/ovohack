import type { ComponentProps } from "react";
import { Link } from "react-router";
import styles from "./Button.module.css";

type Appearance = {
  variant?: "primary" | "secondary" | "contrast" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  className?: string;
};

function classes({ variant = "primary", size = "md", className = "" }: Appearance) {
  return [styles.button, styles[variant], styles[size], className].join(" ");
}

export function Button({
  variant,
  size,
  className,
  type = "button",
  disabled,
  ...props
}: Appearance & ComponentProps<"button">) {
  return (
    <button
      {...props}
      type={type}
      className={classes({ variant, size, className })}
      disabled={disabled || props["aria-busy"] === true || props["aria-busy"] === "true"}
    />
  );
}

export function ButtonLink({
  href,
  variant,
  size,
  className,
  ...props
}: Appearance & ComponentProps<"a"> & { href: string }) {
  return <Link to={href} {...props} className={classes({ variant, size, className })} />;
}
