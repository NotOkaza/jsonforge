import type { Json } from "./resolve";

const EASE: Record<string, (t: number) => number> = {
  sine: t => 1 - Math.cos((t * Math.PI) / 2),
  quad: t => t * t,
  cubic: t => t ** 3,
  quart: t => t ** 4,
  quint: t => t ** 5,
  expo: t => (t === 0 ? 0 : 2 ** (10 * t - 10)),
  circ: t => 1 - Math.sqrt(1 - t * t),
  back: t => 2.70158 * t ** 3 - 1.70158 * t * t
};

export function ease(name: unknown, t: number): number {
  const m = /^(in_out|in|out)_(\w+)$/.exec(String(name ?? "linear"));
  const f = m && EASE[m[2]!];
  if (!m || !f) return t;
  if (m[1] === "in") return f(t);
  if (m[1] === "out") return 1 - f(1 - t);
  return t < 0.5 ? f(2 * t) / 2 : 1 - f(2 - 2 * t) / 2;
}

/** Interpolates numbers and arrays; "100%" style strings keep their unit. */
function mix(from: any, to: any, k: number): any {
  if (Array.isArray(from)) return from.map((v, i) => mix(v, (to as any[])?.[i] ?? v, k));
  if (typeof from === "number" && typeof to === "number") return from + (to - from) * k;
  const a = /^(-?[\d.]+)(\D*)$/.exec(String(from));
  const b = /^(-?[\d.]+)(\D*)$/.exec(String(to));
  if (a && b) {
    const value = Number(a[1]) + (Number(b[1]) - Number(a[1])) * k;
    return `${value}${a[2] || b[2]}`;
  }
  return k < 1 ? from : to;
}

export interface Chain { steps: Json[]; loopAt: number }

/** Property values a chain produces at `time` seconds. */
export function sample(chain: Chain, time: number): Json {
  const out: Json = {};
  const seconds = (s: Json) =>
    s["anim_type"] === "flip_book" || s["anim_type"] === "aseprite_flip_book"
      ? Infinity
      : Math.max(0.001, Number(s["duration"] ?? 0));
  const head = chain.steps.slice(0, Math.max(0, chain.loopAt)).reduce((a, s) => a + seconds(s), 0);
  const total = chain.steps.reduce((a, s) => a + seconds(s), 0);
  let t = time;
  if (chain.loopAt >= 0 && t >= total && total > head) t = head + ((t - head) % (total - head));

  for (const step of chain.steps) {
    const length = seconds(step);
    const type = String(step["anim_type"]);
    if (type === "flip_book") {
      const frames = Math.max(1, Number(step["frame_count"] ?? 1));
      const raw = Math.floor(t * Number(step["fps"] ?? 1));
      let frame = raw % frames;
      if (step["reversible"] && frames > 1) {
        const cycle = raw % (frames * 2 - 2);
        frame = cycle < frames ? cycle : frames * 2 - 2 - cycle;
      }
      const [u = 0, v = 0] = step["initial_uv"] ?? [];
      out["uv"] = [u, v + frame * Number(step["frame_step"] ?? 0)];
      break;
    }
    const done = t >= length;
    if (type !== "wait" && step["from"] !== undefined) {
      out[type] = mix(step["from"], step["to"], done ? 1 : ease(step["easing"], t / length));
    }
    if (!done) break;
    t -= length;
  }
  return out;
}
