import githubIcon from "../../assets/icons/github.svg";
import instagramIcon from "../../assets/icons/instagram.svg";
import linkedinIcon from "../../assets/icons/linkedin.svg";
import { PageContainer } from "./PageContainer";
import styles from "./AppFooter.module.css";

export function AppFooter() {
  return (
    <footer className={styles.footer}>
      <PageContainer>
        <span>© 2026 Deal Desk</span>
        <a
          className={styles.socialLink}
          href="https://www.instagram.com/joinovo/"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="@joinovo on Instagram"
        >
          <img src={instagramIcon} alt="" width="18" height="18" />
          Instagram ↗
        </a>
        <a
          className={styles.socialLink}
          href="https://www.linkedin.com/company/89573617/"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img src={linkedinIcon} alt="" width="18" height="18" />
          LinkedIn ↗
        </a>
        <a
          className={styles.socialLink}
          href="https://github.com/celinabindra/ovohack"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img src={githubIcon} alt="" width="18" height="18" />
          GitHub ↗
        </a>
      </PageContainer>
    </footer>
  );
}
