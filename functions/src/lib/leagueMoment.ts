import type { Tx } from "./economy";
import { rankMembers, type LeagueLoanLike } from "./loanMath";

/**
 * The line under a league result that makes it about your friends: who you just passed,
 * or who is next above you and by how much, and whether they have a pick coming up.
 * Reads only. Null outside bankroll leagues, where the table isn't net worth.
 */
export async function leagueMoment(
  tx: Tx,
  league: FirebaseFirestore.DocumentSnapshot,
  loanDocs: FirebaseFirestore.QueryDocumentSnapshot[],
  uid: string,
  credit: number,
  now: number
): Promise<string | null> {
  if (((league.get("mode") as string | undefined) ?? "bankroll") !== "bankroll") return null;
  const members = Object.values((league.get("members") as Record<string, { uid: string; displayName: string; leagueTokens: number; joinedAt: number }> | undefined) ?? {});
  if (members.length < 2) return null;
  const loans = loanDocs.map((d) => d.data() as LeagueLoanLike);
  const rank = (add: number) =>
    rankMembers(members.map((m) => ({ uid: m.uid, joinedAt: m.joinedAt, leagueTokens: m.leagueTokens + (m.uid === uid ? add : 0) })), loans, now);
  const before = rank(0);
  const after = rank(credit);
  const at = after.findIndex((s) => s.uid === uid);
  if (at < 0) return null;
  const was = before.findIndex((s) => s.uid === uid);
  const nameOf = (id: string) => members.find((m) => m.uid === id)?.displayName ?? "a league-mate";
  const place = at + 1;

  let rival: string | null = null;
  let line: string;
  if (at < was && after[at + 1]) {
    rival = after[at + 1]!.uid;
    line = place === 1 ? `You passed ${nameOf(rival)} to take 1st.` : `You passed ${nameOf(rival)}. You're #${place} now.`;
  } else if (at > 0) {
    rival = after[at - 1]!.uid;
    const gap = Math.max(0, after[at - 1]!.netWorth - after[at]!.netWorth);
    line = `You're #${place}, ${gap.toLocaleString("en-US")} behind ${nameOf(rival)}.`;
  } else {
    rival = after[1]!.uid;
    const gap = Math.max(0, after[0]!.netWorth - after[1]!.netWorth);
    line = `You're 1st, ${gap.toLocaleString("en-US")} ahead of ${nameOf(rival)}.`;
  }

  const next = await tx.get(league.ref.collection("leagueBets").where("uid", "==", rival).where("status", "==", "pending").limit(20));
  const up = next.docs
    .filter((d) => ((d.get("startsAt") as number | null) ?? 0) > now)
    .sort((a, b) => (a.get("startsAt") as number) - (b.get("startsAt") as number))[0];
  if (!up) return line;
  const sealed = up.get("sealed") === true || up.get("hidden") === true;
  return `${line} ${nameOf(rival)} has ${sealed ? "a sealed pick" : (up.get("label") as string)} up next.`;
}
