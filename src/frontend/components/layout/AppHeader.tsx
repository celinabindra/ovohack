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

export function HeaderActions({ children }: { children: ReactNode }) {
  const actions = useOutletContext<HTMLDivElement>();
  return createPortal(children, actions);
}
