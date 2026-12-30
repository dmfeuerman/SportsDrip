import { onCall, HttpsError } from "firebase-functions/v2/https";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { db, FieldValue, pairId, requireAuth } from "../lib/economy";
import { ARENA_PICKS_PER_DAY, arenaPlayerRef, arenaWeekRef, botScores, ensureArenaEntry, weekKey } from "../lib/arena";
import { CLAN_COLORS, CLAN_ICONS, CLAN_MAX, clanRef, codeRef, HOUSE_BANNERS, HOUSE_SCENES, inviteRef, membersOf, warRef, type ClanMember } from "../lib/clans";
import { isObjectionable, maskObjectionable } from "../lib/moderation";
import { writeNotification } from "../lib/notify";
import { simpleNotification } from "../lib/notifyModel";
import { requirePricedMarket } from "../lib/pricing";
import { releaseStadiums } from "../lib/stadiums";
import { nyDay } from "../lib/streak";
import { startWar } from "../scheduled/arena";

type Tx = FirebaseFirestore.Transaction;
type Snap = FirebaseFirestore.DocumentSnapshot;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 7 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const userRef = (uid: string) => db.collection("users").doc(uid);

const Name = z.string().trim().min(3, "Clan names are 3 to 20 characters.").max(20, "Clan names are 3 to 20 characters.").regex(/^[\p{L}\p{N} '&.-]+$/u, "Use letters and numbers in the clan name.");
const Look = {
  icon: z.enum(CLAN_ICONS),
  color: z.enum(CLAN_COLORS),
  /** Anyone can join. Off: only people with the code. */
  open: z.boolean(),
  about: z.string().trim().max(120).default(""),
};
const parse = <T extends z.ZodTypeAny>(schema: T, data: unknown): z.output<T> => {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpsError("invalid-argument", r.error.issues[0]?.message ?? "Check that and try again.");
  return r.data;
};
const requireClean = (...texts: string[]) => {
  if (texts.some(isObjectionable)) throw new HttpsError("invalid-argument", "That goes against the community guidelines. Try something else.");
};

function say(tx: Tx, clanId: string, id: string, text: string, now: number) {
  tx.set(clanRef(clanId).collection("messages").doc(id), { uid: "", name: "", kind: "system", text, at: now });
}

/** Sets the player's clan on their profile and this week's Global League row. Reads must be done. */
function setClan(tx: Tx, uid: string, entry: Snap, clan: { id: string; name: string; tag: string; icon: string; color: string } | null) {
  tx.update(userRef(uid), { clan });
  if (entry.exists) tx.update(entry.ref, { clan: clan ? { id: clan.id, tag: clan.tag } : null });
}

export const createClan = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const input = parse(z.object({ name: Name, tag: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,5}$/, "Tags are 2 to 5 letters or numbers."), ...Look }), req.data);
  requireClean(input.name, input.tag, input.about);
  const now = Date.now();
  const week = weekKey(now);
  const ref = db.collection("clans").doc();
  const nameRef = db.collection("clanNames").doc(input.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
  const code = newCode();
  await ensureArenaEntry(uid, week); // also makes sure the week exists, so its wars get closed
  await db.runTransaction(async (tx) => {
    const [user, taken, codeTaken, entry] = await Promise.all([tx.get(userRef(uid)), tx.get(nameRef), tx.get(codeRef(code)), tx.get(arenaPlayerRef(week, uid))]);
    if (!user.exists) throw new HttpsError("not-found", "Profile not found.");
    if (user.get("clan.id")) throw new HttpsError("failed-precondition", "Leave your clan before starting a new one.");
    if (taken.exists) throw new HttpsError("already-exists", "That clan name is taken.");
    if (codeTaken.exists) throw new HttpsError("unavailable", "Couldn't create the clan. Try again.");
    const name = (user.get("displayName") as string | undefined) ?? "Player";
    const me: ClanMember = { uid, name, role: "leader", joinedAt: now };
    tx.set(ref, {
      id: ref.id, name: input.name, tag: input.tag, icon: input.icon, color: input.color, open: input.open, about: input.about,
      joinable: input.open, leaderUid: uid, memberIds: [uid], members: { [uid]: me }, banned: [],
      trophies: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0, bestStars: 0, house: { scene: "liquid_glass", banner: "plain" }, warId: null, warWeek: null, lastOpponent: null, lastWar: null,
      createdAt: now, lastActiveAt: now,
    });
    tx.set(nameRef, { clanId: ref.id });
    tx.set(codeRef(code), { clanId: ref.id });
    tx.set(inviteRef(ref.id), { code });
    setClan(tx, uid, entry, { id: ref.id, name: input.name, tag: input.tag, icon: input.icon, color: input.color });
    say(tx, ref.id, "created", `${name} started the clan`, now);
  });
  // The first war starts now, so there's something to win from the first pick.
  const wk = await arenaWeekRef(week).get();
  await startWar(week, [ref.id], now, botScores(wk.get("bots")), now);
  return { ok: true as const, clanId: ref.id, code };
});

