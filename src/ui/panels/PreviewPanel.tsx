import { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { Container } from "../../core/di/Container";
import { ProjectService } from "../../core/services/ProjectService";
import { textureKey } from "../../core/services/TextureService";
import { JsonUiExporter } from "../../core/io/JsonUiExporter";
import { stripComments } from "../../core/io/applyJson";
import { Control, Json, Library, addFile, resolve } from "../../core/preview/resolve";
import { VANILLA, lang, loadVanilla, vanillaSlice } from "../../core/preview/vanilla";
import { fontFamily, measureText, runs, textScale } from "../../core/preview/text";
import { useProjectStore } from "../../state/projectStore";
import { useJsonDraft } from "../../state/jsonDraft";
import { useJsonSelection } from "../../state/jsonSelection";
import { annotate, at, shift } from "../../core/json/doc";
import { readWorkspace, editDoc, otherFiles, step } from "../../core/json/workspace";
import { Menu, MenuItem } from "../Menu";
import { entryOf } from "../../core/io/rawJson";
import { findTexture } from "../canvas/textureDrop";
import { missingUrl } from "../canvas/missingTexture";
import { useTextureList } from "../../hooks/useTextureList";
import { createContext, useContext } from "react";
import { sample } from "../../core/preview/animate";
import { PageActive, useLive } from "../../hooks/useLive";
import { useRepaint } from "../../hooks/useRepaint";
import { ninesliceResize } from "../canvas/nineslice";

interface Box { w: number; h: number }

/** "100% - 4px", "50%c", 12 ... into UI units. */
function length(value: any, parent: number, content: number, fallback: number): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string" || value === "default" || value === "fill") return fallback;
  const parts = value.replace(/\s/g, "").match(/[+-]?[\d.]+(%c|%cm|%sm|%|px)?/g) ?? [];
  return parts.reduce((sum, part) => {
    const n = parseFloat(part);
    if (/%(c|cm|sm)$/.test(part)) return sum + (n / 100) * content;
    return sum + (part.endsWith("%") ? (n / 100) * parent : n);
  }, 0);
}

/** Applies min_size and max_size. */
function bounded(p: Json, box: Box, parent: Box): Box {
  const at = (key: string, i: number, size: number, outer: number) =>
    Array.isArray(p[key]) ? length(p[key][i], outer, size, size) : size;
  return {
    w: Math.max(at("min_size", 0, 0, parent.w), Math.min(box.w, at("max_size", 0, box.w, parent.w))),
    h: Math.max(at("min_size", 1, 0, parent.h), Math.min(box.h, at("max_size", 1, box.h, parent.h)))
  };
}

function measure(c: Control, parent: Box): Box {
  return bounded(c.props, natural(c, parent), parent);
}

function columnsOf(p: Json, width: number, cell: number, count: number): number {
  const fixed = Number(p["grid_dimensions"]?.[0]);
  const flexible = p["grid_dynamic"] || p["grid_rescaling_type"] === "horizontal" || !(fixed > 0);
  return Math.max(1, flexible ? Math.min(count, Math.floor(width / (cell || 1))) : fixed);
}

function gridSlot(p: Json, child: Json, index: number, width: number, cell: Box, count: number): [number, number] {
  const at = child["grid_position"];
  if (Array.isArray(at)) return [Number(at[0]), Number(at[1])];
  const columns = columnsOf(p, width, cell.w, count);
  if (p["grid_fill_direction"] !== "vertical") return [index % columns, Math.floor(index / columns)];
  const rows = Math.max(1, Number(p["grid_dimensions"]?.[1]) || Math.ceil(count / columns));
  return [Math.floor(index / rows), index % rows];
}

