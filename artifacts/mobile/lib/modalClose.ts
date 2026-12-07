import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

/**
 * Closes a React Native <Modal> the way iOS needs it closed: hide it first
 * (visible → false), wait until UIKit has actually dismissed it, and only then
 * run `after` (which unmounts it, navigates, or shows the next modal).
 *
 * Unmounting a Modal while it's still visible — or navigating in the same
 * tick — can leave its transparent presentation layer on screen on iOS,
 * swallowing every touch until the app is killed.
 *
 *   const { visible, close, onModalDismiss } = useModalClose();
 *   <Modal visible={visible} onDismiss={onModalDismiss} …>
 *   onPress={() => close(onDismiss)}
 */
export function useModalClose() {
  const [visible, setVisible] = useState(true);
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const after = pending.current;
    pending.current = null;
    after?.();
  }, []);

  const close = useCallback(
    (after: () => void) => {
      // Already closing: the first close wins (double taps, backdrop + button).
      if (pending.current) return;
      pending.current = after;
      setVisible(false);
      // onDismiss only fires on iOS; elsewhere, and as a safety net if it never comes, finish shortly after.
      timer.current = setTimeout(finish, Platform.OS === "ios" ? 600 : 60);
    },
    [finish]
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  return { visible, close, onModalDismiss: finish };
}