async function join(uid: string, clanId: string, viaCode: boolean): Promise<{ ok: true; clanId: string; duplicate: boolean }> {
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const [clan, user, entry] = await Promise.all([tx.get(clanRef(clanId)), tx.get(userRef(uid)), tx.get(arenaPlayerRef(weekKey(now), uid))]);
    if (!clan.exists) throw new HttpsError("not-found", "That clan no longer exists.");
    if (!user.exists) throw new HttpsError("not-found", "Profile not found.");
    const members = membersOf(clan);
    if (members[uid]) return { ok: true as const, clanId, duplicate: true };
    if (user.get("clan.id")) throw new HttpsError("failed-precondition", "You're already in a clan. Leave it first.");
    if (((clan.get("banned") as string[]) ?? []).includes(uid)) throw new HttpsError("permission-denied", "You were removed from this clan.");
    if (!viaCode && !clan.get("open")) throw new HttpsError("permission-denied", "This clan is invite only. Ask a member for the code.");
    const count = Object.keys(members).length;
    if (count >= CLAN_MAX) throw new HttpsError("resource-exhausted", "This clan is full.");
    const warId = clan.get("warId") as string | null;
    const war = warId ? await tx.get(warRef(warId)) : null;
    const name = (user.get("displayName") as string | undefined) ?? "Player";
    tx.update(clan.ref, {
      [`members.${uid}`]: { uid, name, role: "member", joinedAt: now } satisfies ClanMember,
      memberIds: FieldValue.arrayUnion(uid),
      joinable: clan.get("open") === true && count + 1 < CLAN_MAX,
      lastActiveAt: now,
    });
    const side = war?.get(`sides.${clanId}.count`) as number | undefined;
    if (war?.get("status") === "active" && side !== undefined) {
      const roster = (war.get(`sides.${clanId}.roster`) as Array<{ uid: string; name: string }> | undefined) ?? [];
      tx.update(war.ref, {
        [`sides.${clanId}.count`]: Math.max(side, count + 1),
        ...(roster.some((r) => r.uid === uid) ? {} : { [`sides.${clanId}.roster`]: [...roster, { uid, name }] }),
      });
    }
    setClan(tx, uid, entry, { id: clanId, name: clan.get("name"), tag: clan.get("tag"), icon: clan.get("icon"), color: clan.get("color") });
    say(tx, clanId, `join_${uid}_${now}`, `${name} joined`, now);
    return { ok: true as const, clanId, duplicate: false };
  });
}

