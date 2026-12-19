import githubIcon from "../../assets/icons/github.svg";
import { PageContainer } from "./PageContainer";
import styles from "./AppFooter.module.css";

export function AppFooter() {
  return (
    <footer className={styles.footer}>
      <PageContainer>
        <span>© 2026 Deal Desk</span>
        <a className={styles.githubLink} href="https://github.com/celinabindra/ovohack">
          <img src={githubIcon} alt="" width="18" height="18" />
          GitHub ↗
        </a>
      </PageContainer>
    </footer>
  );
}
