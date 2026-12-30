import { db } from "./economy";

/**
 * publicProfiles/{uid}: what other players may see. users/{uid} is readable by its owner
 * only (it holds the balance, play limits and breaks); everything the app shows about
 * someone else reads this copy. Kept in step by the users/{uid} update trigger
 * (triggers/friendStreak.ts), and written at sign-up and on app open.
 */
const FIELDS = [
  "username", "displayName", "avatar", "equipped", "moves", "stats", "favoriteTeams",
  "level", "background", "ladder", "achievementCount", "punishment", "clan", "arena",
] as const;

export function publicFields(user: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(FIELDS.filter((k) => user[k] !== undefined).map((k) => [k, user[k]]));
}

export const publicProfileRef = (uid: string) => db.collection("publicProfiles").doc(uid);

/** True when something other players can see changed. */
export function publicChanged(before: Record<string, unknown> | undefined, after: Record<string, unknown>): boolean {
  return JSON.stringify(publicFields(before ?? {})) !== JSON.stringify(publicFields(after));
}