/** By id (open clans), by code (any clan), or `quick`: the fullest active open clan with room. */
export const joinClan = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const input = parse(z.object({ clanId: z.string().min(1).max(64).optional(), code: z.string().trim().toUpperCase().max(12).optional(), quick: z.boolean().optional() }), req.data);
  if (input.code) {
    const hit = await codeRef(input.code).get();
    if (!hit.exists) throw new HttpsError("not-found", "No clan with that code. Check it and try again.");
    return join(uid, hit.get("clanId") as string, true);
  }
  if (input.clanId) return join(uid, input.clanId, false);
  const open = await db.collection("clans").where("joinable", "==", true).orderBy("lastActiveAt", "desc").limit(30).get();
  const picks = open.docs
    .filter((c) => !((c.get("banned") as string[]) ?? []).includes(uid) && ((c.get("lastActiveAt") as number) ?? 0) > Date.now() - 7 * 86_400_000)
    .sort((a, b) => (b.get("memberIds") as string[]).length - (a.get("memberIds") as string[]).length);
  // Someone else may take the last seat first: try the next one.
  for (const c of picks.slice(0, 3)) {
    try {
      return await join(uid, c.id, false);
    } catch (err) {
      if (!(err instanceof HttpsError) || !["resource-exhausted", "not-found", "permission-denied"].includes(err.code)) throw err;
    }
  }
  throw new HttpsError("not-found", "No open clans right now. Start one and others can join you.");
});

