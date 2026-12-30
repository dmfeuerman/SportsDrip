import { MaterialCommunityIcons } from "@expo/vector-icons";
import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { Pressable } from "@/components/fx/Tap";
import type { IconName } from "@/components/ui";
import { BORDERS, LAND, US_STATES } from "@/constants/worldMap";
import { useBreathe } from "@/hooks/useMotion";
import { haptic } from "@/lib/motion";
import { project, type MapPin } from "@/lib/stadiums";

/** `w`: map units (of 1000 round the world) across the width of the view. */
interface Cam {
  cx: number;
  cy: number;
  w: number;
}
const at = (lat: number, lng: number, w: number): Cam => {
  const p = project(lat, lng);
  return { cx: p.x, cy: p.y, w };
};
const VIEWS = [
  { id: "us", label: "US", cam: at(41, -96, 172) },
  { id: "eu", label: "Europe", cam: at(47.5, 4, 88) },
  { id: "world", label: "World", cam: at(38, -40, 480) },
] as const;
const MIN_W = 0.8;
const MAX_W = 700;
const clampCam = (c: Cam): Cam => ({ w: Math.max(MIN_W, Math.min(MAX_W, c.w)), cx: Math.max(0, Math.min(1000, c.cx)), cy: Math.max(150, Math.min(720, c.cy)) });
type Touch = Readonly<{ pageX: number; pageY: number }>;
/** Drawn past each edge, so a drag doesn't show blank map before it's let go. */
const OVER = 0.5;

/** What gets a full pin when there isn't room for all of them. */
const rank = (p: MapPin, clanId: string | null, selected: string | null) =>
  (p.key === selected ? 1000 : 0) + (p.holder ? (p.holder.clanId === clanId ? 100 : 50) + Math.min(20, p.holder.wins) : 0) + (p.live ? 12 : 0) + (p.games.length ? 10 : 0);

/**
 * The clan map. Outlines are drawn once per camera position; while a finger is down the whole
 * picture moves as one layer, then redraws sharp where it was let go.
 */