function natural(c: Control, parent: Box): Box {
  const size = c.props["size"] ?? ["100%", "100%"];
  const [rw, rh] = Array.isArray(size) ? size : [size, size];
  if (c.props["type"] === "label") {
    const own = measureText(c.props, parent.w);
    const w = length(rw, parent.w, own.w, own.w);
    const h = measureText(c.props, w).h;
    return { w, h: length(rh, parent.h, h, h) };
  }
  const guess = { w: length(rw, parent.w, 0, parent.w), h: length(rh, parent.h, 0, parent.h) };
  const kids = c.children.map(k => measure(k, guess));
  if (c.props["type"] === "grid") {
    const width = length(rw, parent.w, parent.w, parent.w);
    const cells = c.children.map((k, i) => gridSlot(c.props, k.props, i, width, kids[i]!, kids.length));
    const span = (axis: 0 | 1, side: "w" | "h") => kids.reduce((acc, k, i) => Math.max(acc, (cells[i]![axis] + 1) * k[side]), 0);
    return { w: length(rw, parent.w, span(0, "w"), parent.w), h: length(rh, parent.h, span(1, "h"), parent.h) };
  }
  const stack = c.props["type"] === "stack_panel";
  const vertical = c.props["orientation"] !== "horizontal";
  const total = (axis: "w" | "h", sum: boolean) =>
    kids.reduce((acc, k) => (sum ? acc + k[axis] : Math.max(acc, k[axis])), 0);
  return {
    w: length(rw, parent.w, total("w", stack && !vertical), parent.w),
    h: length(rh, parent.h, total("h", stack && vertical), parent.h)
  };
}

/** null = never played: draw the static values. */
const Clock = createContext<number | null>(null);

/** Set on the canvas: tapping selects, dragging moves. */
const Editing = createContext<{ scale: number } | null>(null);

/** Properties with the running animations applied. */
function live(control: Control, time: number | null): Json {
  if (time === null) return control.props;
  return control.anims.reduce((props, chain) => {
    const now = sample(chain, time);
    if (now["clip"] !== undefined) now["clip_ratio"] = now["clip"];
    return { ...props, ...now };
  }, control.props);
}

const animated = (c: Control): boolean => c.anims.length > 0 || c.children.some(animated);

/** True inside a scroll_view, where the clipping view port should scroll. */
const Scrolling = createContext(false);

const clips = (c: Control): boolean => Boolean(c.props["clips_children"]) || c.children.some(clips);

/** Layers add up from parent to child, as in the game. */
const Depth = createContext(0);

const ANCHOR = (a: string): [number, number] => [
  a.includes("left") ? 0 : a.includes("right") ? 1 : 0.5,
  a.startsWith("top") ? 0 : a.startsWith("bottom") ? 1 : 0.5
];

/** clip_ratio is the hidden share; clip_direction names the side that stays. */
function clipPath(p: Json): string | undefined {
  const r = Number(p["clip_ratio"] ?? 0) * 100;
  if (!(r > 0)) return undefined;
  const side = String(p["clip_direction"] ?? "left");
  if (side === "right") return `inset(0 0 0 ${r}%)`;
  if (side === "up") return `inset(0 0 ${r}% 0)`;
  if (side === "down") return `inset(${r}% 0 0 0)`;
  if (side === "center") return `inset(0 ${r / 2}%)`;
  return `inset(0 ${r}% 0 0)`;
}

/** Multiplies the drawn pixels by a colour, keeping their transparency. */
function applyTint(canvas: HTMLCanvasElement, tint: string) {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext("2d")!.drawImage(canvas, 0, 0);
  const ctx = canvas.getContext("2d")!;
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(copy, 0, 0);
  ctx.globalCompositeOperation = "source-over";
}