/** Returns true when that was the last member and the clan is gone. Takes `target` out of the clan. The longest-serving co-leader (then member) takes over from a leader; the last one out closes it. */
function remove(tx: Tx, clan: Snap, invite: Snap, target: string, entry: Snap, userExists: boolean, ban: boolean, text: string, now: number): boolean {
  const members = membersOf(clan);
  const rest = Object.values(members).filter((m) => m.uid !== target);
  if (userExists) setClan(tx, target, entry, null);
  if (!rest.length) {
    const code = invite.get("code") as string | undefined;
    if (code) tx.delete(codeRef(code));
    tx.delete(db.collection("clanNames").doc((clan.get("name") as string).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")));
    tx.delete(clan.ref);
    return true;
  }
  const update: Record<string, unknown> = {
    [`members.${target}`]: FieldValue.delete(),
    memberIds: FieldValue.arrayRemove(target),
    joinable: clan.get("open") === true,
    ...(ban ? { banned: FieldValue.arrayUnion(target) } : {}),
  };
  if (members[target]?.role === "leader") {
    const heir = rest.sort((a, b) => Number(b.role === "coleader") - Number(a.role === "coleader") || a.joinedAt - b.joinedAt)[0]!;
    update.leaderUid = heir.uid;
    update[`members.${heir.uid}`] = { ...heir, role: "leader" };
  }
  tx.update(clan.ref, update);
  say(tx, clan.id, `left_${target}_${now}`, text, now);
  return false;
}

export async function leaveClanFor(uid: string): Promise<boolean> {
  const now = Date.now();
  let gone: string | null = null;
  const left = await db.runTransaction(async (tx) => {
    gone = null;
    const user = await tx.get(userRef(uid));
    const clanId = user.get("clan.id") as string | undefined;
    if (!clanId) return false;
    const [clan, invite, entry] = await Promise.all([tx.get(clanRef(clanId)), tx.get(inviteRef(clanId)), tx.get(arenaPlayerRef(weekKey(now), uid))]);
    const me = clan.exists ? membersOf(clan)[uid] : undefined;
    if (!me) {
      setClan(tx, uid, entry, null);
      return false;
    }
    if (remove(tx, clan, invite, uid, entry, user.exists, false, `${me.name} left`, now)) gone = clanId;
    return true;
  });
  // Nobody left to read it: the chat and invite go too.
  if (gone) await Promise.all([db.recursiveDelete(clanRef(gone)), releaseStadiums(gone)]);
  return left;
}

export const leaveClan = onCall({ region: "us-central1" }, async (req) => {
  await leaveClanFor(requireAuth(req.auth));
  return { ok: true as const };
});

const Manage = z.discriminatedUnion("action", [
  z.object({ action: z.literal("kick"), uid: z.string().min(1).max(128) }),
  z.object({ action: z.literal("role"), uid: z.string().min(1).max(128), role: z.enum(["leader", "coleader", "member"]) }),
  z.object({ action: z.literal("settings"), ...Look }),
  z.object({ action: z.literal("invite"), uid: z.string().min(1).max(128) }),
  z.object({ action: z.literal("nudge"), uid: z.string().min(1).max(128) }),
  z.object({ action: z.literal("house"), scene: z.string().max(40), banner: z.string().max(40) }),
]);

/** Leaders do everything; co-leaders kick members and edit settings; anyone invites a friend or nudges a clanmate. */
export const manageClan = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const input = parse(Manage, req.data);
  if (input.action === "settings") requireClean(input.about);
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const user = await tx.get(userRef(uid));
    const clanId = user.get("clan.id") as string | undefined;
    if (!clanId) throw new HttpsError("failed-precondition", "You're not in a clan.");
    const [clan, invite] = await Promise.all([tx.get(clanRef(clanId)), tx.get(inviteRef(clanId))]);
    const members = membersOf(clan);
    const me = members[uid];
    if (!me) throw new HttpsError("permission-denied", "You're not in this clan.");
    const officer = me.role !== "member";
    const name = clan.get("name") as string;

    if (input.action === "invite") {
      const [friendship, blocked] = await Promise.all([tx.get(db.collection("friendships").doc(pairId(uid, input.uid))), tx.get(userRef(input.uid).collection("blocks").doc(uid))]);
      if (!friendship.exists || blocked.exists) throw new HttpsError("permission-denied", "You can only invite friends.");
      if (members[input.uid]) return { ok: true as const };
      writeNotification(tx, input.uid, simpleNotification({
        id: `clan_invite_${clanId}_${uid}`, type: "clan_invite", now, popup: true,
        title: `${me.name} wants you in ${name}`,
        body: `${Object.keys(members).length} of ${CLAN_MAX} players. Win clan wars together.`,
        data: { code: invite.get("code") as string, clanId, fromUid: uid },
      }));
      return { ok: true as const };
    }
    if (input.action === "nudge") {
      const target = members[input.uid];
      if (!target || input.uid === uid) throw new HttpsError("invalid-argument", "Pick another member.");
      const day = nyDay(now);
      // One a day per player, whoever sends it.
      const ref = userRef(input.uid).collection("notifications").doc(`clan_nudge_${day}`);
      const [theirs, sent, blocked] = await Promise.all([tx.get(userRef(input.uid)), tx.get(ref), tx.get(userRef(input.uid).collection("blocks").doc(uid))]);
      if (sent.exists || blocked.exists) return { ok: true as const, already: true };
      const used = ((theirs.get("arenaPicks") as Record<string, string[]> | undefined)?.[day] ?? []).length;
      if (used >= ARENA_PICKS_PER_DAY) return { ok: true as const, already: true };
      const left = ARENA_PICKS_PER_DAY - used;
      writeNotification(tx, input.uid, simpleNotification({
        id: `clan_nudge_${day}`, type: "clan_nudge", now, popup: true,
        title: `${me.name} is counting on you`,
        body: `${left} ${left === 1 ? "attack" : "attacks"} left today for ${name}.`,
        data: { clanId, fromUid: uid },
      }));
      return { ok: true as const };
    }
    if (!officer) throw new HttpsError("permission-denied", "Only the leader and co-leaders can do that.");
    if (input.action === "house") {
      const wins = (clan.get("wins") as number | undefined) ?? 0;
      const scene = HOUSE_SCENES[input.scene];
      const banner = HOUSE_BANNERS[input.banner];
      if (scene === undefined || banner === undefined) throw new HttpsError("invalid-argument", "Pick something from the clubhouse.");
      if (scene > wins || banner > wins) throw new HttpsError("failed-precondition", "Win more wars to unlock that.");
      tx.update(clan.ref, { house: { scene: input.scene, banner: input.banner } });
      return { ok: true as const };
    }
    if (input.action === "settings") {
      tx.update(clan.ref, { icon: input.icon, color: input.color, open: input.open, about: input.about, joinable: input.open && Object.keys(members).length < CLAN_MAX });
      return { ok: true as const };
    }
    const target = members[input.uid];
    if (!target || input.uid === uid) throw new HttpsError("invalid-argument", "Pick another member.");
    if (input.action === "kick") {
      if (target.role === "leader" || (target.role === "coleader" && me.role !== "leader")) throw new HttpsError("permission-denied", "You can't remove them.");
      const [entry, theirs] = await Promise.all([tx.get(arenaPlayerRef(weekKey(now), input.uid)), tx.get(userRef(input.uid))]);
      remove(tx, clan, invite, input.uid, entry, theirs.exists, true, `${target.name} was removed`, now);
      return { ok: true as const };
    }
    if (me.role !== "leader") throw new HttpsError("permission-denied", "Only the leader can change roles.");
    tx.update(clan.ref, {
      [`members.${input.uid}`]: { ...target, role: input.role },
      ...(input.role === "leader" ? { leaderUid: input.uid, [`members.${uid}`]: { ...me, role: "coleader" } } : {}),
    });
    say(tx, clanId, `role_${input.uid}_${now}`, input.role === "leader" ? `${target.name} is the new leader` : input.role === "coleader" ? `${target.name} is now a co-leader` : `${target.name} is now a member`, now);
    return { ok: true as const };
  });
});

