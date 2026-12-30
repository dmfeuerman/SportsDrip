import { logger } from "firebase-functions";
import { applyCredits, db } from "../lib/economy";
import { ARENA_TIERS, arenaPlayerRef, arenaTierOf, arenaWeekRef, botScores, rankGroup, weekKey, weekWindow, type ArenaTier, type BotStars, type GroupRow } from "../lib/arena";
import { clanRef, CPU_ID, newWar, pairClans, TROPHIES, WAR_CREDITS, WAR_MIN_PICKS, warRef, warSide, warTotals, warWinner, type ClanWar, type WarTotal } from "../lib/clans";
import { writeNotification } from "../lib/notify";
import { simpleNotification } from "../lib/notifyModel";

/**
 * Closes last week's Global League and clan wars, then opens this week's wars. Called by
 * the hourly leagueSweep, so a missed run is picked up by the next one. Safe to repeat.
 */
const HOUR = 3_600_000;
/** Late Sunday games get this long to finish before the week closes. */
const CLOSE_GRACE = 5 * HOUR;
/** If picks are still unsettled then, wait for them, but not past this. */
const CLOSE_LATEST = 24 * HOUR;
/** Clans nobody has opened for this long sit out. */
const CLAN_IDLE = 14 * 24 * HOUR;
const KEEP_WEEKS = 8;

export const ARENA_PRIZES = [2_000, 1_200, 600] as const;
export const ARENA_PRIZE_MIN_PICKS = 5;
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const n = (v: number) => v.toLocaleString("en-US");

export async function runArena(now = Date.now()): Promise<{ closed: number; wars: number }> {
  let closed = 0;
  const open = await db.collection("arenaWeeks").where("closedAt", "==", null).limit(10).get();
  let waiting = false;
  for (const w of open.docs) {
    const { to } = weekWindow(w.id);
    if (now < to) continue;
    if (now < to + CLOSE_GRACE || (now < to + CLOSE_LATEST && (await hasUnsettled(w.id)))) {
      waiting = true;
      continue;
    }
    await closeArenaWeek(w.id, now);
    closed++;
  }
  // This week's wars wait for last week's to be decided.
  const wars = waiting ? 0 : await openClanWars(weekKey(now), now);
  return { closed, wars };
}

async function hasUnsettled(week: string): Promise<boolean> {
  const pending = await db.collection("bets").where("status", "==", "pending").limit(1000).get();
  return pending.docs.some((d) => d.get("arenaWeek") === week);
}

export async function closeArenaWeek(week: string, now: number): Promise<void> {
  const ref = arenaWeekRef(week);
  const snap = await ref.get();
  if (!snap.exists || snap.get("closedAt")) return;
  const bots = botScores(snap.get("bots"));
  const open = (snap.get("open") as Partial<Record<ArenaTier, { n: number }>> | undefined) ?? {};
  for (const tier of ARENA_TIERS) {
    for (let i = 1; i <= (open[tier]?.n ?? 0); i++) {
      const group = await ref.collection("players").where("groupId", "==", `${tier}_${i}`).get();
      const rows = group.docs.map((d): GroupRow => ({ uid: d.id, points: (d.get("points") as number) ?? 0, wins: (d.get("wins") as number) ?? 0, picks: (d.get("picks") as number) ?? 0 }));
      const ranked = rankGroup(tier, rows, bots);
      for (const r of ranked) {
        if (!r.bot) await finishPlayer(week, tier, r, ranked.length, now).catch((err) => logger.error("arena finish failed", { week, uid: r.uid, error: String(err) }));
      }
    }
  }
  const wars = await db.collection("clanWars").where("week", "==", week).where("status", "==", "active").get();
  for (const w of wars.docs) await endWar(w.id, bots, (snap.get("botStars") as BotStars | undefined) ?? {}, now).catch((err) => logger.error("war end failed", { war: w.id, error: String(err) }));
  await ref.update({ closedAt: now });
  await prune(week);
  logger.info("arena week closed", { week, wars: wars.size });
}