function Texture({ z, path, box, slice, uv, uvSize, tint, tiled, clip, gray, keepRatio }: { z: number; keepRatio?: boolean; path: string; box: Box; slice: any; uv?: number[]; uvSize?: number[]; tint?: string; tiled?: boolean; clip?: string; gray?: boolean }) {
  // Shown as an <img>: browsers drop canvas pixels in the background, not decoded images.
  const [shown, setShown] = useState<{ url: string; fit: "contain" | "fill" } | null>(null);
  const repaint = useRepaint();
  const textures = useTextureList();
  useEffect(() => {
    let dead = false;
    const own = findTexture(textures, path);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = async () => {
      const side = own ? workspaceSlice(path) : await vanillaSlice(path);
      if (dead) return;
      const canvas = document.createElement("canvas");
      const raw = slice ?? side?.["nineslice_size"] ?? own?.nineSlice ?? 0;
      const s: number[] = Array.isArray(raw) ? raw : [raw, raw, raw, raw];
      const [l = 0, t = 0, r = l, b = t] = s;
      const sliced = l + t + r + b > 0;
      const base = side?.["base_size"] ?? own?.baseSize ?? [img.naturalWidth, img.naturalHeight];
      const [bw, bh] = Array.isArray(base) ? base : [base, base];
      const w = Math.max(1, Math.round(box.w));
      const h = Math.max(1, Math.round(box.h));
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      canvas.width = sliced ? w : img.naturalWidth;
      canvas.height = sliced ? h : img.naturalHeight;
      ctx.imageSmoothingEnabled = false;
      // Like the game: a plain image keeps its aspect unless keep_ratio is false; nine sliced ones stretch.
      const fit = keepRatio && !sliced && !tiled ? "contain" as const : "fill" as const;
      const done = () => {
        if (tint && tint !== "rgb(255,255,255)") applyTint(canvas, tint);
        setShown({ url: canvas.toDataURL(), fit });
      };
      if (!sliced && tiled) {
        canvas.width = w;
        canvas.height = h;
        ctx.fillStyle = ctx.createPattern(img, "repeat")!;
        ctx.fillRect(0, 0, w, h);
        return done();
      }
      if (!sliced && uvSize) {
        canvas.width = uvSize[0]!;
        canvas.height = uvSize[1]!;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, uv?.[0] ?? 0, uv?.[1] ?? 0, uvSize[0]!, uvSize[1]!, 0, 0, uvSize[0]!, uvSize[1]!);
        return done();
      }
      if (!sliced) {
        ctx.drawImage(img, 0, 0);
        return done();
      }
      const source = document.createElement("canvas");
      source.width = bw;
      source.height = bh;
      const sctx = source.getContext("2d")!;
      sctx.imageSmoothingEnabled = false;
      sctx.drawImage(img, 0, 0, bw, bh);
      const pixels = sctx.getImageData(0, 0, bw, bh).data;
      ctx.putImageData(new ImageData(ninesliceResize({ nineslice_size: [l, t, r, b], base_size: [bw, bh] }, pixels, w, h), w, h), 0, 0);
      done();
    };
    const sources = own ? [own.url] : [`${VANILLA}${path}.png`, `${VANILLA}${path}.jpg`];
    let next = 0;
    img.onerror = () => {
      if (dead) return;
      const source = sources[++next];
      if (source) img.src = source;
      else setShown({ url: missingUrl(), fit: "fill" });
    };
    img.src = sources[0]!;
    return () => {
      dead = true;
    };
  }, [path, box.w, box.h, String(slice), String(uv), String(uvSize), tint, tiled, keepRatio, repaint, textures]);
  return shown && <img src={shown.url} alt="" draggable={false} style={{ objectFit: shown.fit, pointerEvents: "none", zIndex: z, position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering: "pixelated", clipPath: clip, filter: gray ? "grayscale(1)" : undefined }} />;
}

function workspaceSlice(path: string): any {
  const key = textureKey(path) + ".json";
  const found = Object.entries(readWorkspace().files).find(([name]) => name.toLowerCase().endsWith(key));
  if (!found) return null;
  try {
    return JSON.parse(found[1]);
  } catch {
    return null;
  }
}

/** Which named children of a button or toggle are hidden in its current state. */
function stateHidden(p: Json, hover: boolean, pressed: boolean, checked: boolean): Set<string> {
  const toggle = p["type"] === "toggle" || p["type"] === "dropdown";
  if (!toggle && p["type"] !== "button") return new Set();
  const keys = toggle
    ? ["unchecked_control", "checked_control", "unchecked_hover_control", "checked_hover_control",
       "unchecked_locked_control", "checked_locked_control", "unchecked_locked_hover_control", "checked_locked_hover_control"]
    : ["default_control", "hover_control", "pressed_control", "locked_control"];
  const side = checked ? "checked" : "unchecked";
  const locked = p["enabled"] === false;
  const wanted = toggle
    ? [locked && p[`${side}_locked_control`], (hover || pressed) && p[`${side}_hover_control`], p[`${side}_control`]]
    : [locked && p["locked_control"], pressed && p["pressed_control"], (hover || pressed) && p["hover_control"], p["default_control"]];
  const shown = wanted.find(Boolean);
  return new Set(keys.map(k => String(p[k] ?? "")).filter(name => name && name !== shown));
}

