import { MaterialCommunityIcons } from "@expo/vector-icons";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { router, usePathname } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { cancelAnimation, Easing, FadeIn, ZoomIn, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { Pressable } from "@/components/fx/Tap";
import TourMenu from "@/components/tour/TourMenu";
import { useApp } from "@/context/AppContext";
import { useCart } from "@/context/CartContext";
import { useColors } from "@/hooks/useColors";
import { useBreathe } from "@/hooks/useMotion";
import { haptic as buzz } from "@/lib/motion";
import { useOverlayTurn } from "@/lib/overlayTurns";
import { endTour, skipTour, getTarget, nextTourStep, popTourLayer, prevTourStep, pushTourLayer, startTour, tourDone, useTopTourLayer, useTourState, type TourCtx } from "@/lib/tour/store";
import * as api from "@/lib/api";
import { CHARGE_MS } from "@/components/PrizeBox";
import PrizeBoxArt, { PRIZE_BOX_THEME } from "@/components/PrizeBoxArt";
import AvatarDisplay from "@/components/AvatarDisplay";
import { coldStageSize, placeColdStage, stopColdStage, useColdStage } from "@/components/avatar/ColdStageHost";
import { useHomeHeroReady } from "@/lib/avatar3d/stageHold";
import { useCatalog } from "@/hooks/useCatalog";
import { getFirstPick, setFirstPick } from "@/lib/settings";
import { FIRST_BET_TOUR, STARTER_ITEMS, STARTER_TOUR } from "@/lib/tour/tours";
import { nyDayOf } from "@/lib/streakGrid";
import { useGames } from "@/hooks/useGames";
import { quoteMarket } from "@/lib/markets";
import { useToast } from "@/context/ToastContext";

type Rect = { x: number; y: number; w: number; h: number };
const TABS = ["index", "games", "leagues", "avatar"];
const PAD = 6;
/** How long a press step waits for its target before offering "Next" so nobody gets stuck. */
const MISSING_MS = 2500;
/** Wait this long after a step starts (sheet slide-up, layout) before spotlighting. */
const SETTLE_MS = 500;

/**
 * Draws the running tutorial over the whole app: dims everything but the
 * spotlit control, makes it glow, and shows the explaining popup. On a
 * "press" step only the control itself can be touched.
 */
/** The free 10-credit prize box is only for players who have never placed a bet (the server checks too). */
const neverBet = (p: { stats?: { betsPlaced?: number } }, betCount: number) => betCount === 0 && (p.stats?.betsPlaced ?? 0) === 0;

/**
 * A player who isn't new (account over a day old, or past level 1) but hasn't
 * done the first-run tutorials, e.g. after a reinstall: they may skip them.
 * Brand-new players can't.
 */
function useReturningPlayer() {
  const { profile } = useApp();
  const created = (profile as { createdAt?: { seconds?: number } } | null)?.createdAt?.seconds;
  const old = !!created && Date.now() / 1000 - created > 24 * 3600;
  return old || (profile?.level ?? 1) > 1;
}

function SkipLink({ color }: { color: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Skip tutorial" hitSlop={10} onPress={skipTour}>
      <Text style={[styles.end, { color }]}>Skip tutorial</Text>
    </Pressable>
  );
}

export default function TourHost() {
  const path = usePathname();
  const { tour, step, menu, ended } = useTourState();
  const { inventory, inventoryLoaded, profile, bets } = useApp();
  const cart = useCart();
  const betCount = bets.length;
  const today = nyDayOf(Date.now());
  const freeBetToday = bets.some((b) => b.freeBet && b.freeDay === today && b.status !== "cancelled");
  const ctx = useMemo<TourCtx>(
    () => ({ path, owned: new Set(inventory), cart: new Set(cart.ids), betCount, freeBetToday }),
    [path, inventory, cart.ids, betCount, freeBetToday]
  );
  const s = tour?.steps[step];
  const myTurn = useOverlayTurn("tour", !!tour, 100);

  // First-run only. Until the starter kit is bought, opening Home starts its
  // tutorial (once per app launch, so ending it doesn't loop). Once the kit is
  // bought, the first-bet tutorial follows — but only for an account that
  // hasn't had its tutorial prize box yet. Waits for the inventory to land.
  const autoChecked = useRef(false);
  const heroUp = useHomeHeroReady();
  const [heroWait, setHeroWait] = useState(0);
  const homeSince = useRef(Date.now());
  const latest = useRef({ ctx, profile });
  latest.current = { ctx, profile };
  useEffect(() => {
    if (autoChecked.current || tour || !profile?.uid || !inventoryLoaded || path !== "/") return;
    // No starter kit yet (a new player): the BRRRRR card goes up as soon as Home's own
    // character has drawn (or after 10s, so it can never be held up for good).
    const fresh = !STARTER_ITEMS.every((id) => ctx.owned.has(id));
    if (fresh && !heroUp && Date.now() - homeSince.current < 10_000) {
      const retry = setTimeout(() => setHeroWait((n) => n + 1), 500);
      return () => clearTimeout(retry);
    }
    const t = setTimeout(() => {
      autoChecked.current = true;
      const { ctx: now, profile: p } = latest.current;
      if (!STARTER_ITEMS.every((id) => now.owned.has(id))) return startTour(STARTER_TOUR, "/");
      if (p && !p.tutorialGiftAt && neverBet(p, now.betCount)) {
        void tourDone(STARTER_TOUR.id).then((starterRan) => {
          if (!starterRan) return;
          // A call made during sign-up is placed for them; otherwise the first-bet tutorial runs.
          if (getFirstPick()) setAutoBet(true);
          else startTour(FIRST_BET_TOUR, "/");
        });
      }
    }, fresh ? 3000 : 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour, profile?.uid, inventoryLoaded, path, heroUp, heroWait]);

  // The starter kit tutorial hands straight on to the first bet.
  // Ending the first-bet tutorial before betting places the 10-credit bet for the player.
  const [autoBet, setAutoBet] = useState(false);
  const chained = useRef(0);
  useEffect(() => {
    if (!ended || ended.n === chained.current) return;
    chained.current = ended.n;
    if (ended.skipped) return;
    if (ended.id === FIRST_BET_TOUR.id && !ended.finished && profile && neverBet(profile, ctx.betCount)) setAutoBet(true);
    if (ended.id === STARTER_TOUR.id && STARTER_ITEMS.every((id) => ctx.owned.has(id)) && profile && !profile.tutorialGiftAt && neverBet(profile, ctx.betCount)) {
      if (getFirstPick()) setTimeout(() => setAutoBet(true), 900);
      else setTimeout(() => startTour(FIRST_BET_TOUR, "/"), 900);
    }
  }, [ended, ctx.owned, ctx.betCount, profile]);

  // Already satisfied / just satisfied: move on.
  useEffect(() => {
    if (!s) return;
    if (s.skipWhen?.(ctx) || s.doneWhen?.(ctx)) nextTourStep();
  }, [s, ctx]);

  // Open the step's screen when it starts.
  const pathRef = useRef(path);
  pathRef.current = path;
  useEffect(() => {
    if (s?.route && pathRef.current !== s.route) router.navigate(s.route as never);
  }, [tour?.id, step, s?.route]);

  useEffect(() => {
    if (s?.press) buzz.light();
  }, [s]);

  const layer = useTopTourLayer();
  const auto = tour?.id === FIRST_BET_TOUR.id || autoBet ? <AutoFirstBet run={autoBet} onDone={() => setAutoBet(false)} /> : null;
  if (!tour || !s) return <>{auto}{menu ? <TourMenu /> : null}</>;
  // A step can show the ? menu itself; its spotlight then draws inside the menu's modal.
  const tourMenu = s.showMenu ? <TourMenu inTour /> : null;
  if (!myTurn || layer) return <>{auto}{tourMenu}</>;
  return <>{auto}{tourMenu}{tourMenu ? null : <TourOverlay />}</>;
}

/**
 * The first-bet tutorial was ended early: open the prize box if it wasn't,
 * put 10 credits on the soonest open game's favourite, say so, remind them
 * about the free daily bet, and go Home.
 */
function AutoFirstBet({ run, onDone }: { run: boolean; onDone: () => void }) {
  const { upcoming } = useGames(["upcoming"]);
  const { profile, placeBet, bets } = useApp();
  const { show } = useToast();
  const latest = useRef({ upcoming, balance: profile?.balance ?? 0, paidBets: 0 });
  latest.current = { upcoming, balance: profile?.balance ?? 0, paidBets: bets.filter((b) => !b.freeBet && b.status !== "cancelled").length };
  const started = useRef(false);
  const [popup, setPopup] = useState<{ auto: boolean; close: () => void } | null>(null);
  useEffect(() => {
    if (!run || started.current) return;
    started.current = true;
    const stake = FIRST_BET_TOUR.stake ?? 100;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      try {
        if (!profile?.tutorialGiftAt) await api.claimTutorialGift({}).catch(() => {});
        // Wait for the board and the prize credits to land.
        for (let i = 0; i < 40 && (latest.current.balance < stake || !latest.current.upcoming.length); i++) await wait(250);
        const now = Date.now() + 5 * 60_000;
        // The side they called during sign-up, if that game is still open; else the soonest game's favourite.
        const called = getFirstPick();
        setFirstPick(null);
        const calledGame = called ? latest.current.upcoming.find((g) => g.id === called.gameId && g.priced && !g.disrupted && g.startsAt > now) : undefined;
        const game = calledGame ?? latest.current.upcoming.find((g) => g.priced && !g.disrupted && g.startsAt > now);
        const qs = game ? (["home", "away"] as const).map((sd) => quoteMarket(game, "ml", sd)).filter((q) => q.odds) : [];
        const q = (calledGame && called ? qs.find((x) => x.side === called.side) : undefined) ?? qs.sort((a, b) => (a.odds ?? 99) - (b.odds ?? 99))[0];
        // Never on top of a bet the player placed themselves.
        const ok =
          !!game && !!q && latest.current.paidBets === 0 && latest.current.balance >= stake
            ? await placeBet({
                gameId: game.id,
                side: q.side ?? undefined,
                market: "ml",
                selection: q.selection,
                stake,
                idempotencyKey: api.newIdempotencyKey(),
                expectedOdds: q.odds!,
                preview: {
                  gameId: game.id,
                  sport: game.sport,
                  side: q.side ?? "home",
                  market: "ml",
                  selection: q.selection,
                  line: null,
                  label: q.label,
                  startsAt: game.startsAt,
                  voidReason: null,
                  teamName: q.teamName,
                  teamAbbr: q.teamAbbr,
                  teamColor: q.teamColor,
                  opponentAbbr: q.opponentAbbr,
                  odds: q.odds!,
                  potentialPayout: Math.round(stake * q.odds!),
                  opponentUid: null,
                },
              })
            : false;
        router.navigate("/" as never);
        if (ok && game && q) {
          buzz.success();
          await new Promise<void>((resolve) => setPopup({ auto: true, close: resolve }));
          setPopup(null);
        }
        show({
          id: "tour_freebet_reminder",
          kind: "info",
          icon: "gift-outline",
          title: "Don't forget your free bet",
          body: "You get a free 100-credit bet every day. Tap to use it now.",
          cta: "Open",
          onPress: () => router.navigate({ pathname: "/", params: { vault: "freeBet" } } as never),
          durationMs: 8000,
        });
      } finally {
        onDone();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);
  if (!popup) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.sceneWrap, { backgroundColor: "rgba(4,10,24,0.92)" }]}>
      <PlacedScene auto onDone={popup.close} />
    </View>
  );
}

/** Full-screen "first bet placed" card: the ticket, what it pays, and a big button on. */
function PlacedScene({ onDone, auto }: { onDone: () => void; auto?: boolean }) {
  const c = useColors();
  const { bets } = useApp();
  const bet = useMemo(
    () => bets.filter((b) => !b.freeBet && b.status !== "cancelled").sort((a, b) => (b.placedAt?.seconds ?? 0) - (a.placedAt?.seconds ?? 0))[0],
    [bets]
  );
  const pop = useSharedValue(0.6);
  useEffect(() => {
    buzz.success();
    pop.value = withSequence(withSpring(1.12, { damping: 6 }), withSpring(1, { damping: 10 }));
  }, [pop]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return (
    <Animated.View entering={ZoomIn.duration(260)} style={[styles.placedCard, { backgroundColor: c.elevated, borderColor: c.primary }]}>
      <Animated.View style={[styles.placedIcon, { backgroundColor: c.alpha(c.primary, 0.15), borderColor: c.primary }, a]}>
        <MaterialCommunityIcons name="ticket-confirmation" size={72} color={c.primary} />
      </Animated.View>
      <Text style={[styles.brr, { color: c.primary, textAlign: "center" }]}>{auto ? "BET PLACED" : "YOU'RE ON THE BOARD!"}</Text>
      <Text style={[styles.title, { color: c.foreground, textAlign: "center" }]}>
        {auto ? "We placed your first bet for you" : "Your first bet is in"}
      </Text>
      {bet ? (
        <View style={[styles.placedTicket, { borderColor: bet.teamColor || c.border, backgroundColor: c.alpha(bet.teamColor || c.primary, 0.12) }]}>
          <Text style={[styles.placedTeam, { color: c.foreground }]} numberOfLines={1}>{bet.label || bet.teamName}</Text>
          <Text style={[styles.body, { color: c.mutedForeground }]}>vs {bet.opponentAbbr} · {bet.odds?.toFixed(2)}x</Text>
          <View style={styles.row}>
            <Text style={[styles.body, { color: c.mutedForeground }]}>Stake {bet.stake.toLocaleString()}</Text>
            <Text style={[styles.placedWin, { color: c.primary }]}>Returns {bet.potentialPayout.toLocaleString()}</Text>
          </View>
        </View>
      ) : null}
      <Text style={[styles.body, { color: c.mutedForeground, textAlign: "center" }]}>
        It's in My Bets on Home. Results pop up the moment the game goes final.
      </Text>
      <Pressable accessibilityRole="button" onPress={onDone} style={[styles.btn, styles.wide, { backgroundColor: c.primary, borderColor: c.primary }]}>
        <Text style={[styles.btnText, { color: c.primaryForeground, textAlign: "center" }]}>{auto ? "Got it" : "Next: your free bet"}</Text>
      </Pressable>
    </Animated.View>
  );
}

/** Mounted inside a Modal (bet slip, create league) so the spotlight can draw over it. */
export function TourModalLayer() {
  const [id] = useState(() => ({ n: 0 }));
  const top = useTopTourLayer();
  const { tour } = useTourState();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    id.n = pushTourLayer();
    const t = setTimeout(() => setOpen(true), 450);
    return () => {
      clearTimeout(t);
      popTourLayer(id.n);
    };
  }, [id]);
  if (!tour || !id.n || top !== id.n || !open) return null;
  return <TourOverlay />;
}

