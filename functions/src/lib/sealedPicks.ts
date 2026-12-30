import { db } from "./economy";
import type { PricedMarketSelection } from "./pricing";

/**
 * Sealed (hidden) league picks. leagues/{id}/leagueBets is readable by every member, so
 * the bet carries no side, line, label or price; those sit in
 * leagues/{id}/sealedPicks/{betId}, readable by its owner only, until kickoff. Then every
 * sealed pick on the game opens at once, with one message in the league chat.
 */
export const sealedRef = (leagueId: string, betId: string) =>
  db.collection("leagues").doc(leagueId).collection("sealedPicks").doc(betId);

export function pickFieldsOf(p: PricedMarketSelection, potentialPayout: number) {
  return {
    market: p.market,
    selection: p.selection,
    side: p.side,
    line: p.line,
    label: p.label,
    teamName: p.teamName,
    teamAbbr: p.teamAbbr,
    teamColor: p.teamColor,
    opponentAbbr: p.opponentAbbr,
    odds: p.odds,
    potentialPayout,
  };
}

/** What the league sees until kickoff. Price and payout are left out too: they give the side away. */
export const SEALED_FIELDS = {
  market: null,
  selection: null,
  side: null,
  line: null,
  label: "Sealed pick",
  teamName: "Sealed pick",
  teamAbbr: "SEALED",
  teamColor: "#6B7280",
  opponentAbbr: "",
  odds: null,
  potentialPayout: null,
};

const PICK_KEYS = Object.keys(SEALED_FIELDS);
const listNames = (n: string[]) => (n.length < 2 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`);

/**
 * Opens every sealed pick on a game. Safe to repeat: each bet opens in its own transaction
 * and only while still sealed. Settlement and refunds call it first, so a missed kickoff
 * can never leave a bet that can't be graded.
 */
export async function revealSealedPicks(gameId: string, now = Date.now()): Promise<number> {
  const open = await db.collectionGroup("leagueBets").where("gameId", "==", gameId).where("sealed", "==", true).limit(500).get();
  const byLeague = new Map<string, Array<{ name: string; label: string }>>();
  for (const d of open.docs) {
    const leagueId = d.get("leagueId") as string;
    const shown = await db.runTransaction(async (tx) => {
      const league = db.collection("leagues").doc(leagueId);
      const sidesRef = league.collection("gameSides").doc(gameId);
      const chatRef = league.collection("messages").doc(`bet_${d.id}`);
      const [bet, secret, sides, chat] = await Promise.all([tx.get(d.ref), tx.get(sealedRef(leagueId, d.id)), tx.get(sidesRef), tx.get(chatRef)]);
      if (!bet.exists || bet.get("sealed") !== true || !secret.exists) return null;
      const pick = Object.fromEntries(PICK_KEYS.map((k) => [k, secret.get(k) ?? null]));
      tx.update(d.ref, { ...pick, sealed: false, revealedAt: now });
      tx.delete(secret.ref);
      if (chat.exists) tx.update(chatRef, { ...pick, potentialPayout: null, hidden: false, revealed: true });
      if (bet.get("status") === "pending") {
        const prev = (sides.get("entries") as Array<{ betId: string; side: string | null }> | undefined) ?? [];
        const name = bet.get("displayName") as string;
        const entries = [
          ...prev.filter((e) => e.betId !== d.id),
          {
            betId: d.id,
            uid: bet.get("uid") as string,
            name,
            displayName: name,
            side: pick.side as string | null,
            market: pick.market,
            selection: pick.selection,
            line: pick.line,
            label: pick.label,
            teamAbbr: pick.teamAbbr,
            stake: bet.get("stake") as number,
            payout: pick.potentialPayout,
            odds: pick.odds,
            lock: Boolean(bet.get("lock")),
          },
        ];
        tx.set(
          sidesRef,
          {
            gameId,
            leagueId,
            sport: bet.get("sport") ?? null,
            startsAt: bet.get("startsAt") ?? null,
            entries,
            home: entries.filter((e) => e.side === "home"),
            away: entries.filter((e) => e.side === "away"),
            updatedAt: now,
          },
          { merge: true }
        );
      }
      return { name: bet.get("displayName") as string, label: pick.label as string };
    });
    if (shown) byLeague.set(leagueId, [...(byLeague.get(leagueId) ?? []), shown]);
  }
  let n = 0;
  for (const [leagueId, picks] of byLeague) {
    n += picks.length;
    const text = `🔓 ${picks.length === 1 ? "Sealed pick" : `${picks.length} sealed picks`} revealed: ${listNames(picks.map((p) => `${p.name} on ${p.label}`))}`;
    await db.collection("leagues").doc(leagueId).collection("messages").doc(`reveal_${gameId}`).set({
      uid: "",
      name: "House Money",
      kind: "system",
      text: text.slice(0, 480),
      gameId,
      at: now,
      reactions: {},
      reactors: {},
    });
  }
  return n;
}
