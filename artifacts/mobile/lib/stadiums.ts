import { STADIUM_ROWS } from "@/constants/stadiums";
import type { Game } from "@/types/game";

/** Stadium control on the clan map. Holding rules: functions/src/lib/stadiums.ts. */
export interface Venue {
  key: string;
  name: string;
  city: string | null;
  region: string | null;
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
export interface Stadium extends Venue {
  /** Map position, 0-1000 on both axes. */
  x: number;
  y: number;
}

export const venueKey = (name: string): string =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

/** Web Mercator on a 1000 x 1000 square, the same as constants/worldMap.ts. */
export function project(lat: number, lng: number): { x: number; y: number } {
  return { x: ((lng + 180) / 360) * 1000, y: ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * 1000 };
}

export const STADIUMS: Stadium[] = STADIUM_ROWS.map(([name, city, region, lat, lng, teams]) => ({ key: venueKey(name), name, city, region, team: teams?.[0] ?? null, ...project(lat, lng) }));
const byKey = new Map(STADIUMS.map((s) => [s.key, s]));
const byTeam = new Map<string, Stadium>();
STADIUM_ROWS.forEach((r, i) => r[5]?.forEach((t) => byTeam.set(t, STADIUMS[i]!)));
const place = (city: string | null, region: string | null) => `${city ?? ""}|${region ?? ""}`.toLowerCase();
const byCity = new Map<string, Stadium>();
for (const s of STADIUMS) if (!byCity.has(place(s.city, s.region))) byCity.set(place(s.city, s.region), s);

/** Where to draw a venue: by name, then its home team (renamed stadiums), then its city. Null when none is known. */
export function locate(v: Venue): Stadium | null {
  const known = byKey.get(v.key) ?? (v.team ? byTeam.get(v.team) : undefined);
  if (known) return { ...v, x: known.x, y: known.y };
  const near = byCity.get(place(v.city, v.region));
  if (!near) return null;
  // Same city, different building: nudge it so the two pins don't sit exactly on top of each other.
  let h = 0;
  for (const ch of v.key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return { ...v, x: near.x + ((h & 15) - 7.5) * 0.02, y: near.y + (((h >> 4) & 15) - 7.5) * 0.02 };
}

export function gameVenue(g: Game): Venue | null {
  const team = g.neutralSite ? null : `${g.sport}:${g.homeTeam.abbreviation}`;
  const name = g.venue ?? (team ? byTeam.get(team)?.name : undefined);
  return name ? { key: venueKey(name), name, city: g.city ?? null, region: g.region ?? null, team } : null;
}

export interface MapPin extends Stadium {
  holder: Holder | null;
  /** Games still to start here, soonest first. */
  games: Game[];
  live: boolean;
}

/** Every stadium worth drawing: known ones, held ones, and today's hosts. */
export function buildPins(held: Record<string, Holder>, games: Game[], now: number): MapPin[] {
  const pins = new Map<string, MapPin>();
  const at = (v: Venue): MapPin | null => {
    // One pin per building, even if the feed and our list spell its name differently.
    const known = byKey.get(v.key) ?? (v.team ? byTeam.get(v.team) : undefined);
    const id = known?.key ?? v.key;
    const hit = pins.get(id);
    if (hit) return hit;
    const s = locate(v);
    if (!s) return null;
    const pin: MapPin = { ...s, holder: null, games: [], live: false };
    pins.set(id, pin);
    return pin;
  };
  for (const s of STADIUMS) at(s);
  for (const h of Object.values(held)) {
    const pin = at(h.venue);
    // Keep the feed's name and key: that's where its win counts are.
    if (pin) Object.assign(pin, { holder: h, key: h.venue.key, name: h.venue.name });
  }
  for (const g of games) {
    const v = gameVenue(g);
    const pin = v ? at(v) : null;
    if (!pin || !v) continue;
    if (!pin.holder) Object.assign(pin, { key: v.key, name: v.name });
    if (g.status === "live") pin.live = true;
    else if (g.status === "upcoming" && g.startsAt > now && !g.disrupted) pin.games.push(g);
  }
  for (const p of pins.values()) p.games.sort((a, b) => a.startsAt - b.startsAt);
  return [...pins.values()];
}
