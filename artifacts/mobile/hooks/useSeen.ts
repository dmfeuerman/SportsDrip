import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";

/**
 * A value this phone remembers having shown (the last hit replayed, the last rank seen).
 * `undefined` while it's being read, null when there isn't one yet.
 */
export function useSeen<T>(key: string | null): [T | null | undefined, (v: T) => void] {
  const [state, setState] = useState<{ key: string; v: T | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    AsyncStorage.getItem(`sportdrip.seen.${key}`)
      .then((raw) => live && setState({ key, v: raw ? (JSON.parse(raw) as T) : null }))
      .catch(() => live && setState({ key, v: null }));
    return () => {
      live = false;
    };
  }, [key]);
  const save = useCallback(
    (v: T) => {
      if (!key) return;
      setState({ key, v });
      AsyncStorage.setItem(`sportdrip.seen.${key}`, JSON.stringify(v)).catch(() => {});
    },
    [key]
  );
  return [key && state?.key === key ? state.v : undefined, save];
}
