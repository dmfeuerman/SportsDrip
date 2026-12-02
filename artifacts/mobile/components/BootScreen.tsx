import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BOOT_WINDOW } from "@/constants/ads";
import { bootElapsed, evaluateBoot, isBootReady, useBootDone } from "@/lib/bootGate";

const SPLASH_IMAGE = require("@/assets/images/splash.png");

/**
 * Launch loading screen, drawn over the whole app on a cold start. Uses the exact
 * same static splash image that iOS opens to, with only the progress bar animating
 * at the bottom. Holds for at least 10s and at most 30s (lib/bootGate) while the
 * app loads beneath it; the launch app-open ad (AdsContext) is shown on top of it.
 */
export default function BootScreen() {
  const done = useBootDone();
  const insets = useSafeAreaInsets();
  const [gone, setGone] = useState(false);

  const fade = useRef(new Animated.Value(1)).current;
  const bar = useRef(new Animated.Value(0)).current;

  // Ticker: decides when the window closes and walks the bar toward 95%.
  useEffect(() => {
    const id = setInterval(() => {
      if (evaluateBoot()) return clearInterval(id);
      const t = bootElapsed();
      const target = isBootReady()
        ? Math.min(0.95, t / BOOT_WINDOW.minMs)
        : Math.min(0.9, (t / BOOT_WINDOW.maxMs) * 1.6);
      Animated.timing(bar, { toValue: target, duration: 240, easing: Easing.linear, useNativeDriver: false }).start();
    }, 250);
    return () => clearInterval(id);
  }, [bar]);

  useEffect(() => {
    if (!done) return;
    Animated.sequence([
      Animated.timing(bar, { toValue: 1, duration: 200, useNativeDriver: false }),
      Animated.timing(fade, { toValue: 0, duration: 320, useNativeDriver: true }),
    ]).start(() => setGone(true));
  }, [done, bar, fade]);

  if (gone) return null;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity: fade }]} pointerEvents={done ? "none" : "auto"}>
      <Image
        source={SPLASH_IMAGE}
        style={styles.bgImage}
        resizeMode="cover"
        fadeDuration={0}
        onLoad={() => {
          void SplashScreen.hideAsync().catch(() => {});
        }}
      />
      <View style={[styles.bottom, { bottom: Math.max(44, insets.bottom + 30) }]}>
        <Text style={styles.status}>Loading tonight&apos;s board…</Text>
        <View style={styles.track}>
          <Animated.View
            style={[
              styles.fill,
              { width: bar.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) },
            ]}
          />
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: "#041610",
    zIndex: 1000,
    elevation: 1000,
    overflow: "hidden",
  },
  bgImage: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  bottom: {
    position: "absolute",
    left: 34,
    right: 34,
    alignItems: "center",
    gap: 12,
  },
  status: {
    color: "rgba(235, 245, 240, 0.85)",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    letterSpacing: 0.2,
  },
  track: {
    width: "100%",
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(245, 197, 66, 0.58)",
    backgroundColor: "rgba(245, 197, 66, 0.08)",
    overflow: "hidden",
    padding: 1,
  },
  fill: {
    height: "100%",
    borderRadius: 3,
    backgroundColor: "#F9D66B",
    shadowColor: "#F5C542",
    shadowOpacity: 0.85,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
});
