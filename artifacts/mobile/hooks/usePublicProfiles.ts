import { doc, onSnapshot } from "firebase/firestore";
import { useEffect, useState } from "react";
import type { PublicUser } from "@/lib/api";
import { getDb } from "@/lib/firebase";
import { DEMO, demoPublicProfiles } from "@/lib/demo";

/**
 * Public profile (name, avatar, outfit) for a set of uids, so league standings
 * and activity render members as their actual characters instead of a coloured
 * initial. Live: each profile is watched while on screen, so a change of
 * character or outfit shows straight away. Cached for the session so moving
 * between league screens shows everyone at once.
 */
const cache = new Map<string, { at: number; user: PublicUser | null }>();

export function usePublicProfiles(uids: string[]): Record<string, PublicUser> {
  const key = [...new Set(uids)].sort().join(",");
  const [, bump] = useState(0);

  useEffect(() => {
    const db = getDb();
    if (!db || !key) return;
    const unsubs = key
      .split(",")
      .slice(0, 50)
      .map((uid) =>
        onSnapshot(
          doc(db, "publicProfiles", uid),
          (snap) => {
            const d = snap.data() as Partial<PublicUser> | undefined;
            cache.set(uid, {
              at: Date.now(),
              user: d
                ? { uid, username: d.username ?? "", displayName: d.displayName ?? "", avatar: d.avatar!, equipped: d.equipped ?? {}, stats: d.stats, favoriteTeams: d.favoriteTeams ?? [], arenaTier: (d as { arena?: { tier?: string } }).arena?.tier }
                : null,
            });
            bump((n) => n + 1);
          },
          () => {
            if (!cache.has(uid)) cache.set(uid, { at: Date.now(), user: null });
          }
        )
      );
    return () => unsubs.forEach((u) => u());
  }, [key]);

  if (DEMO) return demoPublicProfiles;
  const out: Record<string, PublicUser> = {};
  for (const u of key ? key.split(",") : []) {
    const hit = cache.get(u)?.user;
    if (hit?.avatar) out[u] = hit;
  }
  return out;
}