/** The spotlight, glow and popup for the current step. */
function TourOverlay() {
  const returning = useReturningPlayer();
  const c = useColors();
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { tour, step, pending } = useTourState();
  const s = tour?.steps[step];
  const myTurn = true;

  // Keep the popup above the keyboard.
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", (e) => setKb(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKb(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const [glows, setGlows] = useState<Rect[]>([]);
  const kbRef = useRef(0);
  kbRef.current = kb;

  // Track the target on screen (it moves with scrolling, keyboards, layout).
  const [rect, setRect] = useState<Rect | null>(null);
  const [missing, setMissing] = useState(false);
  // measureInWindow is in window space; the overlay may not sit at the window's
  // origin (modal sheets, safe-area/status-bar offsets), so subtract its own origin.
  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  useEffect(() => {
    setRect(null);
    setMissing(false);
    setGlows([]);
    if (!s?.target || !myTurn) return;
    const target = s.target;
    let lastScroll = 0;
    let alive = true;
    const since = Date.now();
    // Sheets slide up and lists re-lay out after a pick: only spotlight once the
    // step has settled and the target has measured the same twice in a row.
    let prev: Rect | null = null;
    const found = (r: Rect | null) => {
      if (!alive) return;
      const same = !!r && !!prev && Math.abs(prev.x - r.x) < 1 && Math.abs(prev.y - r.y) < 1 && Math.abs(prev.w - r.w) < 1 && Math.abs(prev.h - r.h) < 1;
      prev = r;
      if (!r && s.optional && Date.now() - since > SETTLE_MS + 700) {
        alive = false;
        nextTourStep();
        return;
      }
      if (r && (!same || Date.now() - since < SETTLE_MS)) return;
      setRect((p) => (r && p && Math.abs(p.x - r.x) < 1 && Math.abs(p.y - r.y) < 1 && Math.abs(p.w - r.w) < 1 && Math.abs(p.h - r.h) < 1 ? p : r));
      setMissing(!r && Date.now() - since > MISSING_MS);
    };
    const tick = () => {
      rootRef.current?.measureInWindow((ox, oy) => {
        origin.current = { x: ox || 0, y: oy || 0 };
      });
      if (target.startsWith("tab:")) {
        const i = TABS.indexOf(target.slice(4));
        const barH = isLiquidGlassAvailable() ? 49 + insets.bottom : Platform.OS === "web" ? 72 : 64;
        if (i < 0) return found(null);
        if (isLiquidGlassAvailable()) {
          // Floating glass pill: inset from the sides, sits just above the home indicator.
          const side = 20;
          const pillH = 62;
          const pillBottom = H - Math.max(insets.bottom - 14, 8);
          const cell = (W - side * 2) / TABS.length;
          return found({ x: side + cell * i + 4, y: pillBottom - pillH + 4, w: cell - 8, h: pillH - 8 });
        }
        const cell = W / TABS.length;
        found({ x: cell * i + 6, y: H - barH + 4, w: cell - 12, h: Math.min(barH, 58) - 8 });
        return;
      }
      const t = getTarget(target);
      const node = t?.ref.current;
      if (!node) return found(null);
      node.measureInWindow((wx, wy, w, h) => {
        if (!w && !h) return found(null);
        const x = wx - origin.current.x;
        const y = wy - origin.current.y;
        const fallback = () => {
          const off = y < insets.top + 40 || y + h > (kbRef.current ? H - kbRef.current - 16 : H * 0.7);
          if (off && t.scrollBy && Date.now() - lastScroll > 1200) {
            lastScroll = Date.now();
            t.scrollBy(kbRef.current ? y + h - (H - kbRef.current - 24) : y - H * 0.28);
          }
          found({ x, y, w, h });
        };
        if (!t.measureList || kbRef.current) return fallback();
        // Keep it inside the visible part of its own list (which may start low, under a stage).
        t.measureList((lx, ly, lw, lh) => {
          if (!lw && !lh) return fallback();
          ly -= origin.current.y;
          const top = Math.max(ly, insets.top + 40);
          const bottom = Math.max(Math.min(H * 0.7, ly + lh), Math.min(ly + lh, ly + h + 24));
          if ((y < top || y + h > bottom) && Date.now() - lastScroll > 1200) {
            lastScroll = Date.now();
            const want = Math.max(top + 12, Math.min(H * 0.28, bottom - h - 12));
            t.scrollBy?.(y - want);
          }
          found({ x, y, w, h });
        });
      });
      if (s.glow?.length) {
        const out: Rect[] = [];
        let left = s.glow.length;
        s.glow.forEach((g) => {
          const n = getTarget(g)?.ref.current;
          if (!n) return void (--left || setGlows(out.slice()));
          n.measureInWindow((gx, gy, gw, gh) => {
            if (gw || gh) out.push({ x: gx - origin.current.x - PAD, y: gy - origin.current.y - PAD, w: gw + PAD * 2, h: gh + PAD * 2 });
            if (!--left && alive)
              setGlows((p) => (p.length === out.length && p.every((q, i) => Math.abs(q.x - out[i].x) < 1 && Math.abs(q.y - out[i].y) < 1) ? p : out.slice()));
          });
        });
      }
    };
    tick();
    const id = setInterval(tick, 200);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [s, myTurn, W, H, insets.top, insets.bottom]);

  if (!tour || !s) return null;
  if (s.scene) return <Scene scene={s.scene} tourTitle={tour.title} step={step} total={tour.steps.length} />;

  const hole = rect ? { x: rect.x - PAD, y: rect.y - PAD, w: rect.w + PAD * 2, h: rect.h + PAD * 2 } : null;
  const pressing = !!s.press && !!hole;
  const below = hole ? hole.y + hole.h / 2 < H * 0.5 : false;
  const gap = pressing ? 54 : 16;
  const calloutPos = s.noDim
    ? { top: insets.top + 12 }
    : kb
    ? hole
      ? hole.y - insets.top > 200
        ? { bottom: H - hole.y + 12 }
        : { top: hole.y + hole.h + 12, maxHeight: Math.max(120, H - kb - hole.y - hole.h - 24) }
      : { top: insets.top + 12 }
    : hole
    ? below
      ? { top: Math.min(hole.y + hole.h + gap, H - 240) }
      : { bottom: Math.min(H - hole.y + gap, H - insets.top - 220) }
    : { top: H * 0.3 };
  const last = step === tour.steps.length - 1;
  const canNext = !s.press || missing;
  // Don't flash the popup in the middle before the target has been found.
  const waiting = !!s.target && !hole && !missing && !s.noDim;

  const r = 14;
  const dim = hole
    ? `M0 0H${W}V${H}H0Z M${hole.x + r} ${hole.y}H${hole.x + hole.w - r}Q${hole.x + hole.w} ${hole.y} ${hole.x + hole.w} ${hole.y + r}V${hole.y + hole.h - r}Q${hole.x + hole.w} ${hole.y + hole.h} ${hole.x + hole.w - r} ${hole.y + hole.h}H${hole.x + r}Q${hole.x} ${hole.y + hole.h} ${hole.x} ${hole.y + hole.h - r}V${hole.y + r}Q${hole.x} ${hole.y} ${hole.x + r} ${hole.y}Z`
    : `M0 0H${W}V${H}H0Z`;

  return (
    <View ref={rootRef} collapsable={false} style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Svg width={W} height={H} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Path d={dim} fill={s.noDim ? "rgba(0,0,0,0)" : "rgba(0,0,0,0.62)"} fillRule="evenodd" />
      </Svg>

      {/* Touch: only the spotlit control on a press step; nothing underneath otherwise. */}
      {pressing && hole ? (
        <>
          <Blocker style={{ left: 0, top: 0, width: W, height: Math.max(0, hole.y) }} />
          <Blocker style={{ left: 0, top: hole.y + hole.h, width: W, height: Math.max(0, H - hole.y - hole.h) }} />
          <Blocker style={{ left: 0, top: hole.y, width: Math.max(0, hole.x), height: hole.h }} />
          <Blocker style={{ left: hole.x + hole.w, top: hole.y, width: Math.max(0, W - hole.x - hole.w), height: hole.h }} />
        </>
      ) : (
        <Blocker style={StyleSheet.absoluteFill} />
      )}

      {/* A tab-bar step never depends on the spotlight lining up with the real bar (the native
          bar's layout varies with tab count and iOS version): tapping the glow opens the tab. */}
      {pressing && hole && s.target?.startsWith("tab:") ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={s.title}
          onPress={() => {
            const name = s.target!.slice(4);
            router.navigate((name === "index" ? "/(tabs)" : `/(tabs)/${name}`) as never);
          }}
          style={[styles.abs, { left: hole.x, top: hole.y, width: hole.w, height: hole.h }]}
        />
      ) : null}

      {hole && glows.length ? glows.map((g, i) => <Glow key={i} hole={g} color={c.primary} />) : hole ? <Glow hole={hole} color={c.primary} /> : null}
      {pressing && hole && !kb ? <PressHint hole={hole} below={below} color={c.primary} fg={c.primaryForeground} label={s.pressLabel ?? "Press this button"} /> : null}

      {waiting ? null : <Animated.View
        key={`${tour.id}:${step}`}
        entering={FadeIn.duration(220)}
        style={[styles.callout, calloutPos, { backgroundColor: c.elevated, borderColor: c.alpha(c.primary, 0.6) }]}
      >
        <View style={styles.row}>
          <Text style={[styles.count, { color: c.primary }]}>
            {tour.title.toUpperCase()} · {step + 1}/{tour.steps.length}
          </Text>
          {tour.hidden ? (
            returning ? <SkipLink color={c.mutedForeground} /> : null
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="End tutorial" hitSlop={10} onPress={() => endTour()}>
              <Text style={[styles.end, { color: c.mutedForeground }]}>End tutorial</Text>
            </Pressable>
          )}
        </View>
        <Text style={[styles.title, { color: c.foreground }]}>{s.title}</Text>
        <Text style={[styles.body, { color: c.mutedForeground }]}>{s.body}</Text>
        {pending ? (
          <View style={[styles.row, { justifyContent: "flex-end" }]}>
            <Pressable accessibilityRole="button" onPress={() => Keyboard.dismiss()} style={[styles.btn, { backgroundColor: c.primary, borderColor: c.primary }]}>
              <Text style={[styles.btnText, { color: c.primaryForeground }]}>Done</Text>
            </Pressable>
          </View>
        ) : s.press && !missing ? (
          <View style={styles.row}>
            <MaterialCommunityIcons name="gesture-tap" size={16} color={c.primary} />
            <Text style={[styles.hint, { color: c.primary }]}>{hole ? "Press the glowing button to keep going" : "Getting there…"}</Text>
          </View>
        ) : null}
        {canNext ? (
          <View style={[styles.row, { justifyContent: "flex-end", gap: 10 }]}>
            {step > 0 && !tour.steps[step - 1]?.press ? (
              <Pressable accessibilityRole="button" onPress={prevTourStep} style={[styles.btn, { borderColor: c.border }]}>
                <Text style={[styles.btnText, { color: c.foreground }]}>Back</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => (last ? endTour(true) : nextTourStep())}
              style={[styles.btn, { backgroundColor: c.primary, borderColor: c.primary }]}
            >
              <Text style={[styles.btnText, { color: c.primaryForeground }]}>{last ? "Finish" : step === 0 ? "Let's go" : "Next"}</Text>
            </Pressable>
          </View>
        ) : null}
      </Animated.View>}
    </View>
  );
}

function Blocker({ style }: { style: object }) {
  return <View style={[styles.abs, style]} onStartShouldSetResponder={() => true} />;
}

function Glow({ hole, color }: { hole: Rect; color: string }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [p]);
  const a = useAnimatedStyle(() => ({
    opacity: 0.55 + p.value * 0.45,
    transform: [{ scale: 1 + p.value * 0.04 }],
    shadowOpacity: 0.5 + p.value * 0.5,
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.abs,
        styles.glow,
        { left: hole.x, top: hole.y, width: hole.w, height: hole.h, borderColor: color, shadowColor: color },
        Platform.OS === "web" ? ({ boxShadow: `0 0 18px 4px ${color}` } as object) : null,
        a,
      ]}
    />
  );
}

