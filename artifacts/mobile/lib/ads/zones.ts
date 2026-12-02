// import { useApp } from "@/context/AppContext";
import { useTourState } from "@/lib/tour/store";
import { usePathname } from "expo-router";
import { useState } from "react";

/**
 * Ad-free zones. No ad of any kind — sponsored card, banner, fullscreen ad or
 * "watch a video" offer — is ever shown on these screens, or on anything
 * opened on top of them (a bet slip or game sheet opened from a league chat
 * is still inside the league).
 *
 * Enforced inside the ad components themselves (SponsoredCard, BannerSlot,
 * the watch-a-video offers) and in AdsProvider for fullscreen ads, so a
 * placement added to one of these screens later still renders nothing.
 */
const AD_FREE: RegExp[] = [
  /^\/messages(\/|$)/, // direct and league chat
  /^\/league(\/|$)/, // a league: chat, table, bets, loans, info, weekly report
  /^\/wrapped(\/|$)/, // a league's season wrapped
  /^\/tutorial-league(\/|$)/,
  /^\/join(\/|$)/,
  /^\/(login|onboarding|legal)(\/|$)/,
];

export function isAdFreePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return AD_FREE.some((re) => re.test(pathname));
}

/**
 * True when this component was put on screen inside an ad-free zone. Decided
 * once, when it mounts: a card on Home stays as it is while a league is open
 * on top of it (no reload when the player comes back), and anything mounted
 * while a chat or league is showing never renders an ad.
 */
/** Path-only check: chats and leagues. Used by the watch-for-credits offers, which new players may use. */
export function useAdFreePath(): boolean {
  const pathname = usePathname();
  const [free] = useState(() => isAdFreePath(pathname));
  return free;
}

/** Banners and sponsored cards: ad-free paths, new players and tutorials. */
export function useAdFreeHere(): boolean {
  const free = useAdFreePath();
  const newPlayer = useNewPlayer();
  const touring = !!useTourState().tour;
  return free || newPlayer || touring;
}

/**
 * New-player ad holdback. Off for now: new and existing players see the same ads.
 * To turn it on, uncomment the body below (no banners or sponsored cards until the
 * account is more than 3 days old). The watch-for-credits video is never held back.
 */
function useNewPlayer(): boolean {
  // const { profile } = useApp();
  // if (!profile) return true;
  // const created = (profile as { createdAt?: { seconds?: number } }).createdAt?.seconds;
  // return !created || Date.now() / 1000 - created < 3 * 24 * 3600;
  return false;
}
