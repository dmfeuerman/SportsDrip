import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import { router, usePathname } from "expo-router";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/fx/Tap";
import { CloseButton } from "@/components/ui";
import { useColors } from "@/hooks/useColors";
import { openWalkthrough } from "@/lib/settings";
import { closeTourMenu, startTour } from "@/lib/tour/store";
import { TourModalLayer } from "@/components/tour/TourHost";
import { TourTarget } from "@/components/tour/TourTarget";

const TAB_PATHS = ["/", "/games", "/leagues", "/avatar"];
import { TOURS } from "@/lib/tour/tours";

/**
 * The "?" button: pick an interactive tutorial to (re)play.
 * `inTour`: shown by the first-bet tutorial to explain it. Nothing closes or
 * starts from here; the spotlight (drawn over the modal) says what to press,
 * and the "Your first bet" row continues that tutorial.
 */
export default function TourMenu({ inTour = false }: { inTour?: boolean } = {}) {
  const c = useColors();
  const path = usePathname();
  const close = inTour ? () => {} : closeTourMenu;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={[styles.scrim, { backgroundColor: c.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} haptic={false} />
        <View style={[styles.sheet, { backgroundColor: c.elevated, borderColor: c.border }]}>
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: c.foreground }]}>Tutorials</Text>
              <Text style={[styles.sub, { color: c.mutedForeground }]}>Hands-on walkthroughs. End one anytime.</Text>
            </View>
            {inTour ? null : <CloseButton onPress={closeTourMenu} />}
          </View>
          <TourTarget id="menu.list" style={{ flexShrink: 1 }}>
          <ScrollView contentContainerStyle={{ gap: 8 }} showsVerticalScrollIndicator={false}>
            {inTour ? (
              <TourTarget id="menu.firstBet">
                <View style={[styles.row, { backgroundColor: c.alpha(c.primary, 0.12), borderColor: c.primary }]}>
                  <View style={[styles.icon, { backgroundColor: c.alpha(c.primary, 0.2) }]}>
                    <MaterialCommunityIcons name="ticket-confirmation-outline" size={20} color={c.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: c.foreground }]}>Your first bet</Text>
                    <Text style={[styles.rowSub, { color: c.mutedForeground }]} numberOfLines={2}>
                      Pick a side, choose an amount and place it.
                    </Text>
                  </View>
                  <MaterialCommunityIcons name="play-circle-outline" size={22} color={c.primary} />
                </View>
              </TourTarget>
            ) : null}
            {TOURS.map((t) => (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                accessibilityLabel={`Start the ${t.title} tutorial`}
                disabled={inTour}
                onPress={() => {
                  closeTourMenu();
                  // Started off the tabs (Settings, a pushed screen): the tab bar isn't on screen, so
                  // go back to the tabs first and return there when it ends.
                  const onTabs = TAB_PATHS.includes(path);
                  if (!onTabs) {
                    if (router.canDismiss()) router.dismissAll();
                    router.navigate("/(tabs)" as never);
                  }
                  // Let the menu close (and the tabs come back) before the spotlight goes up.
                  setTimeout(() => startTour(t, onTabs ? path : "/"), onTabs ? 300 : 700);
                }}
                style={({ pressed }) => [styles.row, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.85 : 1 }]}
              >
                <View style={[styles.icon, { backgroundColor: c.alpha(c.primary, 0.15) }]}>
                  <MaterialCommunityIcons name={t.icon as never} size={20} color={c.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: c.foreground }]}>{t.title}</Text>
                  <Text style={[styles.rowSub, { color: c.mutedForeground }]} numberOfLines={2}>
                    {t.description}
                  </Text>
                </View>
                <MaterialCommunityIcons name="play-circle-outline" size={22} color={c.primary} />
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              disabled={inTour}
              onPress={() => {
                closeTourMenu();
                setTimeout(openWalkthrough, 300);
              }}
              style={({ pressed }) => [styles.row, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.85 : 1 }]}
            >
              <View style={[styles.icon, { backgroundColor: c.secondary }]}>
                <MaterialCommunityIcons name="book-open-variant" size={20} color={c.foreground} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: c.foreground }]}>How it all works</Text>
                <Text style={[styles.rowSub, { color: c.mutedForeground }]}>Credits, streaks, levels and leagues at a glance.</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={22} color={c.mutedForeground} />
            </Pressable>
          </ScrollView>
          </TourTarget>
        </View>
      </View>
      {inTour ? <TourModalLayer /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: "center", padding: 16 },
  sheet: { borderRadius: 22, borderWidth: 1, padding: 18, gap: 14, maxHeight: "85%", width: "100%", maxWidth: 520, alignSelf: "center" },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { fontSize: 22, fontFamily: "Inter_900Black" },
  sub: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  rowSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
});