async function finishPlayer(week: string, tier: ArenaTier, r: ReturnType<typeof rankGroup>[number], size: number, now: number): Promise<void> {
  const userRef = db.collection("users").doc(r.uid);
  await db.runTransaction(async (tx) => {
    const user = await tx.get(userRef);
    if (!user.exists || user.get("arena.last.week") === week) return;
    // Moves are from where they stand now, not the group's tier: they may have moved since.
    const at = ARENA_TIERS.indexOf(arenaTierOf(user.get("arena.tier")));
    const to = ARENA_TIERS[Math.max(0, Math.min(ARENA_TIERS.length - 1, at + (r.result === "promoted" ? 1 : r.result === "relegated" ? -1 : 0)))]!;
    // Prizes sit inside the promotion zone, so a tiny group doesn't pay its whole table.
    const inZone = r.result === "promoted" || (tier === "diamond" && r.rank <= 3);
    const prize = inZone && r.points > 0 && r.picks >= ARENA_PRIZE_MIN_PICKS ? (ARENA_PRIZES[r.rank - 1] ?? 0) : 0;
    const balance = prize ? await applyCredits(tx, r.uid, { delta: prize, type: "arena_prize", idempotencyKey: `arena_${week}`, ref: week, note: `#${r.rank} in the Global League` }) : null;
    tx.update(userRef, { arena: { tier: to, last: { week, rank: r.rank, of: size, points: r.points, result: r.result, prize } } });
    tx.update(arenaPlayerRef(week, r.uid), { rank: r.rank, result: r.result });
    writeNotification(
      tx,
      r.uid,
      simpleNotification({
        id: `arena_${week}`,
        type: "arena_result",
        title: r.result === "promoted" ? `Up to ${cap(to)}` : r.result === "relegated" ? `Down to ${cap(to)}` : `You finished #${r.rank}`,
        body: `#${r.rank} of ${size} in your ${cap(tier)} group with ${n(r.points)} points.${prize ? ` +${n(prize)} credits.` : ""} A new week has started.`,
        now,
        delta: prize,
        balanceAfter: balance,
      })
    );
  });
}

export async function endWar(warId: string, bots: ReturnType<typeof botScores>, botStars: BotStars, now: number): Promise<void> {
  const payouts = await db.runTransaction(async (tx) => {
    const war = await tx.get(warRef(warId));
    if (!war.exists || war.get("status") !== "active") return [];
    const w = war.data() as ClanWar;
    const clans = await Promise.all(w.clanIds.map((id) => tx.get(clanRef(id))));
    const { totals } = warTotals(w, bots, botStars);
    const zero: WarTotal = { stars: 0, points: 0 };
    const winner = warWinner(totals);
    tx.update(war.ref, { status: "ended", endedAt: now, result: { winner, totals } });
    const out: Array<{ uid: string; credits: number; clan: string; title: string; body: string }> = [];
    for (const c of clans) {
      if (!c.exists) continue;
      const won = winner === c.id;
      const draw = winner === null;
      const foeId = w.cpu ? CPU_ID : w.clanIds.find((id) => id !== c.id)!;
      const foe = w.cpu ? "The House Bots" : w.sides[foeId]!.name;
      const delta = w.cpu ? (won ? TROPHIES.cpuWin : 0) : won ? TROPHIES.win : draw ? TROPHIES.draw : TROPHIES.loss;
      const trophies = Math.max(0, ((c.get("trophies") as number | undefined) ?? 0) + delta);
      const us = totals[c.id] ?? zero;
      const them = totals[foeId] ?? zero;
      // Level on stars: say what decided it.
      const score = us.stars === them.stars ? `${us.stars}–${them.stars} stars, ${n(us.points)}–${n(them.points)} on points` : `${us.stars}–${them.stars} stars`;
      const winStreak = won ? ((c.get("winStreak") as number) ?? 0) + 1 : 0;
      const title = draw ? `Drew with ${foe}` : won ? `Beat ${foe}` : `Lost to ${foe}`;
      tx.update(c.ref, {
        trophies,
        warId: null,
        wins: ((c.get("wins") as number) ?? 0) + (won ? 1 : 0),
        losses: ((c.get("losses") as number) ?? 0) + (!won && !draw ? 1 : 0),
        draws: ((c.get("draws") as number) ?? 0) + (draw ? 1 : 0),
        winStreak,
        bestStreak: Math.max((c.get("bestStreak") as number) ?? 0, winStreak),
        bestStars: Math.max((c.get("bestStars") as number) ?? 0, us.stars),
        lastOpponent: w.cpu ? null : foeId,
        lastWar: { id: warId, title, score, won, draw, delta },
      });
      tx.set(c.ref.collection("messages").doc(`war_${warId}`), {
        uid: "", name: "", kind: "system", at: now,
        text: `War over. ${title}, ${score}.${delta ? ` ${delta > 0 ? "+" : ""}${delta} trophies.` : ""}`,
      });
      for (const p of Object.values(w.sides[c.id]!.scores ?? {})) {
        if (p.picks < WAR_MIN_PICKS || !(c.get("memberIds") as string[]).includes(p.uid)) continue;
        out.push({
          uid: p.uid,
          credits: won ? (w.cpu ? WAR_CREDITS.cpuWin : WAR_CREDITS.win) : WAR_CREDITS.other,
          clan: c.get("name") as string,
          title: `${c.get("name")}: ${title.toLowerCase()}`,
          body: `${score}. You put up ${n(p.points)} points.`,
        });
      }
    }
    return out;
  });
  const week = warId.slice(0, 10);
  for (const p of payouts) {
    await db.runTransaction(async (tx) => {
      // Keyed by week, so changing clans mid-week can't collect twice.
      const balance = await applyCredits(tx, p.uid, { delta: p.credits, type: "clan_war", idempotencyKey: `clan_war_${week}`, ref: warId, note: p.title });
      if (balance === null) return;
      writeNotification(tx, p.uid, simpleNotification({ id: `clan_war_${week}`, type: "clan_war", title: p.title, body: `${p.body} +${n(p.credits)} credits.`, now, delta: p.credits, balanceAfter: balance, popup: true }));
    }).catch((err) => logger.warn("war payout failed", { warId, uid: p.uid, error: String(err) }));
  }
}

