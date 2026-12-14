import { useSyncExternalStore } from "react";

/** Home's main character has drawn this session (the BRRRRR card waits for it). */
let heroReady = false;
const heroSubs = new Set<() => void>();
export function markHomeHeroReady() {
  if (heroReady) return;
  heroReady = true;
  heroSubs.forEach((f) => f());
}
export const homeHeroReady = () => heroReady;
export function useHomeHeroReady() {
  return useSyncExternalStore(
    (f) => (heroSubs.add(f), () => void heroSubs.delete(f)),
    () => heroReady,
    () => heroReady
  );
}