function PressHint({ hole, below, color, fg, label }: { hole: Rect; below: boolean; color: string; fg: string; label: string }) {
  const y = useSharedValue(0);
  useEffect(() => {
    y.value = withRepeat(withSequence(withTiming(below ? 6 : -6, { duration: 420 }), withTiming(0, { duration: 420 })), -1);
  }, [y, below]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const { width: W } = useWindowDimensions();
  const left = Math.max(12, Math.min(W - 212, hole.x + hole.w / 2 - 100));
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.abs, styles.pill, { left, backgroundColor: color }, below ? { top: hole.y + hole.h + 10 } : { top: hole.y - 44 }, a]}
    >
      <MaterialCommunityIcons name={below ? "hand-pointing-up" : "hand-pointing-down"} size={18} color={fg} />
      <Text style={[styles.pillText, { color: fg }]} numberOfLines={1}>{label}</Text>
    </Animated.View>
  );
}

/* ── full-screen moments ─────────────────────────────────────────────────── */

function Scene({ scene, tourTitle, step, total }: { scene: "cold" | "prize" | "placed"; tourTitle: string; step: number; total: number }) {
  const firstRun = !!useTourState().tour?.hidden;
  const returning = useReturningPlayer();
  const c = useColors();
  // A card with a live character stays hidden (still loading underneath) until the character
  // is drawn and already moving, so it never appears loading or mid-blend.
  const needsAvatar = scene === "cold";
  const [avatarUp, setAvatarUp] = useState(!needsAvatar);
  const reveal = useSharedValue(needsAvatar ? 0 : 1);
  useEffect(() => {
    if (avatarUp) return;
    const t = setTimeout(() => setAvatarUp(true), 8000); // never hold the tutorial forever
    return () => clearTimeout(t);
  }, [avatarUp]);
  useEffect(() => {
    if (!avatarUp) return;
    reveal.value = withTiming(1, { duration: 160 });

    if (needsAvatar) buzz.medium();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarUp, reveal]);
  const revealStyle = useAnimatedStyle(() => ({ opacity: reveal.value }));
  if (scene === "placed")
    return (
      <View style={[StyleSheet.absoluteFill, styles.sceneWrap, { backgroundColor: "rgba(4,10,24,0.92)" }]}>
        <PlacedScene onDone={nextTourStep} />
      </View>
    );
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.sceneWrap, { backgroundColor: "rgba(4,10,24,0.88)" }, revealStyle]}>
      <View style={[styles.sceneCard, { backgroundColor: c.elevated, borderColor: c.alpha(c.primary, 0.6) }]}>
        <View style={styles.row}>
          <Text style={[styles.count, { color: c.primary }]}>
            {tourTitle.toUpperCase()} · {step + 1}/{total}
          </Text>
          {firstRun ? (
            returning ? <SkipLink color={c.mutedForeground} /> : null
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="End tutorial" hitSlop={10} onPress={() => endTour()}>
              <Text style={[styles.end, { color: c.mutedForeground }]}>End tutorial</Text>
            </Pressable>
          )}
        </View>
        {scene === "cold" ? <ColdScene onReady={() => setAvatarUp(true)} /> : <PrizeScene />}
      </View>
    </Animated.View>
  );
}

