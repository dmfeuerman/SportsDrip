import { MaterialCommunityIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { haptic as buzz } from "@/lib/motion";
import React, { useEffect, useState } from "react";
import { OVERLAY, useOverlayTurn } from "@/lib/overlayTurns";
import { Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/fx/Tap";
import { Button, CloseButton, Pill } from "@/components/ui";
import { GlassModalSurface } from "@/components/ui/LiquidGlass";
import { useColors } from "@/hooks/useColors";
import { closeWalkthrough, useWalkthroughState } from "@/lib/settings";
import { APP_NAME } from "@/constants/brand";

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>["name"];

interface Slide {
  key: string;
  badge: string;
  icon: IconName;
  tone: "money" | "league" | "accent" | "positive" | "debt";
  title: string;
  subtitle: string;
  bullets: Array<{ icon: IconName; title: string; desc: string }>;
}

const SLIDES: Slide[] = [
  {
    key: "betting",
    badge: "PICKS & CREDITS",
    icon: "lightning-bolt",
    tone: "money",
    title: "Two Wallets: Credits & League Tokens",
    subtitle: `Everything in ${APP_NAME} is free: no real money, ever. Credits are your personal bankroll for picks, drip and 1v1 challenges. League Tokens only live inside a league season.`,
    bullets: [
      {
        icon: "gift-outline",
        title: "Free Daily Bet",
        desc: "Every day you get a free 2,500-credit bet on any upcoming game. On Home, tap Use Now on the Daily Free Bet strip (or open the Prize Vault → Free Bet), pick a side and press Lock In Free Bet. You keep the winnings; it costs you nothing.",
      },
      {
        icon: "scoreboard-outline",
        title: "Moneylines, Spreads, Totals & Parlays",
        desc: "Back NFL, NBA, MLB, NHL, NCAAF, NCAAB and Soccer. Every team shows its record, streak and last five. Tap any price to open the bet slip, then Add to Parlay Instead to start a parlay; stack 2 to 10 legs into one ticket.",
      },
      {
        icon: "ticket-confirmation-outline",
        title: "Result Breakdowns",
        desc: "Tap My Bets on Home (or any bet in Activity or a Player Profile) for the full ticket. Open bets can be canceled there until kickoff.",
      },
    ],
  },
  {
    key: "streaks",
    badge: "STREAKS & QUESTS",
    icon: "fire",
    tone: "accent",
    title: "Keep the Streak Alive",
    subtitle: "Make at least one pick each day (ET) to grow your streak and boost your Prize Box payouts.",
    bullets: [
      {
        icon: "wrench-outline",
        title: "Streak Repairs",
        desc: "Missed a day? Make 2 picks the next day to repair your streak.",
      },
      {
        icon: "account-multiple-check",
        title: "Friend Streaks 🔥",
        desc: "Pick on the same day as a friend to build a shared streak. The count shows next to their name on the Friends tab.",
      },
      {
        icon: "flag-checkered",
        title: "Level Challenges",
        desc: "Every level has its own XP challenges, like \"Place 5 bets\" or \"Buy 2 items\". Each pays once per level. Do the ones you like."
      },
    ],
  },
  {
    key: "progress",
    badge: "LEVELS & STREAKS",
    icon: "star-circle",
    tone: "positive",
    title: "Level Up & Climb",
    subtitle: "Complete level challenges to earn XP. Levels unlock exclusive gear, and a daily pick keeps your streak going.",
    bullets: [
      {
        icon: "fire",
        title: "Pick Streaks & Freezes",
        desc: "Make a pick each day to build a streak. A freeze covers a day you miss, and you earn another every seven days.",
      },
      {
        icon: "account-multiple",
        title: "Friend Streaks",
        desc: "When you and a friend both pick on the same day, you build a shared streak. Miss a day and it ends for both of you.",
      },
      {
        icon: "trophy-award",
        title: "Trophies",
        desc: "Unlock achievements and pin your favorite trophy to the top of your profile.",
      },
    ],
  },
  {
    key: "leagues",
    badge: "LEAGUES",
    icon: "trophy",
    tone: "league",
    title: "Compete in Custom Leagues",
    subtitle: "Everyone starts with the same League Tokens. Best net worth when the season ends wins.",
    bullets: [
      {
        icon: "podium",
        title: "Bankroll, H2H, Pick'em & Survivor",
        desc: "Pick the format: classic bankroll, head-to-head matchups, Pick'em or Survivor. Run it for a weekend or a whole season.",
      },
      {
        icon: "sword-cross",
        title: "Chat Challenges & Group Parlays",
        desc: "Send a pick to the league chat as a challenge for anyone to take the other side, or build a multi-leg Group Parlay with league-mates.",
      },
      {
        icon: "home-city-outline",
        title: "The House & Loans",
        desc: "Low on tokens? Borrow from The House or a league-mate at a flat rate: borrow 100 at 10%, pay back 110, never more.",
      },
    ],
  },
  {
    key: "social",
    badge: "FRIENDS & CREW",
    icon: "account-group",
    tone: "accent",
    title: "Talk Trash, Tail & Challenge",
    subtitle: "Your crew's picks, wins and losses show up in the feed and chat as they happen.",
    bullets: [
      {
        icon: "account-multiple-plus",
        title: "Tail, Fade & React",
        desc: "Ride a friend's pick, take the other side, or react — and send a dance move when they lose.",
      },
      {
        icon: "sword-cross",
        title: "1v1 Challenges",
        desc: "Open any friend's profile to challenge them head-to-head or invite them into a league.",
      },
      {
        icon: "forum-outline",
        title: "DMs & League Chat",
        desc: "Message friends 1-on-1 or talk smack in your league room, with reply threads on every message.",
      },
    ],
  },
  {
    key: "drip",
    badge: "PRIZES & DRIP SHOP",
    icon: "tshirt-crew-outline",
    tone: "money",
    title: "Earn Rewards, Dress the Part",
    subtitle: "Spend credits in the Drip Shop on gear, dance moves and scenes, then wear them from your Locker.",
    bullets: [
      {
        icon: "treasure-chest",
        title: "Prize Boxes",
        desc: "Tap the Prize Vault on Home, press Start Timer on a Bronze, Silver or Gold box, press Open Box when the timer's up, and spin for credits. Your streak adds a bonus.",
      },
      {
        icon: "star-four-points",
        title: "Featured & Leaving Soon",
        desc: "The Drip Shop spotlights featured items and limited drops — grab them before the timer runs out.",
      },
      {
        icon: "gift-outline",
        title: "Gift a Friend",
        desc: "Open any item and press Gift to a friend to send it straight to their wardrobe.",
      },
    ],
  },
  {
    key: "help",
    badge: "YOU'RE SET",
    icon: "help-circle-outline",
    tone: "positive",
    title: "Play Your Way",
    subtitle: "Credits and League Tokens are virtual and have no cash value.",
    bullets: [
      {
        icon: "shield-check-outline",
        title: "Healthy-Play Limits",
        desc: "Set a daily pick limit or take a break anytime from Settings. Alerts and quiet hours live there too.",
      },
      {
        icon: "bell-ring-outline",
        title: "Smart Alerts",
        desc: "Lock reminders before kickoff, live sweat alerts and results — capped so we never spam you.",
      },
      {
        icon: "help-circle-outline",
        title: "Re-open Anytime",
        desc: "Tap ? on Home or ⋯ in the Locker (or Settings → Tutorials), then How it all works, to revisit this guide. The hands-on tutorials live in the same menu.",
      },
    ],
  },
];

export default function AppWalkthroughModal({ autoTrigger = false }: { autoTrigger?: boolean }) {
  const c = useColors();
  const { seen, open, hydrated } = useWalkthroughState();
  const [index, setIndex] = useState(0);
  const [autoShown, setAutoShown] = useState(false);

  useEffect(() => {
    if (autoTrigger && hydrated && !seen && !autoShown) {
      const t = setTimeout(() => {
        setAutoShown(true);
      }, 600);
      return () => clearTimeout(t);
    }
  }, [autoTrigger, hydrated, seen, autoShown]);

  const visible = open || (autoTrigger && hydrated && !seen && autoShown);

  useEffect(() => {
    if (visible) setIndex(0);
  }, [visible]);

  // Opened from Help: show now. Auto-shown on first run: wait its turn behind results and level-ups.
  const myTurn = useOverlayTurn("walkthrough", visible && !open, OVERLAY.walkthrough);
  if (!visible || (!open && !myTurn)) return null;

  const slide = SLIDES[index] ?? SLIDES[0]!;
  const isLast = index === SLIDES.length - 1;
  const accentColor =
    slide.tone === "money"
      ? c.primary
      : slide.tone === "league"
        ? c.league
        : slide.tone === "debt"
          ? c.debt
          : slide.tone === "positive"
            ? c.positive
            : c.accent;

  const handleClose = () => {
    buzz.tick();
    setAutoShown(false);
    closeWalkthrough();
  };

  const handleNext = () => {
    buzz.tick();
    if (isLast) {
      handleClose();
    } else {
      setIndex((i) => Math.min(SLIDES.length - 1, i + 1));
    }
  };

  const handlePrev = () => {
    buzz.tick();
    setIndex((i) => Math.max(0, i - 1));
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={handleClose} statusBarTranslucent>
      <View style={styles.scrim}>
        {Platform.OS !== "web" ? (
          <BlurView intensity={42} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(4, 6, 12, 0.64)" }]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} accessibilityLabel="Close walkthrough" />
        <GlassModalSurface id={`walk_${slide.key}`} glowColor={accentColor} style={styles.card}>
          {/* Top Bar */}
          <View style={styles.topRow}>
            <Pill label={slide.badge} tone={slide.tone} icon={slide.icon} />
            <Text style={[styles.stepCounter, { color: c.mutedForeground }]}>
              {index + 1} / {SLIDES.length}
            </Text>
            <CloseButton onPress={handleClose} label="Close Guide" />
          </View>

          {/* Slide Hero */}
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            <View style={[styles.heroIconWrap, { backgroundColor: c.alpha(accentColor, 0.14), borderColor: c.alpha(accentColor, 0.4) }]}>
              <MaterialCommunityIcons name={slide.icon} size={36} color={accentColor} />
            </View>
            <Text style={[styles.title, { color: c.foreground }]}>{slide.title}</Text>
            <Text style={[styles.subtitle, { color: c.mutedForeground }]}>{slide.subtitle}</Text>

            {/* Feature Bullets */}
            <View style={styles.bullets}>
              {slide.bullets.map((b) => (
                <View key={b.title} style={[styles.bulletCard, { backgroundColor: c.alpha(c.secondary, c.isDark ? 0.55 : 0.7), borderColor: c.isDark ? c.alpha("#FFFFFF", 0.12) : c.border }]}>
                  <View style={[styles.bulletIcon, { backgroundColor: c.alpha(accentColor, 0.14) }]}>
                    <MaterialCommunityIcons name={b.icon} size={18} color={accentColor} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.bulletTitle, { color: c.foreground }]}>{b.title}</Text>
                    <Text style={[styles.bulletDesc, { color: c.mutedForeground }]}>{b.desc}</Text>
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>

          {/* Dots */}
          <View style={styles.dots}>
            {SLIDES.map((s, i) => (
              <Pressable
                key={s.key}
                onPress={() => setIndex(i)}
                hitSlop={6}
                style={[
                  styles.dot,
                  {
                    backgroundColor: i === index ? accentColor : c.border,
                    width: i === index ? 22 : 8,
                  },
                ]}
              />
            ))}
          </View>

          {/* Footer Actions */}
          <View style={styles.footer}>
            {index > 0 ? (
              <Button label="Back" variant="secondary" onPress={handlePrev} style={{ flex: 1 }} />
            ) : (
              <Button label="Skip" variant="ghost" onPress={handleClose} style={{ flex: 1 }} />
            )}
            <Button
              label={isLast ? "Let's Play" : "Next"}
              icon={isLast ? "check-bold" : "arrow-right"}
              variant={slide.tone === "league" ? "league" : "primary"}
              onPress={handleNext}
              style={{ flex: 1.5 }}
            />
          </View>
        </GlassModalSurface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", padding: 18 },
  card: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "88%",
    padding: 20,
    gap: 14,
  },
  topRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepCounter: { marginLeft: "auto", fontSize: 13, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  scrollBody: { gap: 12, paddingVertical: 4 },
  heroIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
  },
  title: { fontSize: 22, lineHeight: 27, fontFamily: "Inter_900Black", textAlign: "center", letterSpacing: -0.6 },
  subtitle: { fontSize: 13, lineHeight: 19, fontFamily: "Inter_500Medium", textAlign: "center" },
  bullets: { gap: 10, marginTop: 4 },
  bulletCard: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1 },
  bulletIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", marginTop: 1 },
  bulletTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  bulletDesc: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6, paddingVertical: 2 },
  dot: { height: 7, borderRadius: 4 },
  footer: { flexDirection: "row", gap: 10 },
});