export default function StadiumMap({ pins, clanId, selected, onSelect, height = 340 }: { pins: MapPin[]; clanId: string | null; selected: string | null; onSelect: (p: MapPin) => void; height?: number }) {
  const [width, setWidth] = useState(0);
  const [cam, setCam] = useState<Cam>(VIEWS[0].cam);
  const [view, setView] = useState<string | null>("us");
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const sc = useSharedValue(1);
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: sc.value }] }));

  const unit = width ? cam.w / width : 1; // map units per point
  const latest = useRef({ cam, unit, width, height, pins });
  latest.current = { cam, unit, width, height, pins };
  const select = useRef(onSelect);
  select.current = onSelect;

  const settle = useCallback(
    (next: Cam, name: string | null) => {
      setCam(clampCam(next));
      setView(name);
      tx.value = 0;
      ty.value = 0;
      sc.value = 1;
    },
    [tx, ty, sc]
  );

  const grip = useRef<{ dist: number; scale: number; x: number; y: number; moved: boolean } | null>(null);
  const responder = useMemo(() => {
    const mid = (t: readonly Touch[]) => ({ x: (t[0]!.pageX + (t[1]?.pageX ?? t[0]!.pageX)) / 2, y: (t[0]!.pageY + (t[1]?.pageY ?? t[0]!.pageY)) / 2 });
    const spread = (t: readonly Touch[]) => (t.length > 1 ? Math.hypot(t[0]!.pageX - t[1]!.pageX, t[0]!.pageY - t[1]!.pageY) : 0);
    // Fingers added or lifted: carry on from the current picture instead of jumping.
    const regrip = (t: readonly Touch[]) => {
      const m = mid(t);
      grip.current = { dist: spread(t), scale: sc.value, x: m.x - tx.value, y: m.y - ty.value, moved: grip.current?.moved ?? false };
    };
    let fingers = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // The page behind scrolls; a drag that starts on the map belongs to the map.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        fingers = e.nativeEvent.touches.length;
        grip.current = null;
        regrip(e.nativeEvent.touches);
      },
      onPanResponderMove: (e, g) => {
        const t = e.nativeEvent.touches;
        if (!t.length) return;
        if (t.length !== fingers || !grip.current) {
          fingers = t.length;
          regrip(t);
        }
        const k = grip.current!;
        if (Math.abs(g.dx) + Math.abs(g.dy) > 6 || t.length > 1) k.moved = true;
        if (!k.moved) return;
        const m = mid(t);
        tx.value = m.x - k.x;
        ty.value = m.y - k.y;
        if (t.length > 1 && k.dist > 0) sc.value = Math.max(0.25, Math.min(6, (k.scale * spread(t)) / k.dist));
      },
      onPanResponderRelease: (e) => {
        const { cam: c, unit: u, width: w, height: h, pins: all } = latest.current;
        if (grip.current?.moved) {
          const s = sc.value;
          settle({ cx: c.cx - (tx.value / s) * u, cy: c.cy - (ty.value / s) * u, w: c.w / s }, null);
          return;
        }
        // A tap: the nearest stadium within reach of a fingertip. Badges sit above their spot.
        const x = c.cx + (e.nativeEvent.locationX - w / 2) * u;
        const y = c.cy + (e.nativeEvent.locationY - h / 2) * u;
        let hit: MapPin | null = null;
        let best = 26 * u;
        for (const p of all) {
          const lift = p.holder ? 24 * u : p.games.length ? 6 * u : 0;
          const d = Math.hypot(p.x - x, p.y - lift - y) - (p.holder || p.games.length ? 6 * u : 0);
          if (d < best) {
            best = d;
            hit = p;
          }
        }
        if (!hit) return;
        haptic.tick();
        select.current(hit);
      },
    });
  }, [settle, sc, tx, ty]);

  const W = width * (1 + OVER * 2);
  const H = height * (1 + OVER * 2);
  const left = cam.cx - (W / 2) * unit;
  const top = cam.cy - (H / 2) * unit;

  const { badges, dots } = useMemo(() => {
    const seen = pins.filter((p) => p.x > left && p.x < left + W * unit && p.y > top && p.y < top + H * unit);
    const order = [...seen].sort((a, b) => rank(b, clanId, selected) - rank(a, clanId, selected));
    const shown: Array<{ p: MapPin; x: number; y: number; more: number }> = [];
    const plain: MapPin[] = [];
    for (const p of order) {
      if (!p.holder && !p.games.length && !p.live && p.key !== selected) {
        plain.push(p);
        continue;
      }
      const x = (p.x - left) / unit;
      const y = (p.y - top) / unit;
      const near = shown.find((s) => Math.abs(s.x - x) < 32 && Math.abs(s.y - y) < 34);
      if (near) near.more++;
      else if (shown.length < 70) shown.push({ p, x, y, more: 0 });
    }
    return { badges: shown.sort((a, b) => a.y - b.y), dots: plain };
  }, [pins, left, top, unit, W, H, clanId, selected]);

  return (
    <View style={[styles.box, { height }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width ? (
        <Animated.View style={[{ position: "absolute", left: -width * OVER, top: -height * OVER, width: W, height: H }, moving]}>
          <Outline box={`${left} ${top} ${W * unit} ${H * unit}`} w={W} h={H} unit={unit} dots={dots} />
          {badges.map((b) => (
            <Pin key={b.p.key} pin={b.p} x={b.x} y={b.y} more={b.more} mine={!!clanId && b.p.holder?.clanId === clanId} selected={b.p.key === selected} />
          ))}
        </Animated.View>
      ) : null}
      <View
        style={StyleSheet.absoluteFill}
        accessible
        accessibilityLabel={`Stadium map. ${pins.filter((p) => p.holder).length} stadiums held, ${pins.filter((p) => p.games.length).length} with games to come. The list below has the same stadiums.`}
        {...responder.panHandlers}
      />
      <View style={styles.views} pointerEvents="box-none">
        {VIEWS.map((v) => (
          <Pressable key={v.id} accessibilityRole="button" accessibilityLabel={`Show ${v.label}`} accessibilityState={{ selected: view === v.id }} hitSlop={6} onPress={() => settle(v.cam, v.id)} style={[styles.chip, view === v.id ? styles.chipOn : null]}>
            <Text style={styles.chipText}>{v.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.zoom} pointerEvents="box-none">
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={() => settle({ ...cam, w: cam.w / 2 }, null)} style={styles.zoomBtn}>
          <MaterialCommunityIcons name="plus" size={20} color="#EAF2FF" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={() => settle({ ...cam, w: cam.w * 2 }, null)} style={styles.zoomBtn}>
          <MaterialCommunityIcons name="minus" size={20} color="#EAF2FF" />
        </Pressable>
      </View>
    </View>
  );
}

const Outline = memo(function Outline({ box, w, h, unit, dots }: { box: string; w: number; h: number; unit: number; dots: MapPin[] }) {
  return (
    <Svg width={w} height={h} viewBox={box} preserveAspectRatio="none">
      <Path d={LAND} fill="#1D3B53" stroke="#4E7C9E" strokeWidth={unit * 0.8} />
      <Path d={BORDERS} fill="none" stroke="#345A76" strokeWidth={unit * 0.6} />
      <Path d={US_STATES} fill="none" stroke="#345A76" strokeWidth={unit * 0.6} />
      {dots.map((d) => (
        <Circle key={d.key} cx={d.x} cy={d.y} r={unit * 2.6} fill="#8FB3CC" opacity={0.75} />
      ))}
    </Svg>
  );
});

/** The emblem of whoever holds it, on a post over the stadium. Unheld with a game to come: an open flag. */
const Pin = memo(function Pin({ pin, x, y, more, mine, selected }: { pin: MapPin; x: number; y: number; more: number; mine: boolean; selected: boolean }) {
  const h = pin.holder;
  const color = h?.color ?? "#EAF2FF";
  const size = selected ? 40 : h ? 32 : 24;
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: x - 26, top: y - size - 14, width: 52, alignItems: "center" }}>
      <View style={[styles.emblem, { width: size, height: size, borderRadius: size * 0.32, backgroundColor: h ? color : "#24465F", borderColor: selected ? "#FFFFFF" : mine ? "#FFD54A" : "rgba(255,255,255,0.75)", borderWidth: selected || mine ? 2.5 : 1.5 }]}>
        <MaterialCommunityIcons name={(h?.icon ?? "flag-variant") as IconName} size={size * 0.6} color="#FFFFFF" />
      </View>
      <View style={[styles.post, { backgroundColor: color }]} />
      <View style={[styles.base, { borderColor: color }]} />
      {pin.live || pin.games.length ? <Beacon live={pin.live} /> : null}
      {more ? (
        <View style={styles.more}>
          <Text style={styles.moreText}>+{more}</Text>
        </View>
      ) : null}
    </View>
  );
});

