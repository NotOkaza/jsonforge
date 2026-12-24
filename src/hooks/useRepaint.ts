import { useEffect, useState } from "react";

/**
 * Bumps when the app comes back to the foreground. Mobile browsers may throw
 * away canvas pixels while in the background, leaving textures blank.
 */
export function useRepaint(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const repaint = () => {
      if (!document.hidden) setTick(n => n + 1);
    };
    document.addEventListener("visibilitychange", repaint);
    window.addEventListener("pageshow", repaint);
    window.addEventListener("focus", repaint);
    return () => {
      document.removeEventListener("visibilitychange", repaint);
      window.removeEventListener("pageshow", repaint);
      window.removeEventListener("focus", repaint);
    };
  }, []);
  return tick;
}
