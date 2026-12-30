import { venueKey, type Holder } from "@/lib/stadiums";
import { nyDayOf } from "@/lib/streakGrid";
import { arenaWeekEnd, arenaWeekOf, type ArenaPlayer, type Clan, type ClanMessage, type ClanWar } from "@/lib/arena";

/** Fixtures for demo mode (lib/demo.ts). */
const week = arenaWeekOf(Date.now());
const p = (uid: string, name: string, points: number, wins: number, losses: number, tag: string | null = null): ArenaPlayer => ({
  uid, name, points, wins, losses, picks: wins + losses, tier: "bronze", groupId: "bronze_1", clan: tag ? { id: "c1", tag } : null, bestRun: Math.min(wins, 4), sports: { NFL: points },
});
export const demoArenaPlayers: ArenaPlayer[] = [
  p("jordan", "Jordan", 1240, 6, 4), p("me", "Dylan F", 985, 5, 3, "OWL"), p("sam", "Sam", 940, 5, 6, "OWL"), p("u4", "Priya", 610, 3, 4),
  p("u5", "Marcus", 575, 3, 2, "EB"), p("u6", "Lee", 390, 2, 5), p("u7", "Tess", 180, 1, 3), p("u8", "Omar", 0, 0, 0),
];
export const demoBots = { chalk: 720, dog: 455, home: 540 };
const member = (uid: string, name: string, role: "leader" | "coleader" | "member") => ({ uid, name, role, joinedAt: Date.now() - 9 * 86_400_000 });
export const demoClan: Clan = {
  id: "c1", name: "Night Owls", tag: "OWL", icon: "owl", color: "#8B5CF6", about: "Late games, good picks.", open: true, joinable: true, leaderUid: "me",
  memberIds: ["me", "sam", "u9"],
  members: { me: member("me", "Dylan F", "leader"), sam: member("sam", "Sam", "coleader"), u9: member("u9", "Ruth", "member") },
  trophies: 90, wins: 5, losses: 1, draws: 0, winStreak: 2, bestStreak: 3, bestStars: 41, house: { scene: "night_stadium", banner: "chevron" }, warId: "w1", lastWar: { title: "Beat Early Birds", score: "34–29 stars", won: true, draw: false, delta: 30 },
};
const day = nyDayOf(Date.now());
const hit = (id: string, uid: string, name: string, t: string, tn: string, s: number, minutes: number) => ({ id, uid, name, t, tn, s, gain: s, p: s * 95, at: Date.now() - minutes * 60_000 });
export const demoWar: ClanWar = {
  id: "w1", week, status: "active", startsAt: arenaWeekEnd(week) - 7 * 86_400_000, endsAt: arenaWeekEnd(week), clanIds: ["c1", "c2"], cpu: false, cpuBase: null,
  sides: {
    c1: {
      clanId: "c1", name: "Night Owls", tag: "OWL", icon: "owl", color: "#8B5CF6", count: 3,
      scores: { me: { uid: "me", name: "Dylan F", points: 985, wins: 5, picks: 8 }, sam: { uid: "sam", name: "Sam", points: 940, wins: 5, picks: 11 } },
      roster: [{ uid: "me", name: "Dylan F" }, { uid: "sam", name: "Sam" }, { uid: "u9", name: "Ruth" }],
      used: { [day]: { me: 2, sam: 5, u9: 0 } }, flying: { f1: { uid: "me", t: "nina", s: 2, day, at: Date.now() + 3_600_000 } },
      stars: { early: { nina: { s: 3, uid: "me", name: "Dylan F" }, cole: { s: 2, uid: "sam", name: "Sam" }, ash: { s: 3, uid: "sam", name: "Sam" } }, [day]: { cole: { s: 2, uid: "sam", name: "Sam" }, ash: { s: 1, uid: "me", name: "Dylan F" } } },
      log: [hit("h1", "sam", "Sam", "cole", "Cole", 2, 90)],
    },
    c2: {
      clanId: "c2", name: "Fourth & Long", tag: "4TH", icon: "football-helmet", color: "#F28C28", count: 4,
      scores: { nina: { uid: "nina", name: "Nina", points: 860, wins: 4, picks: 9 }, cole: { uid: "cole", name: "Cole", points: 640, wins: 3, picks: 6 }, ash: { uid: "ash", name: "Ash", points: 210, wins: 1, picks: 3 } },
      roster: [{ uid: "nina", name: "Nina" }, { uid: "cole", name: "Cole" }, { uid: "ash", name: "Ash" }, { uid: "bo", name: "Bo" }],
      used: { [day]: { nina: 3 } }, flying: {},
      stars: { early: { me: { s: 2, uid: "nina", name: "Nina" }, sam: { s: 3, uid: "cole", name: "Cole" } }, [day]: { sam: { s: 2, uid: "nina", name: "Nina" } } },
      log: [hit("h2", "nina", "Nina", "sam", "Sam", 2, 60)],
    },
  },
};
const month = day.slice(0, 7);
const hold = (clan: { id: string; name: string; tag: string; icon: string; color: string }, venue: string, team: string, wins: number): [string, Holder] => {
  const key = venueKey(venue);
  return [key, { clanId: clan.id, name: clan.name, tag: clan.tag, icon: clan.icon, color: clan.color, wins, month, since: Date.now(), venue: { key, name: venue, city: null, region: null, team } }];
};
export const demoClans: Clan[] = [
  { ...demoClan, id: "c2", name: "Fourth & Long", tag: "4TH", icon: "football-helmet", color: "#F28C28", trophies: 80, about: "NFL only." },
  { ...demoClan, id: "c3", name: "Early Birds", tag: "EB", icon: "bird", color: "#34C77B", trophies: 55, about: "" },
];
export const demoClanChat: ClanMessage[] = [
  { id: "4", uid: "me", name: "Dylan F", kind: "text", text: "Two more tonight", at: Date.now() - 600_000 },
  { id: "3", uid: "", name: "", kind: "win", text: "Dylan F hit BUF against Ash: +1 star, +165", reactors: { sam: "fire" }, at: Date.now() - 1_800_000 },
  { id: "5", uid: "sam", name: "Sam", kind: "rally", text: "", at: Date.now() - 2_400_000, reactors: { u9: "back" }, rally: { gameId: "NFL:2", selection: "away", label: "BUF", teamAbbr: "BUF", teamColor: "#00338D", opponentAbbr: "KC", odds: 2.35, startsAt: Date.now() + 3 * 3_600_000, sport: "NFL" } },
  { id: "2", uid: "sam", name: "Sam", kind: "text", text: "We need one more good day to stay ahead", at: Date.now() - 3_600_000 },
  { id: "1", uid: "", name: "", kind: "system", text: "New war: you're up against Fourth & Long. It ends Sunday night.", at: Date.now() - 2 * 86_400_000 },
];
const [owls, fourth, birds] = [demoClan, demoClans[0]!, demoClans[1]!];
export const demoHeld: Record<string, Holder> = Object.fromEntries([
  hold(owls, "Highmark Stadium", "NFL:BUF", 6), hold(owls, "MetLife Stadium", "NFL:NYG", 4), hold(owls, "Rogers Place", "NHL:EDM", 3), hold(owls, "Ball Arena", "NBA:DEN", 5),
  hold(fourth, "GEHA Field at Arrowhead Stadium", "NFL:KC", 7), hold(fourth, "AT&T Stadium", "NFL:DAL", 5), hold(fourth, "Soldier Field", "NFL:CHI", 3), hold(fourth, "Lumen Field", "NFL:SEA", 4),
  hold(birds, "TD Garden", "NBA:BOS", 4), hold(birds, "Crypto.com Arena", "NBA:LAL", 6), hold(birds, "Kaseya Center", "NBA:MIA", 2), hold(birds, "Emirates Stadium", "", 2), hold(birds, "Mercedes-Benz Stadium", "NFL:ATL", 3),
]);
