/** Pure operations on a parsed JSON UI file. A path walks keys and array indexes. */
export type Json = Record<string, any>;
export type Path = Array<string | number>;

export const at = (data: any, path: Path): any => path.reduce((o, k) => o?.[k], data);

export interface Entry { path: Path; key: string; type: string; depth: number }

const typeOf = (key: string, body: any): string =>
  String(body?.type ?? (key.includes("@") ? "@" + key.split("@")[1] : ""));

/** Every top level definition with its inline controls, in file order. */
export function entries(data: Json): Entry[] {
  const out: Entry[] = [];
  const walk = (body: any, path: Path, key: string, depth: number) => {
    out.push({ path, key, type: typeOf(key, body), depth });
    if (!Array.isArray(body?.controls)) return;
    body.controls.forEach((item: Json, i: number) => {
      for (const [name, child] of Object.entries(item ?? {})) walk(child, [...path, "controls", i, name], name, depth + 1);
    });
  };
  for (const [key, body] of Object.entries(data)) {
    if (key !== "namespace" && body && typeof body === "object" && !Array.isArray(body)) walk(body, [key], key, 0);
  }
  return out;
}

/** Copy of the file with __path on every definition, so drawn controls can be traced back. */
export function annotate(data: Json): Json {
  const copy = JSON.parse(JSON.stringify(data)) as Json;
  for (const entry of entries(copy)) {
    const body = at(copy, entry.path);
    if (body && typeof body === "object") body.__path = entry.path;
  }
  return copy;
}

/** Renaming keeps the position of the key among its siblings. */
function renameKey(obj: Json, from: string, to: string): void {
  const copy = Object.entries(obj);
  for (const [k] of copy) delete obj[k];
  for (const [k, v] of copy) obj[k === from ? to : k] = v;
}

export function rename(data: Json, path: Path, name: string): Path {
  const key = String(path[path.length - 1]);
  const base = key.split("@")[1];
  const next = name.includes("@") || !base ? name : `${name}@${base}`;
  const owner = at(data, path.slice(0, -1));
  if (!next || next === key) return path;
  if (next in owner) throw new Error(`Nama "${next}" sudah dipakai.`);
  renameKey(owner, key, next);
  return [...path.slice(0, -1), next];
}

/** Siblings live in a "controls" array, or as keys of the file itself. */
const inArray = (path: Path) => path.length > 2 && path[path.length - 3] === "controls";

export function remove(data: Json, path: Path): void {
  if (inArray(path)) at(data, path.slice(0, -2)).splice(path[path.length - 2] as number, 1);
  else delete at(data, path.slice(0, -1))[path[path.length - 1]!];
}

function freeName(taken: Set<string>, base: string): string {
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
  return name;
}

const names = (list: Json[]) => new Set(list.flatMap(o => Object.keys(o).map(k => k.split("@")[0]!)));

export function addChild(data: Json, parent: Path | null, type: string): Path {
  const body: Json = { type };
  if (type === "label") body.text = "Teks";
  else body.size = [60, 30];
  if (type === "image") body.texture = "textures/ui/dialog_background_opaque";
  if (!parent) {
    const name = freeName(new Set(Object.keys(data).map(k => k.split("@")[0]!)), type);
    data[name] = body;
    return [name];
  }
  const owner = at(data, parent);
  owner.controls ??= [];
  if (!Array.isArray(owner.controls)) throw new Error('"controls" bukan daftar, ubah lewat tab JSON.');
  const name = freeName(names(owner.controls), type);
  owner.controls.push({ [name]: body });
  return [...parent, "controls", owner.controls.length - 1, name];
}

export function duplicate(data: Json, path: Path): Path {
  const key = String(path[path.length - 1]);
  const [name, base] = key.split("@");
  const copy = JSON.parse(JSON.stringify(at(data, path)));
  const withBase = (n: string) => (base ? `${n}@${base}` : n);
  if (!inArray(path)) {
    const next = withBase(freeName(new Set(Object.keys(data).map(k => k.split("@")[0]!)), name!));
    data[next] = copy;
    return [next];
  }
  const list = at(data, path.slice(0, -2));
  const next = withBase(freeName(names(list), name!));
  const index = (path[path.length - 2] as number) + 1;
  list.splice(index, 0, { [next]: copy });
  return [...path.slice(0, -2), index, next];
}

export function move(data: Json, path: Path, step: number): Path {
  if (!inArray(path)) return path;
  const list = at(data, path.slice(0, -2));
  const from = path[path.length - 2] as number;
  const to = from + step;
  if (to < 0 || to >= list.length) return path;
  [list[from], list[to]] = [list[to], list[from]];
  return [...path.slice(0, -2), to, path[path.length - 1]!];
}

/** Adds a drag distance to one offset axis, keeping units such as "50%". */
export function shift(value: unknown, delta: number): number | string {
  const d = Math.round(delta);
  if (value === undefined || typeof value === "number") return Number(value ?? 0) + d;
  return d === 0 ? String(value) : `${value} ${d < 0 ? "-" : "+"} ${Math.abs(d)}px`;
}