const CHAT_GAP_MS = 1_500;

/** Clan chat, and rallies (a pick posted for clanmates to back). It goes through the server because strangers can be in the room: filtered and rate limited. */
export const sendClanMessage = onCall({ region: "us-central1" }, async (req) => {
  const uid = requireAuth(req.auth);
  const { text, id, pick } = parse(
    z.object({
      text: z.string().trim().max(400).default(""),
      id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
      pick: z.object({ gameId: z.string().min(1).max(64), selection: z.enum(["home", "away"]) }).optional(),
    }).refine((v) => !!v.text || !!v.pick, { message: "Write something first." }),
    req.data
  );
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const user = await tx.get(userRef(uid));
    const clanId = user.get("clan.id") as string | undefined;
    if (!clanId) throw new HttpsError("failed-precondition", "You're not in a clan.");
    const gate = clanRef(clanId).collection("chatters").doc(uid);
    const ref = clanRef(clanId).collection("messages").doc(`${uid}_${id}`);
    const [clan, last, sent, game] = await Promise.all([tx.get(clanRef(clanId)), tx.get(gate), tx.get(ref), pick ? tx.get(db.collection("games").doc(pick.gameId)) : null]);
    const me = membersOf(clan)[uid];
    if (!me) throw new HttpsError("permission-denied", "You're not in this clan.");
    if (sent.exists) return;
    if (now - ((last.get("at") as number | undefined) ?? 0) < CHAT_GAP_MS) throw new HttpsError("resource-exhausted", "Slow down a second.");
    let rally: Record<string, unknown> | null = null;
    if (pick && game) {
      if (!game.exists || game.get("status") !== "upcoming" || ((game.get("startsAt") as number | undefined) ?? 0) <= now) throw new HttpsError("failed-precondition", "That game has already started.");
      const priced = requirePricedMarket(game, { market: "ml", side: pick.selection, selection: pick.selection });
      rally = { gameId: pick.gameId, selection: pick.selection, label: priced.label, teamAbbr: priced.teamAbbr, teamColor: priced.teamColor, opponentAbbr: priced.opponentAbbr, odds: priced.odds, startsAt: game.get("startsAt"), sport: game.get("sport") };
    }
    tx.set(gate, { at: now });
    tx.set(ref, { uid, name: (user.get("displayName") as string | undefined) ?? me.name, kind: pick ? "rally" : "text", text: maskObjectionable(text), at: now, reactors: {}, ...(rally ? { rally } : {}) });
  });
  return { ok: true as const };
});