function View({ control, box, x, y }: { control: Control; box: Box; x: number; y: number }) {
  const time = useContext(Clock);
  const above = useContext(Depth);
  const inScroll = useContext(Scrolling);
  const editing = useContext(Editing);
  const selected = useJsonSelection(s => s.path);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const start = useRef<[number, number] | null>(null);
  const path = control.path;
  const isSelected = Boolean(editing && path && selected && selected.join("/") === path.join("/"));
  const p = live(control, time);
  const [hover, setHover] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [checked, setChecked] = useState(Boolean(control.props["toggle_default_state"]));
  const toggles = p["type"] === "toggle" || p["type"] === "dropdown";
  const slider = p["type"] === "slider";
  const clickable = p["type"] === "button" || toggles || slider;
  const [amount, setAmount] = useState(Number(control.props["slider_default_value"] ?? 0.5));
  const hidden = stateHidden(p, hover, pressed, checked);
  if (p["type"] === "dropdown" && !checked) hidden.add(String(p["dropdown_content_control"] ?? ""));
  if (slider) {
    const idle = [p["background_control"], p["progress_control"]];
    const active = [p["background_hover_control"], p["progress_hover_control"]];
    for (const name of hover || pressed ? idle : active) if (name) hidden.add(String(name));
    const unused = hover || pressed ? p["default_control"] : p["hover_control"];
    if (unused && p["default_control"] !== p["hover_control"]) hidden.add(String(unused));
  }
  const slide = (e: ReactPointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const upright = p["slider_direction"] === "vertical";
    const raw = upright ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width;
    const steps = Number(p["slider_steps"] ?? 0);
    const value = Math.min(1, Math.max(0, raw));
    setAmount(steps > 1 ? Math.round(value * (steps - 1)) / (steps - 1) : value);
  };
  const inside = (e: ReactMouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  const events = clickable && p["enabled"] !== false ? {
    onPointerEnter: (e: ReactPointerEvent) => { if (e.pointerType === "mouse") setHover(true); },
    onPointerLeave: () => { setHover(false); setPressed(false); },
    onPointerDown: (e: ReactPointerEvent) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setPressed(true);
      if (slider) slide(e);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      if (slider) slide(e);
      else setPressed(inside(e));
    },
    onPointerUp: (e: ReactPointerEvent) => {
      setPressed(false);
      if (!inside(e)) setHover(false);
    },
    onPointerCancel: () => setPressed(false),
    onLostPointerCapture: () => setPressed(false),
    onClick: (e: ReactMouseEvent) => {
      e.stopPropagation();
      if (toggles && inside(e)) setChecked(v => !v);
    }
  } : {};
  if (p["visible"] === false) return null;
  const move = editing && path ? {
    onPointerDown: (e: ReactPointerEvent) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = [e.clientX, e.clientY];
      useJsonSelection.setState({ path });
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (!start.current) return;
      const next: [number, number] = [(e.clientX - start.current[0]) / editing.scale, (e.clientY - start.current[1]) / editing.scale];
      // A few pixels of wobble is a tap, not a drag.
      if (drag || Math.hypot(...next) > 3) setDrag(next);
    },
    onPointerCancel: () => { start.current = null; setDrag(null); },
    onPointerUp: () => {
      start.current = null;
      if (!drag) return;
      setDrag(null);
      editDoc(d => {
        const body = at(d, path);
        if (!body || (body.offset !== undefined && !Array.isArray(body.offset))) return;
        body.offset = [shift(body.offset?.[0], drag[0]), shift(body.offset?.[1], drag[1])];
      });
    }
  } : null;
  const style: CSSProperties = {
    position: "absolute", left: x, top: y, width: box.w, height: box.h,
    // Only a faded element needs its own stacking group; otherwise layers compare across the whole screen.
    zIndex: Number(p["alpha"] ?? 1) < 1 ? above + Number(p["layer"] ?? 0) : "auto", opacity: Number(p["alpha"] ?? 1),
    overflow: p["clips_children"] ? "hidden" : "visible", clipPath: p["type"] === "image" ? undefined : clipPath(p),
    cursor: clickable ? "pointer" : undefined, touchAction: slider ? "none" : undefined, userSelect: "none", WebkitUserSelect: "none"
  };
  // The view port scrolls; a scroll_view without one scrolls itself.
  // Like the game, a scroll_view only scrolls when its parts are wired up.
  const scrollView = p["type"] === "scroll_view" && Boolean(p["scroll_content"] && p["scroll_view_port"]);
  if (scrollView && !control.children.some(clips)) Object.assign(style, { overflowX: "hidden", overflowY: "auto" });
  if (inScroll && p["clips_children"]) Object.assign(style, { overflow: undefined, overflowX: "hidden", overflowY: "auto" });
  const stack = p["type"] === "stack_panel";
  const vertical = p["orientation"] !== "horizontal";
  const kids = control.children.map(k => ({ ...k, props: live(k, time) }));
  const sizes = kids.map(k => measure(k, box));
  if (stack) {
    // "fill" children share whatever the others leave.
    const axis = vertical ? "h" : "w";
    const isFill = (k: Control) => k.props["size"]?.[vertical ? 1 : 0] === "fill";
    const used = sizes.reduce((s, b, i) => s + (isFill(control.children[i]!) ? 0 : b[axis]), 0);
    const count = control.children.filter(isFill).length;
    control.children.forEach((k, i) => {
      if (isFill(k)) sizes[i]![axis] = Math.max(0, (box[axis] - used) / count);
    });
  }
  let cursor = 0;
  const color = Array.isArray(p["color"]) ? `rgb(${p["color"].slice(0, 3).map((n: number) => n * 255).join(",")})` : "#fff";
  return (
    <Depth.Provider value={above + Number(p["layer"] ?? 0)}>
    <Scrolling.Provider value={inScroll || scrollView}>
    <div style={{ ...style, ...(drag ? { transform: `translate(${drag[0]}px, ${drag[1]}px)` } : {}), ...(isSelected ? { outline: "1px solid #5a8cff" } : {}) }} title={control.name} {...(move ?? events)}>
      {p["type"] === "image" && typeof p["texture"] === "string" && !p["texture"].startsWith("#") && <Texture z={above + Number(p["layer"] ?? 0)} path={p["texture"]} box={box} slice={p["nineslice_size"]} uv={p["uv"]} uvSize={p["uv_size"]}
        tint={Array.isArray(p["color"]) ? color : undefined} tiled={Boolean(p["tiled"])} keepRatio={p["keep_ratio"] !== false} clip={clipPath(p)} gray={Boolean(p["grayscale"])} />}
      {p["type"] === "label" && (
        <div className="mc-font" style={{
          position: "relative", zIndex: above + Number(p["layer"] ?? 0),
          color, fontSize: 10 * textScale(p), lineHeight: `${10 * textScale(p)}px`, whiteSpace: "pre-wrap",
          textAlign: p["text_alignment"] ?? "left", textShadow: p["shadow"] ? `${textScale(p)}px ${textScale(p)}px 0 rgba(0,0,0,0.6)` : undefined,
          fontFamily: fontFamily(p)
        }}>{runs(String(p["text"] ?? "")).map((r, i) => (
          <span key={i} style={{ color: r.color, fontWeight: r.bold ? "bold" : undefined, fontStyle: r.italic ? "italic" : undefined }}>{r.text.split(/(\u2605+)/).map((part, j) =>
            part.startsWith("\u2605") ? <span key={j} style={{ fontSize: "0.6em" }}>{part}</span> : part)}</span>
        ))}</div>
      )}
      {p["type"] === "custom" && p["renderer"] && (
        <div style={{ position: "absolute", inset: 0, zIndex: above + Number(p["layer"] ?? 0), outline: "1px dashed #aaa", color: "#ddd", fontSize: 6, overflow: "hidden" }}>{String(p["renderer"])}</div>
      )}
      {control.children.map((child, i) => {
        if (hidden.has(child.name)) return null;
        const size = sizes[i]!;
        const moved = kids[i]!.props;
        const offset = Array.isArray(moved["offset"]) ? moved["offset"] : [0, 0];
        const [fx, fy] = ANCHOR(child.props["anchor_from"] ?? "center");
        const [tx, ty] = ANCHOR(child.props["anchor_to"] ?? "center");
        let cx = box.w * fx - size.w * tx + length(offset[0], box.w, 0, 0);
        let cy = box.h * fy - size.h * ty + length(offset[1], box.h, 0, 0);
        if (p["type"] === "grid") {
          const [column, row] = gridSlot(p, moved, i, box.w, size, control.children.length);
          cx = column * size.w;
          cy = row * size.h;
        }
        let shown = child;
        if (slider) {
          const upright = p["slider_direction"] === "vertical";
          if (child.props["type"] === "slider_box") {
            if (upright) cy = (box.h - size.h) * (1 - amount);
            else cx = (box.w - size.w) * amount;
          }
          if (child.name === p["progress_control"] || child.name === p["progress_hover_control"]) {
            shown = { ...child, props: { ...child.props, clip_ratio: 1 - amount, clip_direction: upright ? "up" : "left" } };
          }
        }
        if (stack) {
          if (vertical) { cy = cursor; cursor += size.h; }
          else { cx = cursor; cursor += size.w; }
        }
        return <View key={i} control={shown} box={size} x={cx} y={cy} />;
      })}
    </div>
    </Scrolling.Provider>
    </Depth.Provider>
  );
}

