import { Link } from "react-router";
import styles from "./components/ui/Identity.module.css";

export default function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link className={compact ? styles.compact : styles.brand} to="/">
      <img src="/mark.svg" alt="" />
      Deal Desk
    </Link>
  );
}
