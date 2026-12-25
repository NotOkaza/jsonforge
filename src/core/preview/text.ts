type Json = Record<string, any>;

const SIZES: Record<string, number> = { small: 0.5, normal: 1, large: 2, extra_large: 4 };
const CODES: Record<string, string> = {
  "0": "#000000", "1": "#0000aa", "2": "#00aa00", "3": "#00aaaa", "4": "#aa0000", "5": "#aa00aa",
  "6": "#ffaa00", "7": "#c6c6c6", "8": "#555555", "9": "#5555ff", a: "#55ff55", b: "#55ffff",
  c: "#ff5555", d: "#ff55ff", e: "#ffff55", f: "#ffffff", g: "#ddd605"
};

export const textScale = (p: Json): number =>
  Number(p["font_scale_factor"] ?? 1) * (SIZES[String(p["font_size"] ?? "normal")] ?? 1);

const SYMBOLS = /[\u2600-\u27bf]/;

/** The game draws a label holding such symbols with its thinner unicode glyphs. */
export const usesUnicodeFont = (p: Json): boolean => SYMBOLS.test(String(p["text"] ?? ""));

export const fontFamily = (p: Json): string =>
  usesUnicodeFont(p) ? "ui-monospace, monospace" : p["font_type"] === "MinecraftTen" ? "MinecraftTen, Minecraft" : "Minecraft";

export interface Run { text: string; color?: string; bold: boolean; italic: boolean }

/** Splits on the section sign formatting codes the game understands. */
export function runs(text: string): Run[] {
  const out: Run[] = [];
  let color: string | undefined;
  let bold = false;
  let italic = false;
  text.split("\u00a7").forEach((part, i) => {
    let body = part;
    if (i > 0) {
      const code = part.charAt(0).toLowerCase();
      body = part.slice(1);
      if (CODES[code]) { color = CODES[code]; bold = italic = false; }
      else if (code === "l") bold = true;
      else if (code === "o") italic = true;
      else if (code === "r") { color = undefined; bold = italic = false; }
    }
    if (body) out.push({ text: body, color, bold, italic });
  });
  return out;
}

let context: CanvasRenderingContext2D | null | undefined;

function widthOf(line: string, p: Json): number {
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) return line.length * 6;
  context.font = `10px ${fontFamily(p)}`;
  return context.measureText(line).width;
}

/** Size of a label in UI units; wraps at maxWidth like the game does. */
export function measureText(p: Json, maxWidth: number): { w: number; h: number } {
  const scale = textScale(p);
  const limit = maxWidth > 0 ? maxWidth / scale : Infinity;
  let widest = 0;
  let count = 0;
  for (const line of String(p["text"] ?? "").replace(/\u00a7./g, "").split("\n")) {
    let current = "";
    count++;
    for (const word of line.split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (current && widthOf(next, p) > limit) {
        widest = Math.max(widest, widthOf(current, p));
        current = word;
        count++;
      } else current = next;
    }
    widest = Math.max(widest, widthOf(current, p));
  }
  return { w: Math.ceil(widest * scale), h: count * 10 * scale };
}
