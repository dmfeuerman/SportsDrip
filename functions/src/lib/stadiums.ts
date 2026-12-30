import { db, FieldValue } from "./economy";
import { nyDay } from "./streak";

/**
 * Stadium control: the clan whose members have won the most scoring picks on games at a
 * stadium this month holds it, and its emblem goes on the map.
 *
 *   maps/stadiums                            every holder in one document (one read draws the map)
 *   stadiums/{key}/holders/{month}_{clanId}  that clan's wins there this month
 *
 * Counts restart each month so a new clan always has a way in. A holder keeps the stadium
 * until another clan has more wins there than it does that month.
 */
export interface Venue {
  key: string;
  name: string;
  city: string | null;
  region: string | null;
  /** "NFL:KC": the usual home team, so the app can place a venue it doesn't know by name. */
  team: string | null;
}
export interface Holder {
  clanId: string;
  name: string;
  tag: string;
  icon: string;
  color: string;
  wins: number;
  month: string;
  since: number;
  venue: Venue;
}

export const stadiumMapRef = () => db.collection("maps").doc("stadiums");

/** Same slug as artifacts/mobile/lib/stadiums.ts. */
export const venueKey = (name: string): string =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

export function venueOf(game: FirebaseFirestore.DocumentSnapshot): Venue | null {
  const name = game.get("venue") as string | null | undefined;
  const key = name ? venueKey(name) : "";
  if (!name || !key) return null;
  const abbr = game.get("homeTeam.abbreviation") as string | undefined;
  return {
    key,
    name,
    city: (game.get("city") as string | null | undefined) ?? null,
    region: (game.get("region") as string | null | undefined) ?? null,
    team: abbr && !game.get("neutralSite") ? `${game.get("sport")}:${abbr}` : null,
  };
}

/** Counts a clan member's winning pick at a stadium. Reads now; returns the writes. */
export async function stadiumWin(
  tx: FirebaseFirestore.Transaction,
  venue: Venue,
  clan: FirebaseFirestore.DocumentSnapshot,
  startsAt: number,
  now: number,
  betId: string
): Promise<() => void> {
  const month = nyDay(startsAt).slice(0, 7);
  const mineRef = db.collection("stadiums").doc(venue.key).collection("holders").doc(`${month}_${clan.id}`);
  const [mine, map] = await Promise.all([tx.get(mineRef), tx.get(stadiumMapRef())]);
  const wins = ((mine.get("wins") as number | undefined) ?? 0) + 1;
  const held = map.get(`held.${venue.key}`) as Holder | undefined;
  const badge = { clanId: clan.id, name: clan.get("name") as string, tag: clan.get("tag") as string, icon: clan.get("icon") as string, color: clan.get("color") as string };
  const ours = held?.clanId === clan.id;
  // A win on an older month's game can't take a stadium already being contested this month.
  const theirs = !held ? 0 : held.month > month ? Infinity : held.month === month ? held.wins : 0;
  const takes = !ours && wins > theirs;
  return () => {
    tx.set(mineRef, { ...badge, month, wins, at: now });
    if (!takes && !(ours && held!.month <= month)) return;
    const next: Holder = { ...badge, wins, month, since: takes ? now : held!.since, venue };
    tx.set(stadiumMapRef(), { held: { [venue.key]: next } }, { merge: true });
    if (!takes) return;
    tx.set(clan.ref.collection("messages").doc(`take_${venue.key}_${betId}`), {
      uid: "", name: "", kind: "capture", at: now,
      text: held ? `We took ${venue.name} from ${held.name}` : `We claimed ${venue.name}`,
    });
    if (held) {
      tx.set(db.collection("clans").doc(held.clanId).collection("messages").doc(`lost_${venue.key}_${betId}`), {
        uid: "", name: "", kind: "system", at: now, text: `${badge.name} took ${venue.name}. Win there to take it back.`,
      });
    }
  };
}

/** A clan that no longer exists holds nothing. */
export async function releaseStadiums(clanId: string): Promise<void> {
  const map = await stadiumMapRef().get();
  const held = Object.entries((map.get("held") as Record<string, Holder> | undefined) ?? {}).filter(([, h]) => h.clanId === clanId);
  if (held.length) await stadiumMapRef().update(Object.fromEntries(held.map(([k]) => [`held.${k}`, FieldValue.delete()])));
}
