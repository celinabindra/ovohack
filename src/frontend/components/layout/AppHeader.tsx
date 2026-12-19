import { memo, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { useOutletContext } from "react-router";
import { Brand } from "../ui";
import { PageContainer } from "./PageContainer";
import styles from "./AppHeader.module.css";

export const AppHeader = memo(function AppHeader({ actions }: { actions: Ref<HTMLDivElement> }) {
  return (
    <header className={styles.header}>
      <PageContainer>
        <Brand />
        <div className={styles.actions} ref={actions} />
      </PageContainer>
    </header>
  );
});

export function HeaderActions({ children, preview = false }: { children: ReactNode; preview?: boolean }) {
  const actions = useOutletContext<HTMLDivElement>();
  if (preview) {
    return (
      <header className={styles.preview}>
        <PageContainer>
          <Brand compact />
          {children}
        </PageContainer>
      </header>
    );
  }
  return createPortal(children, actions);
}
