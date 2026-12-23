import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 900px), (pointer: coarse) and (max-height: 500px)";

export function useIsMobile(): boolean {
  return useSyncExternalStore(
    notify => {
      const media = window.matchMedia(QUERY);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    () => window.matchMedia(QUERY).matches
  );
}
