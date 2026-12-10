import { useEffect, useRef, useState } from "react";
import { useHubBootstrap } from "../_components/HubBootstrapProvider";

type AvatarBatch = { avatars: Record<string, string> };

export function useDirectoryAvatars(players: readonly { id: string }[]) {
  const { accessToken } = useHubBootstrap();
  const session = useRef<{ controller: AbortController; requested: Set<string> } | null>(null);
  const [loaded, setLoaded] = useState<(AvatarBatch & { token: string }) | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();
    session.current = { controller, requested: new Set() };
    return () => {
      controller.abort();
      session.current = null;
    };
  }, [accessToken]);

  useEffect(() => {
    const cache = session.current;
    if (!accessToken || !cache) return;
    const { requested, controller } = cache;
    const ids = players.map((player) => player.id).filter((id) => !requested.has(id));
    if (!ids.length) return;
    for (const id of ids) requested.add(id);

    const { signal } = controller;
    async function load(token: string) {
      try {
        const response = await fetch("/api/hub/players/avatars", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ids }),
          signal,
        });
        if (!response.ok) throw new Error("Could not load directory avatars");
        const { avatars }: AvatarBatch = await response.json();
        if (signal.aborted) return;
        setLoaded((previous) => ({
          token,
          avatars: { ...(previous?.token === token ? previous.avatars : {}), ...avatars },
        }));
      } catch {
        for (const id of ids) requested.delete(id);
      }
    }
    void load(accessToken);
  }, [accessToken, players]);

  return loaded && loaded.token === accessToken ? loaded.avatars : undefined;
}
