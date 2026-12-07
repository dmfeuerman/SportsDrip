import { useCallback, useEffect, useRef, useState } from "react";
import { AD_REWARD_DISPLAY } from "@/constants/ads";
import { useAds } from "@/context/AdsContext";
import { useApp } from "@/context/AppContext";
import { useAdRewardsToday } from "@/hooks/useAdRewardsToday";
import { haptic as buzz } from "@/lib/motion";
import sdk from "@/lib/ads/sdk";
import { useAdFreePath } from "@/lib/ads/zones";
import { showCreditsEarned } from "@/components/ads/CreditsEarnedPopup";
import { claimAdReward } from "@/lib/api";
import type { ClaimResult } from "@/context/AdsContext";

export type BonusVideoButton = { label: string; disabled: boolean; loading: boolean; onPress?: () => void };

/**
 * The watch-a-video-for-credits flow, shared by every surface that offers it.
 * The video's "earned" event only changes what the UI says — the credits are
 * minted by the AdMob SSV callback on the server, and the UI confirms once
 * that write shows up in Firestore.
 */
export function useBonusVideo() {
  const { enabled, rewardedStatus, loadRewarded, showRewarded } = useAds();
  const { profile, creditOptimistic } = useApp();
  const used = useAdRewardsToday(profile?.uid);
  // Views counted in the app before the server's counter catches up.
  const [localUsed, setLocalUsed] = useState(0);
  const usedNow = Math.max(used ?? 0, localUsed);
  // The server's counter caught up (or a new day reset it): stop overriding it.
  const lastUsed = useRef(used);
  useEffect(() => {
    const dropped = used !== null && lastUsed.current !== null && used < lastUsed.current;
    lastUsed.current = used;
    if (localUsed && used !== null && (used >= localUsed || dropped)) setLocalUsed(0);
  }, [used, localUsed]);
  const left = Math.max(0, AD_REWARD_DISPLAY.dailyLimit - usedNow);
  // No "watch a video" offer inside a chat or a league either.
  const adFree = useAdFreePath();
  const available = !!sdk && enabled && !adFree;

  const [note, setNote] = useState<{ text: string; tone: "ok" | "info" } | null>(null);

  // Warm one video while there's something left to earn.
  useEffect(() => {
    if (available && used !== null && left > 0 && rewardedStatus === "idle") loadRewarded();
  }, [available, used, left, rewardedStatus, loadRewarded]);

  const watch = useCallback(async () => {
    setNote(null);
    const before = usedNow;
    const undoRef: { current: (() => void) | null } = { current: null };
    const { outcome, claim } = await showRewarded(async (nonce) => {
      // Instant: the video was finished, so the credits land in the balance now; the
      // server (SSV or this claim) confirms behind it and a refusal takes them back.
      undoRef.current = creditOptimistic(AD_REWARD_DISPLAY.credits);
      const r = await claimAdReward({ nonce });
      return r.result as ClaimResult;
    });
    if (outcome === "earned") {
      setLocalUsed(before + 1);
      setNote({ text: `+${AD_REWARD_DISPLAY.credits} credits added`, tone: "ok" });
      showCreditsEarned(AD_REWARD_DISPLAY.credits);
      buzz.success();
      void claim?.then((r) => {
        if (r === "granted" || r === "duplicate" || r === "pending") return;
        undoRef.current?.();
        setLocalUsed(before);
        setNote(
          r === "capped"
            ? { text: `That's today's ${AD_REWARD_DISPLAY.dailyLimit} bonus videos. Back tomorrow.`, tone: "info" }
            : r === "too_soon"
              ? { text: "That one was too quick to count. Try another in a few seconds.", tone: "info" }
              : { text: "Couldn't add the credits. Check your connection and try another video.", tone: "info" }
        );
      });
    } else {
      undoRef.current?.();
      if (outcome === "dismissed") setNote({ text: "Watch to the end to earn the bonus.", tone: "info" });
      else setNote({ text: "No video available right now. Try again in a bit.", tone: "info" });
    }
  }, [usedNow, showRewarded, creditOptimistic]);

  const done = left === 0;
  const button: BonusVideoButton = done
    ? { label: "Back Tomorrow", disabled: true, loading: false }
    : rewardedStatus === "ready"
      ? { label: `Watch · +${AD_REWARD_DISPLAY.credits}`, disabled: false, loading: false, onPress: watch }
      : rewardedStatus === "unavailable"
        ? { label: "Try Again", disabled: false, loading: false, onPress: loadRewarded }
        : { label: "Loading video…", disabled: true, loading: rewardedStatus !== "showing" };

  return { available, used: usedNow, left, done, crediting: false, ready: rewardedStatus === "ready", note, button, watch };
}