/** "BRRRRR" — the bare character shivering in the snow. */
function ColdScene({ onReady }: { onReady: () => void }) {
  const c = useColors();
  const { profile } = useApp();
  const { byId } = useCatalog();
  const shake = useSharedValue(0);
  const fall = useSharedValue(0);
  useEffect(() => {
    shake.value = withRepeat(withSequence(withTiming(1, { duration: 55 }), withTiming(-1, { duration: 55 })), -1, true);
    fall.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.linear }), -1, false);
  }, [shake, fall]);
  // The character's own shiver (dances.ts); it loops until the card closes.
  const shiverMove = useMemo(() => ({ id: "shiver_loop", n: 1 }), []);
  const pre = useColdStage();
  const { width: W } = useWindowDimensions();
  const boxSize = useMemo(() => coldStageSize(W), [W]);
  const boxRef = useRef<React.ComponentRef<typeof View>>(null);
  const placeBox = () => boxRef.current?.measureInWindow((x, y) => placeColdStage({ x, y }));
  // The pre-built character reports ready on its own (often before the card even opens).
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  useEffect(() => {
    if (pre.on && pre.ready) readyRef.current();
  }, [pre.on, pre.ready]);
  // Re-place after the card's layout settles; tear the stage down when the card closes.
  useEffect(() => {
    if (!pre.on) return;
    const t = setTimeout(placeBox, 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pre.on]);
  useEffect(() => () => stopColdStage(), []);
  const text = useAnimatedStyle(() => ({ transform: [{ translateX: -shake.value * 2 }, { translateY: shake.value }] }));
  const flakes = useAnimatedStyle(() => ({ transform: [{ translateY: fall.value * 260 - 40 }] }));
  return (
    <View style={{ gap: 12, alignItems: "center" }}>
      <View style={[styles.coldStage, { backgroundColor: c.alpha("#7FC8FF", 0.14), borderColor: c.alpha("#7FC8FF", 0.4) }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, flakes]}>
          {FLAKES.map((f, i) => (
            <MaterialCommunityIcons key={i} name="snowflake" size={f.s} color="#CFEAFF" style={{ position: "absolute", left: `${f.x}%`, top: f.y, opacity: 0.85 }} />
          ))}
        </Animated.View>
        {pre.on ? (
          // Built since sign-up at the root (ColdStageHost): reserve its box and put it here.
          <View ref={boxRef} collapsable={false} onLayout={placeBox} style={boxSize} />
        ) : (
          <View style={StyleSheet.absoluteFill}>
            <AvatarDisplay avatar={profile?.avatar} equipped={{}} catalog={byId} size="lg" interactive={false} move={shiverMove} onReady={onReady} />
          </View>
        )}
      </View>
      <Animated.Text style={[styles.brr, { color: "#9AD4FF" }, text]}>BRRRRR</Animated.Text>
      <Text style={[styles.title, { color: c.foreground, textAlign: "center" }]}>You must be cold. Let's buy some clothes.</Text>
      <Text style={[styles.body, { color: c.mutedForeground, textAlign: "center" }]}>
        The starter kit — tee, shorts and trainers — is free. We'll walk you to it.
      </Text>
      <Pressable accessibilityRole="button" onPress={nextTourStep} style={[styles.btn, styles.wide, { backgroundColor: c.primary, borderColor: c.primary }]}>
        <Text style={[styles.btnText, { color: c.primaryForeground, textAlign: "center" }]}>Let's go shopping</Text>
      </Pressable>
    </View>
  );
}

