import React, { useEffect, useState, useSyncExternalStore } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import AvatarDisplay from "@/components/AvatarDisplay";
import { Pressable } from "@/components/fx/Tap";
import { Button } from "@/components/ui";
import theme from "@/constants/theme";
import { useCatalog } from "@/hooks/useCatalog";
import { useColors } from "@/hooks/useColors";
import type { AvatarConfig, Equipped } from "@/types/avatar";

export interface DanceMovePayload {
  id?: string;
  at?: number;
  moveId?: string;
  text: string;
  avatar?: Partial<AvatarConfig> | null;
  equipped?: Equipped | null;
}

/**
 * Only the newest dance moves on screen get a live 3D character (each one is a
 * GL context); older ones show a still that plays on tap.
 */
const LIVE_MAX = 2;
/** The dance replays this often in chat. */
const REPLAY_MS = 5000;

/** Counter that ticks every REPLAY_MS while `on`; a new value replays the move. */
function useReplay(on: boolean) {
  const [n, setN] = useState(1);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setN((x) => x + 1), REPLAY_MS);
    return () => clearInterval(t);
  }, [on]);
  return n;
}
const mounted = new Map<string, number>();
const listeners = new Set<() => void>();
let liveIds = "";
function recompute() {
  const next = [...mounted.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, LIVE_MAX)
    .map(([id]) => id)
    .join(",");
  if (next !== liveIds) {
    liveIds = next;
    listeners.forEach((l) => l());
  }
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/**
 * A dance move in chat: the sender's character stands in the conversation
 * dancing, replayed every 5 seconds, no tap needed.
 */
export default function DanceMoveCard({ move }: { move: DanceMovePayload }) {
  const c = useColors();
  const { byId } = useCatalog();
  const [open, setOpen] = useState(false);
  const key = move.id ?? `${move.moveId}_${move.at ?? 0}`;

  useEffect(() => {
    mounted.set(key, move.at ?? 0);
    recompute();
    return () => {
      mounted.delete(key);
      recompute();
    };
  }, [key, move.at]);
  const live = useSyncExternalStore(subscribe, () => liveIds.split(",").includes(key));
  const liveN = useReplay(live);
  const openN = useReplay(open);

  return (
    <>
      <View style={styles.stand}>
        {live && move.moveId ? (
          <AvatarDisplay
            avatar={move.avatar}
            equipped={move.equipped}
            catalog={byId}
            size="lg"
            interactive={false}
            controls={false}
            focus="dance"
            move={{ id: move.moveId, n: liveN }}
          />
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={`${move.text}. Play the dance`} onPress={() => setOpen(true)} style={StyleSheet.absoluteFill}>
            <AvatarDisplay avatar={move.avatar} equipped={move.equipped} catalog={byId} size="sm" interactive={false} />
            <Text style={[styles.play, { color: c.primary }]}>▶︎</Text>
          </Pressable>
        )}
      </View>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <View style={[styles.scrim, { backgroundColor: c.overlay }]}>
          <View accessibilityViewIsModal style={[styles.stage, { backgroundColor: c.elevated, borderColor: c.border }]}>
            <View style={[styles.dance, { backgroundColor: c.secondary }]}>
              {open && move.moveId ? (
                <AvatarDisplay
                  avatar={move.avatar}
                  equipped={move.equipped}
                  catalog={byId}
                  size="lg"
                  interactive={false}
                  focus="dance"
                  move={{ id: move.moveId, n: openN }}
                />
              ) : null}
            </View>
            <Text style={[styles.text, { color: c.foreground, textAlign: "center" }]}>{move.text}</Text>
            <Button label="Close" variant="ghost" onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  stand: { width: 150, height: 210, overflow: "hidden" },
  play: { ...theme.type.heading, position: "absolute", right: 6, bottom: 6 },
  dance: { height: 340, borderRadius: 16, overflow: "hidden" },
  text: { ...theme.type.bodyStrong },
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  stage: { width: "100%", maxWidth: 360, borderWidth: 1, borderRadius: 24, padding: 16, gap: 10, alignItems: "stretch" },
});