/** Pairs every active clan for the week, once. */
export async function openClanWars(week: string, now: number): Promise<number> {
  const wk = await arenaWeekRef(week).get();
  if (wk.get("warsOpened")) return 0;
  const bots = botScores(wk.get("bots"));
  const active = await db.collection("clans").where("lastActiveAt", ">=", now - CLAN_IDLE).limit(5000).get();
  const free = active.docs.filter((c) => c.get("warWeek") !== week && ((c.get("memberIds") as string[]) ?? []).length > 0);
  const pairs = pairClans(free.map((c) => ({ id: c.id, count: (c.get("memberIds") as string[]).length, trophies: (c.get("trophies") as number) ?? 0, lastOpponent: c.get("lastOpponent") as string | null })));
  let made = 0;
  for (const [a, b] of pairs) {
    if (await startWar(week, b ? [a, b] : [a], weekWindow(week).from, bots, now)) made++;
  }
  await arenaWeekRef(week).set({ week, warsOpened: true, ...(wk.exists ? {} : { closedAt: null, bots }) }, { merge: true });
  return made;
}

/** One clan: against the CPU team. Two: against each other. */
export async function startWar(week: string, ids: string[], startsAt: number, bots: ReturnType<typeof botScores>, now: number): Promise<string | null> {
  return db.runTransaction(async (tx) => {
    const clans = await Promise.all(ids.map((id) => tx.get(clanRef(id))));
    if (clans.some((c) => !c.exists || c.get("warWeek") === week)) return null;
    const id = `${week}_${ids[0]}`;
    const war = newWar(id, week, startsAt, clans.map(warSide), bots);
    // A clan paired at the start of the week plays the bots from zero; later, from here on.
    if (war.cpu && startsAt <= weekWindow(week).from) war.cpuBase = botScores(null);
    tx.set(warRef(id), war);
    for (const c of clans) {
      const foe = clans.find((x) => x.id !== c.id);
      tx.update(c.ref, { warId: id, warWeek: week });
      tx.set(c.ref.collection("messages").doc(`start_${id}`), {
        uid: "", name: "", kind: "system", at: now,
        text: `New war: you're up against ${foe ? (foe.get("name") as string) : "The House Bots"}. It ends Sunday night.`,
      });
    }
    return id;
  });
}

async function prune(week: string): Promise<void> {
  const old = new Date(Date.parse(`${week}T12:00:00Z`) - KEEP_WEEKS * 7 * 24 * HOUR).toISOString().slice(0, 10);
  const players = await arenaWeekRef(old).collection("players").limit(2000).get().catch(() => null);
  if (!players || players.empty) return;
  for (let i = 0; i < players.docs.length; i += 400) {
    const batch = db.batch();
    for (const d of players.docs.slice(i, i + 400)) batch.delete(d.ref);
    await batch.commit();
  }
}