const FLAKES = [
  { x: 8, y: 0, s: 14 }, { x: 22, y: 60, s: 10 }, { x: 40, y: 20, s: 16 }, { x: 58, y: 80, s: 11 },
  { x: 72, y: 10, s: 13 }, { x: 86, y: 50, s: 15 }, { x: 15, y: 120, s: 12 }, { x: 64, y: 140, s: 10 },
  { x: 33, y: 170, s: 13 }, { x: 80, y: 190, s: 11 },
];

/** The first-bet prize box: tap to open, 10 credits from the server (once per account). */
const COINS = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2 + (i % 2 ? 0.2 : -0.1);
  const d = 90 + (i % 3) * 28;
  return { dx: Math.cos(a) * d, dy: Math.sin(a) * d - 40, delay: (i % 4) * 40, size: 18 + (i % 3) * 4 };
});

function Coin({ dx, dy, delay, size, color }: { dx: number; dy: number; delay: number; size: number; color: string }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [t, delay]);
  const a = useAnimatedStyle(() => ({
    opacity: t.value < 0.75 ? 1 : 1 - (t.value - 0.75) * 4,
    transform: [{ translateX: dx * t.value }, { translateY: dy * t.value + 120 * t.value * t.value }, { rotate: `${t.value * 540}deg` }, { scale: 0.4 + t.value * 0.8 }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.abs, a]}>
      <MaterialCommunityIcons name="star-four-points-circle" size={size} color={color} />
    </Animated.View>
  );
}

