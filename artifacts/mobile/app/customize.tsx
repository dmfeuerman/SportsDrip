import { MaterialCommunityIcons } from "@expo/vector-icons";
import { haptic as buzz } from "@/lib/motion";
import { router, useIsFocused, useLocalSearchParams, useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Pressable } from "@/components/fx/Tap";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AvatarDisplay from "@/components/AvatarDisplay";
import type { StageInsets } from "@/components/avatar/AvatarStage";
import AvatarBackdrop, { backdropAlignForFeet } from "@/components/avatar/AvatarBackdrop";
import MoveCard from "@/components/MoveCard";
import BackgroundCard from "@/components/BackgroundCard";
import StarterKitCard from "@/components/StarterKitCard";
import { TourTarget, useTourScroll } from "@/components/tour/TourTarget";
import { tourEvent, useTourState } from "@/lib/tour/store";
import { MAX_LOADOUT } from "@/constants/moves";
import { useMoves, type StoreMove } from "@/hooks/useMoves";
import { useBackgrounds, type StoreBackground } from "@/hooks/useBackgrounds";
import { STARTER_ITEMS } from "@/lib/tour/tours";
import { Chips, Field, Stops, Swatches } from "@/components/avatar/EditorControls";
import ItemIcon from "@/components/avatar/ItemIcon";
import { JacketIcon } from "@/components/icons/SlotGlyph";
import CartButton from "@/components/CartButton";
import CartExitDialog from "@/components/CartExitDialog";
import ThemePicker from "@/components/ThemePicker";
import { Button, ChoiceDialog, ErrorBanner } from "@/components/ui";
import { LiquidGlass, ObsidianBackdrop } from "@/components/ui/LiquidGlass";
import {
  EYE_COLORS,
  EYE_SHAPES,
  EYEBROWS,
  BODY_FRAMES,
  FACE_SHAPES,
  FACIAL_HAIR,
  HAIR_COLORS,
  HAIR_STYLES,
  normalizeAvatar,
  NOSE_SHAPES,
  SKIN_TONES,
} from "@/constants/avatarOptions";
import { useApp } from "@/context/AppContext";
import * as api from "@/lib/api";
import { useCart } from "@/context/CartContext";
import { backgroundCartId, moveCartId, tattooCartId, useCartItems } from "@/hooks/useCartItems";
import { storeOrder, useCatalog } from "@/hooks/useCatalog";
import { useColors } from "@/hooks/useColors";
import { applyEquip, cleanTattoos, TATTOO_INKS, TATTOO_LIMB_SPOTS, TATTOO_PRICES, TATTOO_WRAP_DESIGNS, tattooDesignsOf, type Tattoo, type Tattoos } from "@/lib/avatar3d/avatarRules";
import { TATTOO_DESIGNS, TATTOO_SPOTS } from "@/lib/avatar3d/tattoos";
import { prefetchItems } from "@/lib/avatar3d/prewarm";
import { avatarFeetY, type Focus } from "@/lib/avatar3d/spec";
import type { AvatarConfig, Equipped, Slot } from "@/types/avatar";
import { RARITY_COLORS, SLOT_LABELS, type CatalogItem } from "@/types/catalog";

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>["name"];
type CatId = "body" | "face" | "hair" | "tattoos" | Slot | "moves" | "scenes" | "theme";

const CATS: Array<{ id: CatId; label: string; icon: IconName; focus: Focus }> = [
  { id: "body", label: "Body", icon: "human", focus: "full" },
  { id: "face", label: "Face", icon: "emoticon-outline", focus: "head" },
  { id: "hair", label: "Hair", icon: "content-cut", focus: "head" },
  { id: "tattoos", label: "Tattoos", icon: "needle", focus: "torso" },
  { id: "hat", label: "Hats", icon: "hat-fedora", focus: "head" },
  { id: "eyewear", label: "Glasses", icon: "sunglasses", focus: "head" },
  { id: "top", label: "Tops", icon: "tshirt-crew", focus: "torso" },
  { id: "outerwear", label: "Jackets", icon: "coat-rack", focus: "torso" },
  { id: "bottom", label: "Bottoms", icon: "human-male", focus: "legs" },
  { id: "shoes", label: "Shoes", icon: "shoe-sneaker", focus: "feet" },
  { id: "accessory", label: "Extras", icon: "watch-variant", focus: "torso" },
  { id: "moves", label: "Moves", icon: "human-handsup", focus: "full" },
  { id: "scenes", label: "Scenes", icon: "image-filter-hdr", focus: "full" },
  { id: "theme", label: "Theme", icon: "palette-outline", focus: "full" },
];
const isSlot = (c: CatId): c is Slot => !["body", "face", "hair", "tattoos", "moves", "scenes", "theme"].includes(c);
/** Where the camera looks while placing a tattoo. */
const TATTOO_FOCUS: Record<string, Focus> = { neck: "head", calfL: "legs", calfR: "legs" };
/** Old /shop?tab= values map onto these. */
const TAB_CAT: Record<string, CatId> = { moves: "moves", backgrounds: "scenes" };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const canon = (e: Equipped): Equipped => Object.fromEntries(Object.entries(e).filter(([, v]) => !!v).sort(([a], [b]) => a.localeCompare(b)));

/**
 * The character creator. A live, rotatable character on top; categories and
 * a visual item grid below. Nothing is written until Save, which commits
 * appearance and outfit together; Cancel and Reset never touch the server.
 */
