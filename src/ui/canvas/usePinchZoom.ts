import { RefObject, useEffect } from "react";
import { useEditorStore } from "../../state/editorStore";
import { CANCEL_DRAG } from "./dragPointer";

/** Two finger zoom and pan. A second finger cancels any one finger drag. */
export function usePinchZoom(ref: RefObject<HTMLElement | null>, ready: unknown): void {
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let last: { dist: number; x: number; y: number } | null = null;

    const read = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      const rect = node.getBoundingClientRect();
      return {
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        // Relative to the panel centre, which is where the stage is anchored.
        x: (a.clientX + b.clientX) / 2 - rect.left - rect.width / 2,
        y: (a.clientY + b.clientY) / 2 - rect.top - rect.height / 2
      };
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length < 2) return;
      window.dispatchEvent(new Event(CANCEL_DRAG));
      last = read(e);
    };
    const move = (e: TouchEvent) => {
      if (!last || e.touches.length < 2) return;
      e.preventDefault();
      const now = read(e);
      const store = useEditorStore.getState();
      store.setPan(store.panX + now.x - last.x, store.panY + now.y - last.y);
      if (last.dist > 0) store.zoomAt(store.zoom * (now.dist / last.dist), now.x, now.y);
      last = now;
    };
    const end = (e: TouchEvent) => {
      last = e.touches.length >= 2 ? read(e) : null;
    };

    node.addEventListener("touchstart", start, { passive: true });
    node.addEventListener("touchmove", move, { passive: false });
    node.addEventListener("touchend", end);
    node.addEventListener("touchcancel", end);
    return () => {
      node.removeEventListener("touchstart", start);
      node.removeEventListener("touchmove", move);
      node.removeEventListener("touchend", end);
      node.removeEventListener("touchcancel", end);
    };
  }, [ref, ready]);
}
