import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect } from "react";

/**
 * Text of a message the server refused, per chat. Messages show as sent before the write
 * lands, so by the time one fails the composer is empty and may even be closed: this puts
 * the words back in it, now or the next time that chat opens.
 */
const KEY = "sportdrip.chat.failedDrafts.v1";
const drafts = new Map<string, string>();
const listeners = new Set<() => void>();
const save = () => void AsyncStorage.setItem(KEY, JSON.stringify(Object.fromEntries(drafts))).catch(() => {});
const loaded = AsyncStorage.getItem(KEY)
  .then((raw) => {
    for (const [k, v] of Object.entries(raw ? (JSON.parse(raw) as Record<string, string>) : {})) if (!drafts.has(k)) drafts.set(k, v);
  })
  .catch(() => {});

export function keepFailedDraft(chatId: string, text: string) {
  const had = drafts.get(chatId);
  drafts.set(chatId, had && had !== text ? `${had}\n${text}` : text);
  save();
  listeners.forEach((l) => l());
}

/** Hands a refused message back to the open composer through `restore`, once. */
export function useFailedDraft(chatId: string | null | undefined, restore: (text: string) => void) {
  useEffect(() => {
    if (!chatId) return;
    const take = () => {
      const text = drafts.get(chatId);
      if (!text) return;
      drafts.delete(chatId);
      save();
      restore(text);
    };
    void loaded.then(take);
    listeners.add(take);
    return () => {
      listeners.delete(take);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);
}
