import { useEffect, useState } from "react";
import { TextureMeta } from "../../core/services/TextureService";
import { ninesliceResize } from "./nineslice";
import { useRepaint } from "../../hooks/useRepaint";

interface Props {
  texture: TextureMeta;
  width: number;
  height: number;
  /** Overrides the nine-slice of the texture, when the element sets one. */
  nineSlice?: [number, number, number, number];
  grayscale?: boolean;
  tiled?: boolean;
}

// One promise per source: every canvas waiting for the same image gets it.
const imageCache = new Map<string, Promise<HTMLImageElement>>();

function loadImage(src: string): Promise<HTMLImageElement> {
  let pending = imageCache.get(src);
  if (!pending) {
    pending = new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => {
        imageCache.delete(src); // try again next time
        resolve(img);
      };
      img.crossOrigin = "anonymous";
      img.src = src;
    });
    imageCache.set(src, pending);
  }
  return pending;
}

/**
 * Draws a texture the way the game does: nearest neighbour scaling and real
 * nine-slice on the pixels, so the preview matches what Minecraft renders.
 */
export function TextureCanvas({ texture, width, height, nineSlice, grayscale, tiled }: Props) {
  const [url, setUrl] = useState("");
  const slice = nineSlice && nineSlice.some(v => v !== 0) ? nineSlice : texture.nineSlice;
  const sliceKey = slice.join(",");
  const repaint = useRepaint();

  useEffect(() => {
    let cancelled = false;
    const canvas = document.createElement("canvas");

    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));

    void (async () => {
      const img = await loadImage(texture.url);
      if (cancelled) return;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx || img.naturalWidth === 0) return;

      const sliced = slice.some(v => v !== 0);
      const native = !sliced && !tiled;
      canvas.width = native ? img.naturalWidth : w;
      canvas.height = native ? img.naturalHeight : h;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (!sliced) {
        if (tiled) {
          const pattern = ctx.createPattern(img, "repeat");
          if (pattern) {
            ctx.fillStyle = pattern;
            ctx.fillRect(0, 0, w, h);
            setUrl(canvas.toDataURL());
            return;
          }
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setUrl(canvas.toDataURL());
        return;
      }

      // Sample at the logical resolution the borders refer to: a PNG stored at
      // a higher resolution than its base_size would index the wrong pixels.
      const [baseW, baseH] = texture.baseSize ?? [img.naturalWidth, img.naturalHeight];
      const source = document.createElement("canvas");
      source.width = baseW;
      source.height = baseH;
      const sourceCtx = source.getContext("2d");
      if (!sourceCtx) return;
      sourceCtx.imageSmoothingEnabled = false;
      sourceCtx.drawImage(img, 0, 0, baseW, baseH);

      const pixels = sourceCtx.getImageData(0, 0, baseW, baseH).data;
      const resized = ninesliceResize({ nineslice_size: slice, base_size: [baseW, baseH] }, pixels, w, h);
      ctx.putImageData(new ImageData(resized, w, h), 0, 0);
      setUrl(canvas.toDataURL());
    })();

    return () => {
      cancelled = true;
    };
  }, [texture.url, texture.baseSize, width, height, sliceKey, tiled, repaint]);

  return url ? (
    <img
      src={url}
      alt=""
      draggable={false}
      className="jf-render__texture-canvas"
      style={{ filter: grayscale ? "grayscale(1)" : undefined, pointerEvents: "none" }}
    />
  ) : null;
}