function Beacon({ live }: { live: boolean }) {
  const t = useBreathe(live, 1600);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: 1 + t.value * 0.35 }] }));
  return <Animated.View style={[styles.beacon, { backgroundColor: live ? "#FF4D63" : "#F5B82E" }, a]} />;
}

const styles = StyleSheet.create({
  box: { borderRadius: 22, overflow: "hidden", backgroundColor: "#0B1B2A" },
  views: { position: "absolute", left: 10, top: 10, flexDirection: "row", gap: 6 },
  chip: { minHeight: 34, justifyContent: "center", paddingHorizontal: 12, borderRadius: 999, backgroundColor: "rgba(8,20,32,0.82)", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" },
  chipOn: { borderColor: "#FFD54A" },
  chipText: { color: "#EAF2FF", fontSize: 13, fontFamily: "Inter_700Bold" },
  zoom: { position: "absolute", right: 10, bottom: 10, gap: 6 },
  zoomBtn: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(8,20,32,0.82)", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" },
  emblem: { alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.5, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
  post: { width: 3, height: 10 },
  base: { width: 16, height: 6, borderRadius: 8, borderWidth: 1.5, marginTop: -2 },
  beacon: { position: "absolute", right: 5, top: -3, width: 11, height: 11, borderRadius: 6, borderWidth: 1.5, borderColor: "#0B1B2A" },
  more: { position: "absolute", left: 0, top: -4, paddingHorizontal: 4, borderRadius: 7, backgroundColor: "#0B1B2A" },
  moreText: { color: "#EAF2FF", fontSize: 11, fontFamily: "Inter_700Bold" },
});
