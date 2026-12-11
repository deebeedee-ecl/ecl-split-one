import type { ReactNode } from "react";
import { HubBootstrapProvider } from "./hub/_components/HubBootstrapProvider";
import { HubPersistentShell } from "./hub/_components/HubPersistentShell";

export default function HubLayout({ children }: { children: ReactNode }) {
  return (
    <HubBootstrapProvider>
      <HubPersistentShell>{children}</HubPersistentShell>
    </HubBootstrapProvider>
  );
}
