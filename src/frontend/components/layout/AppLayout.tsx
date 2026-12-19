import { useState } from "react";
import { Outlet, ScrollRestoration } from "react-router";
import { AppHeader } from "./AppHeader";

export function AppLayout() {
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <AppHeader actions={setActions} />
      {actions && <Outlet context={actions} />}
      {actions && <ScrollRestoration />}
    </>
  );
}
