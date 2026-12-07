import { useCallback, useEffect, useState } from "react";
import { AD_REWARD_DISPLAY } from "@/constants/ads";
import { useAds } from "@/context/AdsContext";
import { useApp } from "@/context/AppContext";
import { doublePrizeBox, type BoxTier } from "@/lib/api";
import sdk from "@/lib/ads/sdk";
import { useAdFreePath } from "@/lib/ads/zones";
import { haptic as buzz } from "@/lib/motion";

/**
 * "Watch a video to double it" on a prize box reveal. The server pays the box's
 * base roll again (once per box; unlimited, and it doesn't use the daily bonus
 * videos); the view's usual +100 bonus isn't paid on top. Null when there's nothing to offer.
 */
export function useBoxDouble(tier: BoxTier | null, baseCredits: number | null) {
  const { enabled, rewardedStatus, loadRewarded, showRewarded } = useAds();
  const { creditOptimistic } = useApp();
  const adFree = useAdFreePath();
  const available = !!sdk && enabled && !adFree && !!tier && !!baseCredits && baseCredits > 0;
  const [state, setState] = useState<"idle" | "working" | "done">("idle");
  const [note, setNote] = useState<string | null>(null);

  // A new box: a fresh offer.
  useEffect(() => {
    setState("idle");
    setNote(null);
  }, [tier, baseCredits]);

  useEffect(() => {
    // Box doubles are unlimited (they don't use the daily bonus videos), so always keep one warm.
    if (available && rewardedStatus === "idle") loadRewarded();
  }, [available, rewardedStatus, loadRewarded]);

  const watch = useCallback(async () => {
    if (!tier || !baseCredits) return;
    setNote(null);
    setState("working");
    let got = 0;
    let why = "";
    const undoRef: { current: (() => void) | null } = { current: null };
    const { outcome, claim } = await showRewarded(async (nonce) => {
      // Instant: the video was finished, so the doubled total shows now (it's ready when the ad closes)
      // and the balance goes up; the server confirms behind it and a refusal takes it back.
      undoRef.current = creditOptimistic(baseCredits);
      setState("done");
      setNote(`2X Bonus! +${baseCredits.toLocaleString()} extra credits added`);
      let r: Awaited<ReturnType<typeof doublePrizeBox>>;
      try {
        r = await doublePrizeBox({ tier, nonce });
      } catch (e) {
        why = e instanceof Error ? e.message : String(e);
        console.warn("[double] doublePrizeBox threw", e);
        throw e;
      }
      got = r.credits;
      why = r.result;
      if (r.result !== "granted") console.warn("[double] result", r.result);
      return r.result === "granted" || r.result === "duplicate" ? r.result : r.result === "capped" || r.result === "too_soon" ? r.result : "failed";
    });
    if (outcome !== "earned") {
      undoRef.current?.();
      setState("idle");
      setNote(outcome === "dismissed" ? "Watch to the end to double it." : "No video available right now. Try again in a bit.");
      return;
    }
    buzz.success();
    const r = await claim;
    if (r === "granted" && got > 0) {
      if (got !== baseCredits) setNote(`2X Bonus! +${got.toLocaleString()} extra credits added`);
    } else if (r === "duplicate") {
      // Already paid (SSV beat the claim): keep it.
    } else {
      undoRef.current?.();
      buzz.error();
      setState("idle");
      setNote(
        r === "capped"
          ? `That's today's ${AD_REWARD_DISPLAY.dailyLimit} videos. Back tomorrow.`
          : r === "too_soon"
            ? "That one was too quick to count. Try again in a few seconds."
            : why === "already_doubled"
              ? "This box was already doubled."
              : why === "not_claimed"
                ? "This box was already collected."
                : `Couldn't double it. Check your connection and try again.${__DEV__ && why ? ` (${why})` : ""}`
      );
    }
  }, [tier, baseCredits, showRewarded, creditOptimistic]);

  if (!available) return null;
  return {
    label:
      state === "done"
        ? `2X Doubled! +${baseCredits!.toLocaleString()}`
        : state === "working"
          ? "Doubling your reward…"
          : rewardedStatus === "ready"
            ? `Watch Video to Double`
            : "Loading bonus video…",
    bonusCredits: baseCredits!,
    doubled: state === "done",
    disabled: state !== "idle" || rewardedStatus !== "ready",
    loading: state === "working" || (state === "idle" && rewardedStatus === "loading"),
    onPress: watch,
    note,
  };
}