function CountUp({ to, color }: { to: number; color: string }) {
  const [n, setN] = useState(0);
  const v = useSharedValue(0);
  const pop = useSharedValue(0.4);
  useEffect(() => {
    v.value = withTiming(to, { duration: 900, easing: Easing.out(Easing.quad) });
    pop.value = withSequence(withSpring(1.35, { damping: 6 }), withSpring(1, { damping: 10 }));
    const id = setInterval(() => setN(Math.round(v.value)), 40);
    const end = setTimeout(() => {
      clearInterval(id);
      setN(to);
      buzz.success();
    }, 950);
    return () => {
      clearInterval(id);
      clearTimeout(end);
    };
  }, [to, v, pop]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return <Animated.Text style={[styles.brr, { color }, a]}>+{n} CREDITS</Animated.Text>;
}

function PrizeScene() {
  const c = useColors();
  const reduced = useReducedMotion();
  const theme = PRIZE_BOX_THEME.gold;
  const [phase, setPhase] = useState<"closed" | "opening" | "open" | "error" | "ineligible">("closed");
  const [credits, setCredits] = useState(0);
  const idle = phase === "closed" || phase === "error";
  const breathe = useBreathe(idle, 1700);
  const pulse = useBreathe(phase === "opening", 900);
  const rattle = useSharedValue(0);
  const scale = useSharedValue(1);
  const glow = useSharedValue(0);

  useEffect(() => {
    glow.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [glow]);

  // Same opening rattle as SpinWheel's ChargingBox: snappy escalating left-right shakes
  // over a pulsing radial glass energy ring, then a spring pop on reveal.
  useEffect(() => {
    if (phase === "opening") {
      scale.value = withSequence(withTiming(0.88, { duration: 80 }), withSpring(1.06, { damping: 11, stiffness: 170 }));
      if (reduced) return;
      let alive = true;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const t0 = Date.now();
      const step = () => {
        if (!alive) return;
        const k = Math.min(1, (Date.now() - t0) / CHARGE_MS);
        const amp = 4 + 14 * k;
        rattle.value = withSequence(
          withTiming(amp, { duration: 45 }),
          withTiming(-amp, { duration: 90 }),
          withTiming(0, { duration: 45 })
        );
        if (k > 0.4) buzz.tick();
        timer = setTimeout(step, 190 - 90 * k);
      };
      step();
      return () => {
        alive = false;
        if (timer) clearTimeout(timer);
        cancelAnimation(rattle);
      };
    }
    cancelAnimation(rattle);
    rattle.value = withTiming(0, { duration: 150 });
    if (phase === "open") {
      scale.value = withSequence(withTiming(1.24, { duration: 160 }), withSpring(1.05, { damping: 8 }));
    } else {
      scale.value = withTiming(1, { duration: 150 });
    }
  }, [phase, reduced, rattle, scale]);

  const box = useAnimatedStyle(() => ({
    transform: [
      { translateY: idle ? -5 * breathe.value : 0 },
      { scale: idle ? 1 + 0.03 * breathe.value : scale.value },
      { rotate: `${rattle.value}deg` },
    ],
  }));
  const idleHalo = useAnimatedStyle(() => ({
    opacity: idle ? 0.34 + 0.28 * breathe.value : 0,
    transform: [{ scale: 0.94 + 0.16 * breathe.value }],
  }));
  const chargeRing = useAnimatedStyle(() => ({
    opacity: phase === "opening" ? 0.25 + 0.35 * pulse.value : 0,
    transform: [{ scale: 0.92 + 0.22 * pulse.value }],
  }));
  const rays = useAnimatedStyle(() => ({
    opacity: phase === "open" ? 0.35 + glow.value * 0.4 : 0,
    transform: [{ rotate: `${glow.value * 90}deg` }, { scale: 1 + glow.value * 0.15 }],
  }));

  const open = async () => {
    if (phase !== "closed" && phase !== "error") return;
    setPhase("opening");
    buzz.heavy();
    const minShake = new Promise((r) => setTimeout(r, CHARGE_MS));
    try {
      const [res] = await Promise.all([api.claimTutorialGift({}), minShake]);
      setCredits(res.already ? 0 : res.credits);
      setPhase("open");
      buzz.heavy();
    } catch (e) {
      await minShake;
      setPhase((e as { code?: string })?.code?.includes("failed-precondition") ? "ineligible" : "error");
    }
  };
  return (
    <View style={{ gap: 12, alignItems: "center" }}>
      <View style={styles.giftStage}>
        <Animated.View pointerEvents="none" style={[styles.rays, { backgroundColor: c.alpha(c.primary, 0.25) }, rays]} />
        <Animated.View pointerEvents="none" style={[styles.giftHalo, { backgroundColor: theme.glow }, idleHalo]} />
        <Animated.View
          pointerEvents="none"
          style={[styles.chargeRing, { borderColor: theme.accent, backgroundColor: theme.glow + "22" }, chargeRing]}
        />
        {phase === "open" && credits ? COINS.map((k, i) => <Coin key={i} {...k} color={i % 2 ? c.primary : "#FFD54A"} />) : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Open free bet box" disabled={!idle} onPress={open}>
          <Animated.View style={box}>
            <PrizeBoxArt tier="gold" size={156} />
          </Animated.View>
        </Pressable>
      </View>
      {phase === "open" ? (
        credits ? (
          <CountUp to={credits} color={c.primary} />
        ) : (
          <Animated.Text entering={ZoomIn.duration(300)} style={[styles.brr, { color: c.primary }]}>ALREADY OPENED</Animated.Text>
        )
      ) : null}
      <Text style={[styles.title, { color: c.foreground, textAlign: "center" }]}>
        {phase === "open" ? "Your free bet is ready." : "This time, we'll give you a free bet!"}
      </Text>
      <Text style={[styles.body, { color: c.mutedForeground, textAlign: "center" }]}>
        {phase === "open"
          ? "We'll walk you through placing it on a game. Win and it pays out automatically when the game ends."
          : phase === "error"
            ? "Couldn't open it — check your connection and try again."
            : phase === "ineligible"
              ? "This box is only for players who haven't placed a bet yet."
              : "Tap the box to open it — your first bet is on the house."}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={phase === "open" ? nextTourStep : phase === "ineligible" ? () => endTour() : open}
        disabled={phase === "opening"}
        style={[styles.btn, styles.wide, { backgroundColor: c.primary, borderColor: c.primary, opacity: phase === "opening" ? 0.6 : 1 }]}
      >
        <Text style={[styles.btnText, { color: c.primaryForeground, textAlign: "center" }]}>
          {phase === "open" ? "Let's bet" : phase === "opening" ? "Opening…" : phase === "error" ? "Try again" : phase === "ineligible" ? "Close" : "Open it"}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: "absolute" },
  glow: { borderWidth: 3, borderRadius: 14, shadowRadius: 14, shadowOffset: { width: 0, height: 0 }, elevation: 12 },
  pill: { width: 200, paddingHorizontal: 10, height: 34, borderRadius: 17, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  pillText: { fontSize: 13, fontFamily: "Inter_800ExtraBold" },
  callout: { position: "absolute", left: 16, right: 16, borderRadius: 18, borderWidth: 1.5, padding: 16, gap: 8, maxWidth: 520, alignSelf: "center", shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 20, elevation: 16 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  count: { fontSize: 11, fontFamily: "Inter_800ExtraBold", letterSpacing: 0.8, flex: 1 },
  end: { fontSize: 12, fontFamily: "Inter_600SemiBold", textDecorationLine: "underline" },
  title: { fontSize: 19, fontFamily: "Inter_800ExtraBold" },
  body: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  hint: { flex: 1, fontSize: 13, fontFamily: "Inter_700Bold" },
  btn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12, borderWidth: 1 },
  btnText: { fontSize: 14, fontFamily: "Inter_700Bold" },
  wide: { alignSelf: "stretch", paddingVertical: 14 },
  sceneWrap: { alignItems: "center", justifyContent: "center", padding: 16 },
  sceneCard: { width: "100%", maxWidth: 440, borderRadius: 22, borderWidth: 1.5, padding: 18, gap: 10 },
  coldStage: { width: "100%", height: 230, borderRadius: 18, borderWidth: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  coldAvatar: { width: 150, height: 210 },
  brr: { fontSize: 38, fontFamily: "Inter_900Black", letterSpacing: 2 },
  placedCard: { width: "100%", maxWidth: 440, borderRadius: 24, borderWidth: 2, padding: 22, gap: 14, alignItems: "center" },
  placedIcon: { width: 130, height: 130, borderRadius: 30, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  placedTicket: { alignSelf: "stretch", borderWidth: 1.5, borderRadius: 16, padding: 14, gap: 4 },
  placedTeam: { fontSize: 20, fontFamily: "Inter_800ExtraBold" },
  placedWin: { fontSize: 15, fontFamily: "Inter_800ExtraBold" },
  giftStage: { width: "100%", height: 200, alignItems: "center", justifyContent: "center" },
  rays: { position: "absolute", width: 220, height: 220, borderRadius: 40 },
  giftHalo: { position: "absolute", width: 120, height: 120, borderRadius: 60 },
  chargeRing: { position: "absolute", width: 168, height: 168, borderRadius: 84, borderWidth: 1.5 },
});
