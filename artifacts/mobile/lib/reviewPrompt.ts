import AsyncStorage from "@react-native-async-storage/async-storage";
import * as StoreReview from "expo-store-review";
import { Platform } from "react-native";
import { canPrompt, markPromptShown, sessionCount } from "@/lib/promptGate";

/**
 * App Store / Play review prompt, asked only right after a good moment (a win
 * dismissed, a level-up closed). Goes through the prompt gate (one system prompt
 * per session), waits until the 3rd session, and asks at most once every 120
 * days on this device. The OS applies its own yearly cap on top and may show
 * nothing, so there is no result to record.
 */
const KEY = "sportdrip.review.lastAsked.v1";
const MIN_SESSIONS = 3;
const GAP_MS = 120 * 86_400_000;

export async function maybeAskForReview(): Promise<void> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return;
  if (sessionCount() < MIN_SESSIONS || !canPrompt("review")) return;
  try {
    const last = Number((await AsyncStorage.getItem(KEY)) ?? 0);
    if (last && Date.now() - last < GAP_MS) return;
    if (!(await StoreReview.hasAction())) return;
    markPromptShown("review");
    await AsyncStorage.setItem(KEY, String(Date.now()));
    // Let the celebration finish closing first.
    setTimeout(() => {
      StoreReview.requestReview().catch(() => {});
    }, 900);
  } catch {
    // Best effort.
  }
}
