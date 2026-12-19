import styles from "./components/ui/Identity.module.css";

export default function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <a className={compact ? styles.compact : styles.brand} href="/">
      <img src="/mark.svg" alt="" />
      Deal Desk
    </a>
  );
}