export default function CustomizeScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { height: winH, width: winW } = useWindowDimensions();
  const params = useLocalSearchParams<{ category?: string; tab?: string }>();
  const navigation = useNavigation();
  // The 3D stage stops drawing while checkout (or anything else) is on top of it.
  const focused = useIsFocused();
  const {
    profile,
    inventory,
    balance,
    saveLook,
    error,
    clearError,
    ownedMoves,
    loadout,
    setLoadout,
    progress,
    ownedBackgrounds,
    background,
    setBackground,
    ownedTattoos,
  } = useApp();
  const { moves } = useMoves();
  const { backgrounds } = useBackgrounds();
  const { items, byId } = useCatalog();
  const cart = useCart();

  const saved = useMemo(
    () => ({ avatar: normalizeAvatar(profile?.avatar), equipped: canon(profile?.equipped ?? {}) }),
    [profile?.avatar, profile?.equipped]
  );
  // Back with a look still in the cart: pick up where you left off (minus anything removed at checkout since).
  const [resume] = useState(() => {
    const d = cart.draft;
    if (!d) return null;
    const own = new Set(inventory);
    const equipped = Object.fromEntries(Object.entries(d.equipped).filter(([, id]) => !!id && (own.has(id) || cart.has(id)))) as Equipped;
    const fresh = !!d.from && same(d.from, saved.avatar);
    return { avatar: fresh ? d.avatar : saved.avatar, equipped };
  });
  const [avatar, setAvatar] = useState<AvatarConfig>(resume?.avatar ?? saved.avatar);
  const [equipped, setEquipped] = useState<Equipped>(resume?.equipped ?? saved.equipped);
  const [cat, setCat] = useState<CatId>(() => {
    const want = params.category ?? (params.tab ? TAB_CAT[params.tab] : undefined);
    return CATS.some((x) => x.id === want) ? (want as CatId) : "hat";
  });
  const activeCat = useDeferredValue(cat);
  const [tatSpot, setTatSpot] = useState<string>(TATTOO_SPOTS[0]!.id);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [cheer, setCheer] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const catScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const panelScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const panelTour = useTourScroll(panelScroll);
  const pendingNav = useRef<unknown>(null);

  // Follow the server copy until the user starts editing (first load, or a
  // save from another device).
  const touched = useRef(!!resume);
  useEffect(() => {
    if (touched.current) return;
    setAvatar(saved.avatar);
    setEquipped(saved.equipped);
  }, [saved]);

  const dirty = !same(avatar, saved.avatar) || !same(canon(equipped), saved.equipped);
  const owned = useMemo(() => new Set(inventory), [inventory]);
  // Tattoo designs are bought once; ones already on the saved look (inked before they had prices) stay free.
  const tatFree = useMemo(() => new Set([...ownedTattoos, ...tattooDesignsOf(saved.avatar.tattoos)]), [ownedTattoos, saved.avatar.tattoos]);
  const tatUnowned = tattooDesignsOf(avatar.tattoos).filter((d) => !tatFree.has(d)).map(tattooCartId);
  const unowned = [...Object.values(equipped).filter((id): id is string => !!id && !owned.has(id)), ...tatUnowned];
  const unownedKey = unowned.join(",");
  const cartView = useCartItems();

  // ── cart ─────────────────────────────────────────────────────────────────
  // Trying on a store item doesn't touch the cart: the player adds it with the + button.
  const wasInCart = useRef(new Set<string>(cart.ids));
  const triedOn = useRef(new Set<string>(resume ? Object.values(resume.equipped).filter((id): id is string => !!id && !owned.has(id)) : []));
  const notInCart = unowned.filter((id) => !cart.has(id));
  const addTriedOn = () => {
    buzz.tick();
    for (const id of notInCart) cart.add(id);
  };
  // Leaving a category: anything tried on there but not added to the cart comes off
  // (back to what's saved for that slot, if owned).
  const dropUncarted = () => {
    if (!notInCart.length) return;
    const drop = new Set(notInCart);
    takeOffTattoos(drop);
    setEquipped((e) => {
      let next: Equipped = { ...e };
      for (const slot of Object.keys(next) as Slot[]) {
        if (next[slot] && drop.has(next[slot]!)) next[slot] = undefined;
      }
      // Put the saved look back in every slot that's now empty, including ones a dropped item
      // knocked off, unless it would knock off something still worn.
      for (const [slot, id] of Object.entries(saved.equipped) as [Slot, string | undefined][]) {
        if (!id || next[slot] || !owned.has(id)) continue;
        const r = applyEquip(next, slot, id, (x) => byId.get(x));
        if (!r.removed.length) next = r.equipped;
      }
      return next;
    });
  };
  /** Tattoos whose design (cart id) is in `ids` go back to what's saved on that spot. */
  function takeOffTattoos(ids: Set<string>) {
    if (![...ids].some((id) => id.startsWith("tat:"))) return;
    setAvatar((a) => ({ ...a, tattoos: revertTattoos(a.tattoos, (d) => ids.has(tattooCartId(d))) }));
  }
  function revertTattoos(t: Tattoos | undefined, gone: (design: string) => boolean): Tattoos | undefined {
    const next: Record<string, Tattoo | undefined> = { ...(t ?? {}) };
    for (const [spot, x] of Object.entries(next)) {
      if (x && gone(x.design)) next[spot] = saved.avatar.tattoos?.[spot];
    }
    return cleanTattoos(next);
  }
  // Takes the worn items out of the cart but keeps them on the character.
  const removeTriedOn = () => {
    buzz.tick();
    for (const id of unowned) {
      if (!cart.has(id)) continue;
      wasInCart.current.delete(id);
      cart.remove(id);
    }
  };
  // Checkout gets the whole draft look, to save it once everything in it is bought.
  useEffect(() => {
    if (!touched.current) return;
    cart.setDraft(unowned.length ? { avatar, equipped: canon(equipped), from: saved.avatar } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatar, equipped, unownedKey]);
  // Removed (or cleared) at checkout → take it off here too (back to what's saved for that slot, if owned).
  const cartKey = cart.ids.join(",");
  useEffect(() => {
    for (const id of cart.ids) wasInCart.current.add(id);
    const gone = unowned.filter((id) => !cart.has(id) && wasInCart.current.has(id));
    if (!gone.length) return;
    for (const id of gone) {
      wasInCart.current.delete(id);
      triedOn.current.delete(id);
    }
    takeOffTattoos(new Set(gone));
    setEquipped((e) => {
      const next = { ...e };
      for (const id of gone) {
        const slot = byId.get(id)?.slot;
        if (!slot || next[slot] !== id) continue;
        const back = saved.equipped[slot];
        next[slot] = back && owned.has(back) ? back : undefined;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey]);

  // ── edits ────────────────────────────────────────────────────────────────
  const edit = (patch: Partial<AvatarConfig>) => {
    touched.current = true;
    setAvatar((a) => ({ ...a, ...patch }));
  };

  const [toast, setToast] = useState<string | null>(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const showToast = useCallback(
    (msg: string) => {
      setToast(msg);
      toastOpacity.stopAnimation();
      Animated.sequence([
        Animated.timing(toastOpacity, { toValue: 1, duration: 160, useNativeDriver: Platform.OS !== "web" }),
        Animated.delay(2600),
        Animated.timing(toastOpacity, { toValue: 0, duration: 260, useNativeDriver: Platform.OS !== "web" }),
      ]).start();
    },
    [toastOpacity]
  );

  const wear = (slot: Slot, itemId: string | null) => {
    touched.current = true;
    buzz.tick();
    const r = applyEquip(equipped, slot, itemId, (id) => byId.get(id));
    setEquipped(r.equipped);
    if (r.removed.length && itemId) {
      const name = byId.get(itemId)?.name ?? "That";
      showToast(`Took off ${r.removed.map((s) => SLOT_LABELS[s].toLowerCase()).join(" and ")} — ${name} can't be worn with ${r.removed.length > 1 ? "them" : "it"}.`);
    }
  };

  const reset = () => {
    buzz.tick();
    setAvatar(saved.avatar);
    setEquipped(saved.equipped);
    touched.current = false;
  };

  // Save with unbought items on: ask whether to buy them (saving everything
  // after checkout) or save just the character and the owned pieces.
  const [saveAsk, setSaveAsk] = useState(false);
  const ownedOnly = (): Equipped => {
    const out: Equipped = {};
    for (const [slot, id] of Object.entries(equipped) as [keyof Equipped, string | undefined][]) {
      if (!id) continue;
      if (owned.has(id)) out[slot] = id;
      else {
        const back = saved.equipped[slot];
        if (back && owned.has(back)) out[slot] = back;
      }
    }
    return canon(out);
  };
  /** The character with any unbought tattoo back to what's saved on its spot. */
  const ownedAvatar = (): AvatarConfig => ({ ...avatar, tattoos: revertTattoos(avatar.tattoos, (d) => !tatFree.has(d)) });
  const buyAndSave = () => {
    setSaveAsk(false);
    // Checkout saves this whole look (character changes included) once the items are bought.
    for (const id of unowned) if (!cart.has(id)) cart.add(id);
    cart.setDraft({ avatar, equipped: canon(equipped), from: saved.avatar });
    checkout();
  };
  const saveCharacterOnly = () => {
    setSaveAsk(false);
    void save(ownedOnly(), ownedAvatar());
  };

  const save = async (look?: Equipped, character?: AvatarConfig) => {
    // Nothing to save: Save just closes the shop.
    if (!dirty) {
      buzz.tick();
      close();
      return;
    }
    if (!look && unowned.length) {
      buzz.tick();
      setSaveAsk(true);
      return;
    }
    setSaving(true);
    const ok = await saveLook(character ?? avatar, look ?? canon(equipped));
    setSaving(false);
    if (!ok) return;
    api.reportChallengeAction("avatarSaved");
    buzz.success();
    touched.current = false;
    setLeaving(true);
    allowLeave();
    setCheer((n) => n + 1);
    setTimeout(() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/avatar")), 700);
  };

  // ── leaving with unsaved changes ─────────────────────────────────────────
  // A tutorial ending sends the player back where they started: don't stop it with the "leave the shop?" dialog
  // (what they tried on stays in the cart).
  const touring = !!useTourState().tour;
  const allowLeave = usePreventRemove((dirty || cartView.count > 0) && !leaving && !touring, ({ data }) => {
    // Checkout just bought everything and is navigating away: don't stop it.
    if (cart.justCheckedOut()) {
      allowLeave();
      navigation.dispatch(data.action as never);
      return;
    }
    if (!dirty && !cart.peekCount()) {
      allowLeave();
      navigation.dispatch(data.action as never);
      return;
    }
    pendingNav.current = data.action;
    setConfirm(true);
  });

  const close = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/avatar"));
  const checkout = () => {
    pendingNav.current = null;
    setConfirm(false);
    router.push({ pathname: "/checkout", params: { from: "customize" } });
  };
  /** Leave with the cart (and the look it was tried on for) kept for later. */
  const leaveForNow = () => {
    setConfirm(false);
    setLeaving(true);
    allowLeave();
    if (pendingNav.current) navigation.dispatch(pendingNav.current as never);
    else close();
  };
  /**
   * Leaving with character changes: save them first (the character and the
   * pieces already owned; anything unbought stays in the cart), then leave.
   * A failed save keeps the player here with the error showing.
   */
  const saveAndLeave = async () => {
    setConfirm(false);
    setSaving(true);
    const ok = await saveLook(ownedAvatar(), ownedOnly());
    setSaving(false);
    if (!ok) {
      pendingNav.current = null;
      return;
    }
    api.reportChallengeAction("avatarSaved");
    buzz.success();
    touched.current = false;
    setLeaving(true);
    allowLeave();
    if (pendingNav.current) navigation.dispatch(pendingNav.current as never);
    else close();
  };
  const discard = () => {
    setConfirm(false);
    cart.setDraft(null);
    setLeaving(true);
    allowLeave();
    if (pendingNav.current) navigation.dispatch(pendingNav.current as never);
    else close();
  };

  // ── moves & scenes ───────────────────────────────────────────────────────
  const [busyId, setBusyId] = useState<string | null>(null);
  const [play, setPlay] = useState<{ id: string; n: number } | null>(null);
  // Try before you buy: a tapped scene shows behind the character, a tapped dance plays on it.
  const [demoBg, setDemoBg] = useState<string | null>(null);
  const [demoLabel, setDemoLabel] = useState<string | null>(null);
  const [moveNote, setMoveNote] = useState<string | null>(null);
  const moveList = useMemo(
    () => moves.filter((m) => m.forSale || ownedMoves.has(m.id)).sort((a, b) => a.price - b.price),
    [moves, ownedMoves]
  );
  const backgroundList = useMemo(
    () => backgrounds.filter((b) => b.forSale || b.levelReward || ownedBackgrounds.has(b.id)).sort((a, b) => a.price - b.price),
    [backgrounds, ownedBackgrounds]
  );
  const previewMove = (m: StoreMove) => {
    buzz.light();
    setDemoLabel(ownedMoves.has(m.id) ? m.name : `Preview · ${m.name}`);
    setPlay((p) => ({ id: m.id, n: (p?.n ?? 0) + 1 }));
  };
  const previewBackground = (b: StoreBackground) => {
    buzz.light();
    setDemoBg(b.id);
    setDemoLabel(ownedBackgrounds.has(b.id) ? (b.name ?? null) : `Preview · ${b.name ?? "Scene"}`);
  };
  // Moves and scenes go in the cart like clothing; nothing is bought until checkout.
  const buyMove = (m: StoreMove) => {
    buzz.tick();
    cart.toggle(moveCartId(m.id));
  };
  const toggleMove = async (m: StoreMove) => {
    buzz.tick();
    if (loadout.includes(m.id)) {
      if (loadout.length === 1) return setMoveNote("Keep at least one move on your dance button.");
      setMoveNote(null);
      setBusyId(m.id);
      await setLoadout(loadout.filter((x) => x !== m.id));
    } else {
      if (loadout.length >= MAX_LOADOUT) return setMoveNote(`Your dance button holds ${MAX_LOADOUT} moves — remove one first.`);
      setMoveNote(null);
      setBusyId(m.id);
      await setLoadout([...loadout, m.id]);
    }
    setBusyId(null);
  };
  const buyBackground = (b: StoreBackground) => {
    buzz.tick();
    cart.toggle(backgroundCartId(b.id));
  };
  const applyBackground = async (b: StoreBackground) => {
    buzz.light();
    setBusyId(b.id);
    await setBackground(b.id);
    setBusyId(null);
  };

  // Free starter kit: puts it on and in the cart.
  const starterMissing = useMemo(
    () => STARTER_ITEMS.filter((id) => !owned.has(id)).map((id) => byId.get(id)).filter((i): i is NonNullable<typeof i> => !!i),
    [owned, byId]
  );
  const addStarterKit = () => {
    buzz.medium();
    touched.current = true;
    setEquipped((e) => ({ ...e, ...Object.fromEntries(starterMissing.map((i) => [i.slot, i.id])) }));
    for (const i of starterMissing) if (!cart.has(i.id)) cart.add(i.id);
  };

  const focus = cat === "tattoos" ? (TATTOO_FOCUS[tatSpot] ?? "torso") : CATS.find((x) => x.id === cat)!.focus;
  // Tattoos: one per spot, free. Wrap-around bands only go on arms and calves.
  const tatNow = avatar.tattoos?.[tatSpot];
  const tatDesigns = [
    { id: "none", label: "None" },
    ...TATTOO_DESIGNS.filter((d) => TATTOO_LIMB_SPOTS.includes(tatSpot) || !TATTOO_WRAP_DESIGNS.includes(d.id)).map((d) => ({
      id: d.id,
      label: tatFree.has(d.id) ? `${d.label} ✓` : `${d.label} · ${(TATTOO_PRICES[d.id]?.price ?? 0).toLocaleString()}`,
    })),
  ];
  const setTattoo = (t: Tattoo | null) => edit({ tattoos: cleanTattoos({ ...(avatar.tattoos ?? {}), [tatSpot]: t ?? undefined }) });
  const stageH = Math.max(300, Math.min(winH * 0.5, 540));
  const cols = winW >= 700 ? 5 : winW >= 420 ? 4 : 3;
  const stageInsets = useRef<StageInsets>({ top: 0, bottom: 0 });
  if (cat === "scenes") {
    stageInsets.current.top = 10;
    stageInsets.current.bottom = 22;
  } else {
    stageInsets.current.top = 4;
    stageInsets.current.bottom = 6;
  }
  const sceneFeetY = avatarFeetY("full", stageH, { top: 10, bottom: 22 });
  const sceneAlign = backdropAlignForFeet(winW, stageH, sceneFeetY);

  if (!profile) {
    return (
      <View style={[styles.fill, styles.centre, { backgroundColor: c.background }]}>
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: c.background }]}>
      <ObsidianBackdrop />
      {/* header */}
      <LiquidGlass
        variant="bar"
        borderColor={c.isDark ? c.alpha("#FFFFFF", 0.14) : c.alpha(c.foreground, 0.1)}
        contentStyle={[styles.header, { paddingTop: (Platform.OS === "web" ? 12 : insets.top) + 6 }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          onPress={close}
          hitSlop={10}
        >
          <LiquidGlass variant="pill" interactive contentStyle={styles.round}>
            <MaterialCommunityIcons name="close" size={18} color={c.foreground} />
          </LiquidGlass>
        </Pressable>
        <Text accessibilityRole="header" style={[styles.title, { color: c.foreground }]}>
          Drip Shop
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reset unsaved changes"
          disabled={!dirty}
          onPress={reset}
          hitSlop={10}
          style={{ opacity: dirty ? 1 : 0.4 }}
        >
          <LiquidGlass variant="pill" interactive contentStyle={styles.round}>
            <MaterialCommunityIcons name="undo-variant" size={18} color={c.foreground} />
          </LiquidGlass>
        </Pressable>
        <Button
          label={saving ? "Saving" : "Save"}
          size="sm"
          onPress={() => void save()}
          loading={saving}
          disabled={saving}
          accessibilityHint={unowned.length ? "Asks whether to buy the new items or save just your character" : undefined}
        />
        <TourTarget id="shop.cart"><CartButton from="customize" /></TourTarget>
      </LiquidGlass>

      {/* stage */}
      <View style={[styles.stage, { height: stageH, backgroundColor: c.card, borderBottomColor: c.border }]}>
        {cat === "scenes" ? (
          <AvatarBackdrop
            id={demoBg ?? background}
            style={StyleSheet.absoluteFill}
            offsetY={sceneAlign.offsetY}
            baseScale={sceneAlign.baseScale}
          />
        ) : (
          <View style={[styles.floor, { backgroundColor: c.secondary }]} />
        )}
        <AvatarDisplay avatar={avatar} equipped={equipped} catalog={byId} size="lg" focus={focus} cheerSignal={cheer} move={play} active={focused} insets={stageInsets} loadingSpinner />
        {demoLabel && (cat === "scenes" || cat === "moves") ? (
          <View pointerEvents="none" style={[styles.demoPill, { backgroundColor: c.alpha(c.background, 0.85), borderColor: c.border }]}>
            <MaterialCommunityIcons name={cat === "scenes" ? "image-filter-hdr" : "music-note"} size={13} color={c.primary} />
            <Text style={[styles.demoText, { color: c.foreground }]} numberOfLines={1}>{demoLabel}</Text>
          </View>
        ) : null}
        {toast ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.toast, { opacity: toastOpacity, backgroundColor: c.elevated, borderColor: c.border }]}
          >
            <MaterialCommunityIcons name="information-outline" size={15} color={c.accent} />
            <Text style={[styles.toastText, { color: c.foreground }]}>{toast}</Text>
          </Animated.View>
        ) : null}
        <Text style={[styles.hint, { color: c.subtleForeground }]} pointerEvents="none">
          Drag to turn
        </Text>
      </View>

      {/* categories */}
      <TourTarget id="shop.filters">
      <ScrollView
        ref={catScroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.catBar, { borderBottomColor: c.border }]}
        contentContainerStyle={styles.catRow}
        accessibilityRole="tablist"
      >
        {CATS.map((x) => {
          const on = x.id === cat;
          const worn = isSlot(x.id) && !!equipped[x.id];
          return (
            <Pressable
              key={x.id}
              onLayout={(e) => {
                // Deep-linked into a category off to the right: bring it into view.
                if (x.id === cat && e.nativeEvent.layout.x > winW * 0.6) {
                  catScroll.current?.scrollTo({ x: e.nativeEvent.layout.x - 16, animated: false });
                }
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={x.label}
              onPress={() => {
                buzz.tick();
                if (x.id !== cat) dropUncarted();
                setCat(x.id);
                setDemoBg(null);
                setDemoLabel(null);
                if (x.id === "moves" || x.id === "scenes") tourEvent(`shop:${x.id}`);
              }}
              style={[styles.cat, { backgroundColor: on ? c.primarySoft : "transparent", borderColor: on ? c.primary : "transparent" }]}
            >
              {x.id === "outerwear" ? (
                <JacketIcon size={20} color={on ? c.primary : c.mutedForeground} />
              ) : (
                <MaterialCommunityIcons name={x.icon} size={20} color={on ? c.primary : c.mutedForeground} />
              )}
              <Text style={[styles.catText, { color: on ? c.foreground : c.mutedForeground }]}>{x.label}</Text>
              {worn ? <View style={[styles.wornDot, { backgroundColor: c.positive }]} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
      </TourTarget>

      <ErrorBanner message={error} onDismiss={clearError} />

      {/* panel */}
      <TourTarget id="shop.list" style={styles.fill}>
      <ScrollView ref={panelScroll} onScroll={panelTour.onScroll} scrollEventThrottle={panelTour.scrollEventThrottle} style={styles.fill} contentContainerStyle={[styles.panel, { paddingBottom: insets.bottom + (unowned.length ? 96 : 28) }]} showsVerticalScrollIndicator={false}>
        <panelTour.Provider>
        {activeCat === "body" && (
          <>
            <Chips label="Body" options={BODY_FRAMES} value={avatar.bodyFrame ?? "masc"} onChange={(bodyFrame) => edit({ bodyFrame })} />
            <Swatches label="Skin Tone" options={SKIN_TONES} value={avatar.skinTone} onChange={(skinTone) => edit({ skinTone })} />
            <Stops label="Height" value={avatar.height} onChange={(height) => edit({ height })} ends={["Shorter", "Taller"]} />
            <Stops label="Build" value={avatar.bodyType} onChange={(bodyType) => edit({ bodyType })} ends={["Slim", "Broad"]} />
          </>
        )}

        {activeCat === "face" && (
          <>
            <Chips label="Face Shape" options={FACE_SHAPES} value={avatar.faceShape ?? "oval"} onChange={(faceShape) => edit({ faceShape })} />
            <Chips label="Eye Shape" options={EYE_SHAPES} value={avatar.eyeShape ?? "round"} onChange={(eyeShape) => edit({ eyeShape })} />
            <Swatches label="Eyes" options={EYE_COLORS} value={avatar.eyeColor ?? EYE_COLORS[0]!} onChange={(eyeColor) => edit({ eyeColor })} />
            <Chips
              label="Brows"
              options={EYEBROWS}
              value={avatar.eyebrows ?? "soft"}
              onChange={(eyebrows) => edit({ eyebrows })}
              color={avatar.eyebrowColor ?? avatar.hairColor}
              customColor={!!avatar.eyebrowColor}
              onColorChange={(eyebrowColor) => edit({ eyebrowColor })}
              colorTitle="Eyebrow Color"
            />
            <Chips label="Nose" options={NOSE_SHAPES} value={avatar.noseShape ?? "button"} onChange={(noseShape) => edit({ noseShape })} />
          </>
        )}

        {activeCat === "hair" && (
          <>
            <Chips label="Style" options={HAIR_STYLES} value={avatar.hairStyle} onChange={(hairStyle) => edit({ hairStyle })} />
            <Swatches label="Color" options={HAIR_COLORS} value={avatar.hairColor} onChange={(hairColor) => edit({ hairColor })} />
            <Chips
              label="Facial Hair"
              options={FACIAL_HAIR}
              value={avatar.facialHair ?? "none"}
              onChange={(facialHair) => edit({ facialHair })}
              color={avatar.facialHairColor ?? avatar.hairColor}
              customColor={!!avatar.facialHairColor}
              onColorChange={(facialHairColor) => edit({ facialHairColor })}
              colorTitle="Facial Hair Color"
            />
            {equipped.hat ? (
              <Text style={[styles.note, { color: c.mutedForeground }]}>Your hat trims the hair to fit. Take it off to see the full style.</Text>
            ) : null}
          </>
        )}

        {activeCat === "tattoos" && (
          <>
            <Chips
              label="Placement"
              options={TATTOO_SPOTS.map((x) => ({ id: x.id, label: avatar.tattoos?.[x.id] ? `${x.label} ●` : x.label }))}
              value={tatSpot}
              onChange={setTatSpot}
            />
            <Chips
              label="Design"
              options={tatDesigns}
              value={tatNow?.design ?? "none"}
              onChange={(design) => setTattoo(design === "none" ? null : { design, ink: tatNow?.ink ?? TATTOO_INKS[0]! })}
            />
            {tatNow ? <Swatches label="Ink" options={TATTOO_INKS} value={tatNow.ink} onChange={(ink) => setTattoo({ ...tatNow, ink })} /> : null}
            <Text style={[styles.note, { color: c.mutedForeground }]}>
              Buy a design once, then wear it on any spot in any ink. Try one on, then tap + to add it to your cart. Sleeves, pants and jackets cover the ones underneath.
            </Text>
          </>
        )}

        {activeCat === "theme" && (
          <ThemePicker />
        )}

        {isSlot(activeCat) && starterMissing.length ? (
          <StarterKitCard items={starterMissing} inCart={starterMissing.every((i) => cart.has(i.id))} onAdd={addStarterKit} />
        ) : null}

        {activeCat === "moves" && (
          <>
            <Text style={[styles.note, { color: moveNote ? c.warning : c.mutedForeground }]}>
              {moveNote ?? `Tap a move to watch your character do it · ${ownedMoves.size} owned · ${loadout.length} of ${MAX_LOADOUT} on your dance button`}
            </Text>
            {moveList.map((m) => (
              <MoveCard
                key={m.id}
                move={m}
                owned={ownedMoves.has(m.id)}
                equipped={loadout.includes(m.id)}
                canAfford={balance >= m.price}
                inCart={cart.has(moveCartId(m.id))}
                busy={busyId === m.id}
                onBuy={() => buyMove(m)}
                onToggleEquip={() => void toggleMove(m)}
                onPreview={() => previewMove(m)}
              />
            ))}
          </>
        )}

        {activeCat === "scenes" && (
          <>
            <Text style={[styles.note, { color: c.mutedForeground }]}>
              Tap a scene to see it behind your character · {ownedBackgrounds.size} owned · Level {progress.level}
            </Text>
            <View style={styles.sceneGrid}>
              {backgroundList.map((b) => (
                <View key={b.id} style={styles.sceneCell}>
                  <BackgroundCard
                    bg={b}
                    owned={ownedBackgrounds.has(b.id)}
                    inUse={background === b.id}
                    level={progress.level}
                    canAfford={balance >= b.price}
                    inCart={cart.has(backgroundCartId(b.id))}
                    busy={busyId === b.id}
                    onBuy={() => buyBackground(b)}
                    onUse={() => void applyBackground(b)}
                    onPreview={() => previewBackground(b)}
                  />
                </View>
              ))}
            </View>
          </>
        )}

        {isSlot(activeCat) && (
          <SlotGrid
            slot={activeCat}
            items={items}
            byId={byId}
            equipped={equipped}
            owned={owned}
            cols={cols}
            level={progress.level}
            onWear={wear}
            onLocked={(item) => {
              buzz.warning();
              showToast(`${item.name} unlocks at level ${item.levelRequired}. You're level ${progress.level}.`);
            }}
          />
        )}

        </panelTour.Provider>
      </ScrollView>
      </TourTarget>

      {unowned.length > 0 ? (
        <LiquidGlass
          variant="hero"
          radius={22}
          borderColor={c.alpha(c.primary, 0.55)}
          borderWidth={1.25}
          style={[styles.cartBarWrap, { bottom: insets.bottom + 12 }]}
          contentStyle={styles.cartBar}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.buyName, { color: c.foreground }]} numberOfLines={1}>
              {notInCart.length
                ? `Trying on ${notInCart.length} new ${notInCart.length === 1 ? "item" : "items"}`
                : `${cartView.count} ${cartView.count === 1 ? "item" : "items"} in your cart · ${cartView.total.toLocaleString()}`}
            </Text>
            <Text style={[styles.buySub, { color: balance < cartView.total ? c.negative : c.mutedForeground }]} numberOfLines={1}>
              {notInCart.length ? "Tap + to add to your cart" : !cartView.count ? "" : balance < cartView.total ? `You have ${balance.toLocaleString()} credits` : unowned.length ? "Buy them to save this look" : "Ready when you are"}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={notInCart.length ? "Add to cart" : "Remove from cart"}
            onPress={notInCart.length ? addTriedOn : removeTriedOn}
            hitSlop={8}
            style={[styles.addCart, { backgroundColor: notInCart.length ? c.primary : c.negative }]}
          >
            {notInCart.length ? (
              <>
                <MaterialCommunityIcons name="plus" size={16} color={c.primaryForeground} />
                <MaterialCommunityIcons name="cart" size={18} color={c.primaryForeground} />
              </>
            ) : (
              <Text style={styles.removeText}>Remove</Text>
            )}
          </Pressable>
        </LiquidGlass>
      ) : null}

      <CartExitDialog
        visible={confirm && cartView.count > 0}
        onCheckout={checkout}
        onLeave={dirty ? () => void saveAndLeave() : leaveForNow}
        leaveLabel={dirty ? "Save Character and Leave" : "Leave for Now"}
        leaveIcon={dirty ? "content-save-outline" : undefined}
        onCancel={() => {
          pendingNav.current = null;
          setConfirm(false);
        }}
      />

      <ChoiceDialog
        visible={saveAsk}
        title="Save your look?"
        body={`You're wearing ${unowned.length} item${unowned.length === 1 ? "" : "s"} you don't own yet. Buy ${unowned.length === 1 ? "it" : "them"} and save everything, or save just your character changes (the new ${unowned.length === 1 ? "item stays" : "items stay"} in your cart).`}
        actions={[
          { label: `Buy ${unowned.length === 1 ? "Item" : `${unowned.length} Items`} & Save`, icon: "cart-check", onPress: buyAndSave },
          { label: "Save Character Changes", icon: "account-check-outline", variant: "secondary", onPress: saveCharacterOnly },
        ]}
        onCancel={() => setSaveAsk(false)}
      />

      <ChoiceDialog
        visible={confirm && cartView.count === 0}
        title="You've changed your character"
        body="Save the changes and leave, or discard them and your character goes back to how it was last saved."
        actions={[
          { label: "Save Character and Leave", icon: "content-save-outline", onPress: () => void saveAndLeave() },
          { label: "Discard Changes", icon: "undo-variant", variant: "secondary", onPress: discard },
        ]}
        cancelLabel="Keep Editing"
        onCancel={() => {
          pendingNav.current = null;
          setConfirm(false);
        }}
      />
    </View>
  );
}

function SlotGrid({
  slot,
  items,
  byId,
  equipped,
  owned,
  cols,
  level,
  onWear,
  onLocked,
}: {
  slot: Slot;
  items: CatalogItem[];
  byId: Map<string, CatalogItem>;
  equipped: Equipped;
  owned: Set<string>;
  cols: number;
  /** The player's level: items with a higher levelRequired can't be bought yet. */
  level: number;
  onWear: (slot: Slot, id: string | null) => void;
  /** Tapped an item that needs a higher level. */
  onLocked: (item: CatalogItem) => void;
}) {
  const c = useColors();
  // Owned first, then the store by price; anything owned but retired from the
  // store still shows (it's in your wardrobe).
  const list = useMemo(() => {
    const ownedHere = [...owned].map((id) => byId.get(id)).filter((i): i is CatalogItem => !!i && i.slot === slot);
    const store = items.filter((i) => i.slot === slot && !owned.has(i.id));
    return [...ownedHere.sort(storeOrder), ...store];
  }, [items, byId, owned, slot]);
  // Try-ons are instant: read this category's garments in the background, top of the grid first.
  useEffect(() => prefetchItems(list, byId), [list, byId]);
  const current = equipped[slot] ?? null;
  const w = `${100 / cols}%` as const;

  return (
    <Field label={`${SLOT_LABELS[slot]} · ${list.filter((i) => owned.has(i.id)).length} owned`}>
      <View style={styles.grid}>
        <View style={{ width: w, padding: 4 }}>
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ selected: current === null }}
            accessibilityLabel={`No ${SLOT_LABELS[slot].toLowerCase()}`}
            onPress={() => onWear(slot, null)}
            style={[styles.tile, { backgroundColor: c.card, borderColor: current === null ? c.primary : c.border, borderWidth: current === null ? 2 : 1 }]}
          >
            <View style={styles.tileArt}>
              <MaterialCommunityIcons name="cancel" size={26} color={c.subtleForeground} />
            </View>
            <Text style={[styles.tileName, { color: c.mutedForeground }]} numberOfLines={1}>
              None
            </Text>
          </Pressable>
        </View>
        {list.map((item) => {
          const on = current === item.id;
          const mine = owned.has(item.id);
          // Needs a higher level before it can be bought (level rewards are handled separately).
          const needs = !mine && !item.levelReward && item.levelRequired && item.levelRequired > level ? item.levelRequired : null;
          return (
            <View key={item.id} style={{ width: w, padding: 4 }}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${item.name}${mine ? "" : needs ? `, locked, unlocks at level ${needs}` : `, not owned, ${item.price} credits`}`}
                onPress={() => (needs ? onLocked(item) : onWear(slot, on ? null : item.id))}
                style={({ pressed }) => [
                  styles.tile,
                  {
                    backgroundColor: c.card,
                    borderColor: on ? c.primary : c.border,
                    borderWidth: on ? 2 : 1,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <View style={[styles.rarity, { backgroundColor: RARITY_COLORS[item.rarity] }]} />
                <View style={styles.tileArt}>
                  {/* Only the garment dims, so the lock on top stays crisp. */}
                  <View style={!mine && { opacity: needs ? 0.35 : 0.75 }}>
                    <ItemIcon item={item} size={64} />
                  </View>
                  {needs ? (
                    <View style={styles.lockOverlay}>
                      <MaterialCommunityIcons name="lock" size={22} color={c.foreground} />
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.tileName, { color: needs ? c.mutedForeground : c.foreground }]} numberOfLines={1}>
                  {item.name}
                </Text>
                {needs ? (
                  <Text style={[styles.tileNeeds, { color: c.warning }]} numberOfLines={1}>
                    Reach level {needs}
                  </Text>
                ) : null}
                {mine ? (
                  on ? (
                    <View style={[styles.badge, { backgroundColor: c.primary }]}>
                      <MaterialCommunityIcons name="check" size={12} color={c.primaryForeground} />
                    </View>
                  ) : null
                ) : needs ? (
                  <View style={[styles.price, { backgroundColor: c.alpha(c.warning, 0.2), borderWidth: 1, borderColor: c.warning }]}>
                    <MaterialCommunityIcons name="lock" size={10} color={c.warning} />
                    <Text style={[styles.priceText, { color: c.warning }]}>{`LV ${needs}`}</Text>
                  </View>
                ) : item.levelReward ? (
                  <View style={[styles.price, { backgroundColor: c.league }]}>
                    <Text style={[styles.priceText, { color: "#FFFFFF" }]}>{`LV ${item.levelReward}`}</Text>
                  </View>
                ) : (
                  <View style={[styles.price, { backgroundColor: c.secondary }]}>
                    <MaterialCommunityIcons name="lock" size={10} color={c.mutedForeground} />
                    <Text style={[styles.priceText, { color: c.mutedForeground }]}>{item.price.toLocaleString()}</Text>
                  </View>
                )}
              </Pressable>
            </View>
          );
        })}
      </View>
    </Field>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { alignItems: "center", justifyContent: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingBottom: 10 },
  sceneGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  sceneCell: { width: "48%" },
  title: { flex: 1, fontSize: 18, fontFamily: "Inter_900Black", letterSpacing: -0.3 },
  round: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  stage: { borderBottomWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  demoPill: { position: "absolute", top: 10, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, maxWidth: "80%" },
  demoText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  floor: { position: "absolute", left: 0, right: 0, bottom: 0, height: "22%" },
  toast: {
    position: "absolute",
    top: 10,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  toastText: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium" },
  hint: { position: "absolute", left: 14, bottom: 12, fontSize: 12, fontFamily: "Inter_500Medium" },
  // Never squeezed: when the panel below fills up, it scrolls; the category row keeps its height.
  catBar: { flexGrow: 0, flexShrink: 0, borderBottomWidth: StyleSheet.hairlineWidth },
  catRow: { paddingHorizontal: 10, paddingVertical: 8, gap: 4 },
  cat: { alignItems: "center", gap: 3, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, borderWidth: 1, minWidth: 62 },
  catText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  wornDot: { position: "absolute", top: 6, right: 12, width: 6, height: 6, borderRadius: 3 },
  panel: { padding: 16, gap: 18 },
  note: { fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4 },
  tile: { borderRadius: 14, padding: 8, alignItems: "center", gap: 4, overflow: "hidden" },
  tileArt: { width: 64, height: 64, alignItems: "center", justifyContent: "center" },
  tileName: { fontSize: 12, fontFamily: "Inter_700Bold", alignSelf: "stretch", textAlign: "center" },
  tileNeeds: { fontSize: 12, fontFamily: "Inter_700Bold", alignSelf: "stretch", textAlign: "center", marginTop: -2 },
  lockOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  rarity: { position: "absolute", top: 0, left: 0, right: 0, height: 3 },
  badge: { position: "absolute", top: 7, right: 7, width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  price: { position: "absolute", top: 7, right: 6, flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  priceText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  cartBarWrap: {
    position: "absolute",
    left: 12,
    right: 12,
  },
  cartBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  addCart: { flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 14, minHeight: 38, borderRadius: 999 },
  removeText: { color: "#ffffff", fontSize: 14, fontFamily: "Inter_700Bold" },
  buyName: { fontSize: 14, fontFamily: "Inter_700Bold" },
  buySub: { fontSize: 13, fontFamily: "Inter_500Medium" },
});
