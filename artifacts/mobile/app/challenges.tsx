import { haptic as buzz } from "@/lib/motion";
import { useUnseenCount } from "@/lib/settings";
import { router, useLocalSearchParams } from "expo-router";
import React, { useDeferredValue, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import ChallengeCard from "@/components/ChallengeCard";
import GameQuickView from "@/components/GameQuickView";
import { Amount, ConfirmDialog, EmptyState, ErrorBanner, IconButton, LoadingState, ScreenHeader, StatTile, TabStrip, useBottomPad } from "@/components/ui";
import { ObsidianBackdrop } from "@/components/ui/LiquidGlass";
import { useApp } from "@/context/AppContext";
import { useChallenges, viewOf, type ChallengeView } from "@/context/ChallengeContext";
import { useToast } from "@/context/ToastContext";
import { useColors } from "@/hooks/useColors";
import { useDeferredMount } from "@/hooks/useDeferredMount";
import { useGames } from "@/hooks/useGames";

type Tab = "inbox" | "live" | "history";

/**
 * Every head-to-head with a friend: offers waiting on you (and on them),
 * accepted pots riding on a game, and what's been settled.
 */
export default function ChallengesScreen() {
  const c = useColors();
  const bottom = useBottomPad(false);
  const now = useNow(30_000);
  const mounted = useDeferredMount();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { balance } = useApp();
  const { uid, loaded, incoming, outgoing, live, history, escrowed, respond, cancel } = useChallenges();
  const { show } = useToast();
  const { games } = useGames();
  const gameById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);

  const [tab, setTab] = useState<Tab>(params.tab === "live" || params.tab === "history" ? params.tab : incoming.length || outgoing.length || !live.length ? "inbox" : "live");
  const deferredTab = useDeferredValue(tab);
  const [busy, setBusy] = useState<{ id: string; action: "accept" | "decline" | "cancel" } | null>(null);
  const [confirm, setConfirm] = useState<ChallengeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quickGame, setQuickGame] = useState<string | null>(null);

  const views = (list: typeof incoming) => (uid ? list.map((ch) => viewOf(ch, uid)) : []);
  const inV = views(incoming);
  const outV = views(outgoing);
  const liveV = views(live);
  const histV = views(history);
  const inboxNew = useUnseenCount("challenges.inbox", inV.map((v) => v.ch.id), tab === "inbox");
  const liveNew = useUnseenCount("challenges.live", liveV.map((v) => v.ch.id), tab === "live");

  const record = useMemo(() => {
    const r = { won: 0, lost: 0, net: 0 };
    for (const v of histV) {
      if (v.result === "won") {
        r.won++;
        r.net += v.theirStake;
      } else if (v.result === "lost") {
        r.lost++;
        r.net -= v.myStake;
      }
    }
    return r;
  }, [histV]);

  async function accept(v: ChallengeView) {
    // Instant: confirmed and on the Live tab now; the server answers behind it and a
    // refusal (or a game that already started) comes back as a message.
    setError(null);
    setConfirm(null);
    buzz.success();
    show({
      id: `chacc_${v.ch.id}`,
      kind: "social",
      icon: "sword-cross",
      color: v.myTeam.color,
      title: `You're on with ${v.friendName}`,
      body: `${v.ch.pot.toLocaleString()} locked in the pot. ${v.myTeam.abbreviation} wins it for you.`,
    });
    setTab("live");
    const res = await respond(v.ch.id, true);
    if (res.error) {
      buzz.error();
      setError(res.error);
      return;
    }
    if (res.status === "expired") {
      show({ kind: "warning", icon: "timer-sand", title: "Too Late", body: "That game has started, so the challenge expired. Nothing was taken." });
    }
  }

  async function decline(v: ChallengeView) {
    // Instant: it leaves the inbox now (the context puts it back if the server refuses).
    setError(null);
    buzz.tick();
    const res = await respond(v.ch.id, false);
    if (res.error) setError(res.error);
  }

  async function withdraw(v: ChallengeView) {
    setBusy({ id: v.ch.id, action: "cancel" });
    setError(null);
    const err = await cancel(v.ch.id);
    setBusy(null);
    if (err) setError(err);
  }

  const card = (v: ChallengeView) => (
    <ChallengeCard
      key={v.ch.id}
      view={v}
      game={gameById.get(v.ch.gameId) ?? null}
      now={now}
      busy={busy?.id === v.ch.id ? busy.action : null}
      onOpen={() => setQuickGame(v.ch.gameId)}
      onAccept={() => setConfirm(v)}
      onDecline={() => void decline(v)}
      onCancel={() => void withdraw(v)}
    />
  );

  const findFriends = () => router.navigate({ pathname: "/(tabs)/leagues", params: { seg: "friends" } });
  const browse = () => router.navigate("/(tabs)/games");

  return (
    <View style={[styles.container, { backgroundColor: c.background }]}>
      <ObsidianBackdrop />
      <ScreenHeader
        back
        title="Challenges"
        subtitle={`${record.won}W · ${record.lost}L against friends`}
        right={<IconButton icon="account-multiple-plus-outline" label="Challenge a Friend" onPress={findFriends} />}
      >
        <View style={styles.stats}>
          <StatTile label="Credits" hint="free to use">
            <Amount value={balance} size="sm" />
          </StatTile>
          <StatTile label="In Pots" hint={`${outV.length + liveV.length} open`}>
            <Amount value={escrowed} size="sm" tone="neutral" />
          </StatTile>
          <StatTile label="Net vs Friends" hint="settled">
            <Amount value={record.net} size="sm" signed tone={record.net > 0 ? "positive" : record.net < 0 ? "negative" : "neutral"} />
          </StatTile>
        </View>
        <TabStrip
          value={tab}
          onChange={setTab}
          options={[
            { value: "inbox", label: "Inbox", badge: inboxNew || undefined },
            { value: "live", label: "Locked in", badge: liveNew || undefined },
            { value: "history", label: "History" },
          ]}
        />
      </ScreenHeader>

      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: bottom }]} showsVerticalScrollIndicator={false}>
        <ErrorBanner message={error} onDismiss={() => setError(null)} />

        {!mounted || (!loaded && inV.length + outV.length + liveV.length + histV.length === 0) ? (
          <LoadingState label="Loading challenges…" />
        ) : deferredTab === "inbox" ? (
          inV.length + outV.length === 0 ? (
            <EmptyState
              icon="sword-cross"
              title="No Challenges Waiting"
              body="Pick a game, tap a team, and switch the slip to “Challenge a friend”. Pot or your own odds — both stakes are locked in before kickoff."
              action="Browse Games"
              onAction={browse}
              secondary="Pick a Friend"
              onSecondary={findFriends}
            />
          ) : (
            <>
              {inV.length > 0 && <Text style={[styles.section, { color: c.subtleForeground }]}>WAITING ON YOU</Text>}
              {inV.map(card)}
              {outV.length > 0 && <Text style={[styles.section, { color: c.subtleForeground }]}>WAITING ON THEM</Text>}
              {outV.map(card)}
            </>
          )
        ) : deferredTab === "live" ? (
          liveV.length === 0 ? (
            <EmptyState icon="lock-outline" title="Nothing Locked in" body="Accepted challenges sit here until the final whistle. The pot pays out on its own." action="Browse Games" onAction={browse} />
          ) : (
            liveV.map(card)
          )
        ) : histV.length === 0 ? (
          <EmptyState icon="history" title="No History Yet" body="Settled challenges, and any that were declined or expired, land here." />
        ) : (
          histV.map(card)
        )}
      </ScrollView>

      <ConfirmDialog
        visible={!!confirm}
        title={confirm ? `Accept ${confirm.friendName}'s challenge?` : ""}
        body={
          confirm
            ? `You put ${confirm.myStake.toLocaleString()} credits on ${confirm.myTeam.name} (${confirm.myOdds.toFixed(2)}x). ${confirm.friendName} already has ${confirm.theirStake.toLocaleString()} on ${confirm.theirTeam.abbreviation}. Once you accept, the ${confirm.ch.pot.toLocaleString()} pot is locked — neither of you can back out — and the winner is paid when the game is final.`
            : ""
        }
        confirmLabel={confirm ? `Lock in ${confirm.myStake.toLocaleString()}` : "Accept"}
        busy={busy?.action === "accept"}
        error={confirm && confirm.myStake > balance ? `You have ${balance.toLocaleString()} credits — not enough to cover this.` : null}
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && void accept(confirm)}
      />

      <GameQuickView gameId={quickGame} onClose={() => setQuickGame(null)} />
    </View>
  );
}

import { useNow } from "@/hooks/useNow";

const styles = StyleSheet.create({
  container: { flex: 1 },
  stats: { flexDirection: "row", gap: 8 },
  list: { padding: 16 },
  section: { fontSize: 13, fontFamily: "Inter_700Bold", letterSpacing: 1.0, marginBottom: 10, marginTop: 6 },
});