export function PreviewPanel({ editable = false, extra = [] }: { editable?: boolean; extra?: MenuItem[] }) {
  const version = useLive(useProjectStore(s => s.version));
  const draft = useLive(useJsonDraft(s => s.text));
  const stamp = useLive(useJsonDraft(s => s.stamp));
  const visible = useContext(PageActive);
  const [vanilla, setVanilla] = useState<{ lib: Library; globals: Json } | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState("");
  const [scale, setScale] = useState(1);
  const [time, setTime] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const elapsed = useRef(0);
  const [run, setRun] = useState(0);
  const [, setFontsReady] = useState(false);
  useRepaint();
  useEffect(() => {
    Promise.all([document.fonts.load("10px Minecraft"), document.fonts.load("10px MinecraftTen")])
      .then(() => setFontsReady(true), () => undefined);
  }, []);

  // The official files load by themselves; try again when the connection returns.
  useEffect(() => {
    const load = () => loadVanilla().then(v => { setVanilla(v); setError(""); }, e => setError(e.message));
    void load();
    window.addEventListener("online", load);
    return () => window.removeEventListener("online", load);
  }, []);

  const result = useMemo(() => {
    const warnings = new Set<string>();
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    if (!project.hasProject()) return null;
    try {
      const text = draft || new JsonUiExporter().export(project.getMeta().namespace, project.getRoot()).text;
      const file = JSON.parse(stripComments(text)) as Json;
      const ns = String(file["namespace"]);
      const lib: Library = new Map(vanilla?.lib);
      // Other files of the project can be inherited from.
      for (const [, other] of otherFiles()) {
        try { addFile(lib, JSON.parse(stripComments(other))); } catch { /* an unfinished file is skipped */ }
      }
      addFile(lib, editable ? annotate(file) : file);
      // Global variables act as defaults for every control.
      for (const [id, def] of lib) {
        if (id.startsWith(`${ns}.`) && vanilla) {
          const globals = Object.fromEntries(Object.entries(vanilla.globals).map(([k, v]) => [`${k}|default`, v]));
          lib.set(id, { ...globals, ...def });
        }
      }
      const ids = [...lib.keys()].filter(id => id.startsWith(`${ns}.`));
      const id = ids.includes(picked) ? picked : ids.find(i => i === `${ns}.${entryOf(file, project.getRoot().name)}`) ?? ids[0] ?? "";
      const tree = resolve(lib, id, warnings);
      const translate = (c: Control) => {
        const text = c.props["text"];
        if (typeof text === "string" && c.props["localize"] !== false && lang.has(text)) c.props["text"] = lang.get(text);
        c.children.forEach(translate);
      };
      if (tree) translate(tree);
      return { ids, id, tree, warnings: [...warnings], error: "" };
    } catch (err) {
      return { ids: [], id: "", tree: null, warnings: [], error: String(err) };
    }
  }, [version, draft, stamp, vanilla, picked, editable]);

  const moving = Boolean(result?.tree && animated(result.tree));
  // A different control or a restart begins from zero again.
  useEffect(() => {
    elapsed.current = 0;
    setTime(playing ? 0 : null);
  }, [run, result?.id, draft, version]);

  useEffect(() => {
    if (!visible || !playing || !moving) return;
    let frame = 0;
    const start = performance.now() - elapsed.current * 1000;
    let last = 0;
    const tick = (now: number) => {
      // 30 fps is enough for a preview and easier on a phone.
      if (now - last > 32) {
        last = now;
        elapsed.current = Math.max(0, (now - start) / 1000);
        setTime(elapsed.current);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [visible, playing, moving, run, result?.id, draft, version]);

  // Same screen as the canvas, so the ratio picker applies here too.
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  const [sw, sh] = (project.hasProject() && (project.getRoot().properties["size"] as [number, number])) || [384, 216];
  const screen = { w: sw, h: sh };
  const stage = useMemo(() => {
    if (!result?.tree) return null;
    const size = measure(result.tree, screen);
    return <View control={result.tree} box={size} x={(screen.w - size.w) / 2} y={(screen.h - size.h) / 2} />;
  }, [result, sw, sh]);
  const editing = useMemo(() => (editable ? { scale } : null), [editable, scale]);
  return (
    <div className={"jf-panel jf-preview" + (editable ? " jf-preview--edit" : "")}>
      <div className="jf-bar">
        <select className="jf-input" value={result?.id ?? ""} onChange={e => setPicked(e.target.value)}>
          {result?.ids.map(id => <option key={id}>{id}</option>)}
        </select>
        <button type="button" className="jf-btn jf-btn--ghost" disabled={!moving} onClick={() => setPlaying(v => !v)}
          aria-label={playing ? "Jeda animasi" : "Putar animasi"} title={playing ? "Jeda animasi" : "Putar animasi"}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
            {playing ? <path d="M3 2h3v10H3zM8 2h3v10H8z" /> : <path d="M3 1.5v11L12 7z" />}
          </svg>
        </button>
        {editable && (
          <>
            <button type="button" className="jf-btn jf-btn--ghost" aria-label="Urungkan" onClick={() => step("undo")}>↶</button>
            <button type="button" className="jf-btn jf-btn--ghost" aria-label="Ulangi" onClick={() => step("redo")}>↷</button>
          </>
        )}
        <Menu items={[
          { label: `Perbesar (${scale}x)`, disabled: scale >= 3, run: () => setScale(v => v + 0.5) },
          { label: `Perkecil (${scale}x)`, disabled: scale <= 0.5, run: () => setScale(v => v - 0.5) },
          { label: "Ulang animasi", disabled: !moving, run: () => setRun(n => n + 1) },
          ...extra
        ]} />
      </div>
      {(error || result?.error) && <div className="jf-json-preview__error">{error || result?.error}</div>}
      <div className="jf-preview__stage">
        <div style={{ position: "relative", isolation: "isolate", width: screen.w * scale, height: screen.h * scale }}>
          <div style={{ position: "relative", width: screen.w, height: screen.h, transform: `scale(${scale})`, transformOrigin: "0 0", background: "#3a3d42" }}>
            <Editing.Provider value={editing}>
            <Clock.Provider value={time}>
            {stage}
            </Clock.Provider>
            </Editing.Provider>
          </div>
        </div>
      </div>
      {result?.warnings.slice(0, 5).map(w => <div key={w} className="jf-panel__hint">{w}</div>)}
    </div>
  );
}
