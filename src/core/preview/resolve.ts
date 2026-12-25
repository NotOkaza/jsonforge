import { GLOBAL_SAMPLE, sampleItems } from "./samples";
export type Json = Record<string, any>;
export type Library = Map<string, Json>; // "namespace.name" -> definition
import type { Chain } from "./animate";

export interface Control {
  name: string; props: Json; children: Control[]; anims: Chain[];
  /** Values and "view" rules that read another control, settled after the tree exists. */
  bag?: Json; rules?: Json[];
  /** Where the definition sits in the edited file. */
  path?: Array<string | number>;
}

export function addFile(lib: Library, file: Json): void {
  const ns = file["namespace"];
  if (typeof ns !== "string") return;
  for (const [key, def] of Object.entries(file)) {
    if (key === "namespace" || !def || typeof def !== "object") continue;
    const [name, base] = key.split("@");
    const id = `${ns}.${name}`;
    const old = lib.get(id);
    // A file that only modifies a screen patches it instead of replacing it.
    if (old && (def as Json)["modifications"]) lib.set(id, { ...old, __mods: (def as Json)["modifications"] });
    else lib.set(id, { ...(def as Json), __ns: ns, __base: base });
  }
}

/** Value of an expression such as "(not $x)" or "($a + 'b')". undefined = cannot tell. */
export function evaluate(input: any, vars: Json, bag: Json = {}, seen = 0): any {
  if (Array.isArray(input)) return input.map(v => evaluate(v, vars, bag, seen));
  if (typeof input !== "string" || seen > 12) return input;
  if (/^\$[\w|]+$/.test(input)) return input in vars ? evaluate(vars[input], vars, bag, seen + 1) : undefined;
  if (/^#\w+$/.test(input)) return input in bag ? bag[input] : input;
  if (!input.startsWith("(")) return input;
  const tokens = input.match(/'[^']*'|[$#]\w+|-?\d+(\.\d+)?|>=|<=|[()+\-*/=<>]|\w+/g) ?? [];
  let i = 0;
  let unknown = false;
  const atom = (): any => {
    const t = tokens[i++] ?? "";
    if (t === "(") { const v = expr(); i++; return v; }
    if (t === "not") return !atom();
    if (t.startsWith("'")) return t.slice(1, -1);
    if (t === "true" || t === "false") return t === "true";
    if (/^-?\d/.test(t)) return Number(t);
    if (t.startsWith("$") || t.startsWith("#")) {
      const v = t.startsWith("$") ? evaluate(t, vars, bag, seen + 1) : bag[t];
      if (v === undefined) unknown = true;
      return v;
    }
    unknown = true;
    return undefined;
  };
  const expr = (): any => {
    let left = atom();
    while (i < tokens.length && tokens[i] !== ")") {
      const op = tokens[i++];
      const right = atom();
      if (op === "and") left = Boolean(left && right);
      else if (op === "or") left = Boolean(left || right);
      else if (op === "=") left = left === right;
      else if (op === ">") left = left > right;
      else if (op === "<") left = left < right;
      else if (op === ">=") left = left >= right;
      else if (op === "<=") left = left <= right;
      else if (op === "+") left = left + right;
      else if (op === "*") left = left * right;
      else if (op === "/") left = left / right;
      else if (op === "-") left = typeof left === "string" ? left.split(String(right)).join("") : left - right;
      else unknown = true;
    }
    return left;
  };
  const result = expr();
  return unknown ? undefined : result;
}

const hasScroll = (c: Control): boolean => c.props["type"] === "scroll_view" || c.children.some(hasScroll);

const texts = (c: Control): string[] =>
  [...(c.props["type"] === "label" ? [String(c.props["text"])] : []), ...c.children.flatMap(texts)];

/** Vanilla scrolling panels carry one scroll view per input mode; the game shows only one of them. */
function singleScroll(children: Control[]): Control[] {
  const seen = new Set<string>();
  return children.filter(c => {
    if (!hasScroll(c)) return true;
    const content = texts(c);
    if (!content.length) return true;
    const key = JSON.stringify([content, c.props["size"], c.props["offset"], c.props["anchor_from"], c.props["anchor_to"]]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function resolve(lib: Library, id: string, warnings: Set<string>): Control | null {
  let budget = 5000;

  /** Flattens the "@" chain: the base first, the extending control wins. */
  const flatten = (def: Json, ns: string, vars: Json, depth: number): Json => {
    let ref: string | undefined = def["__base"];
    if (!ref) return def;
    if (ref.startsWith("$")) ref = evaluate(ref, { ...def, ...vars });
    if (!ref) return def;
    const [a, b] = String(ref).split(".");
    const key = b ? `${a}.${b}` : `${def["__ns"] ?? ns}.${a}`;
    // Names passed through variables often come from another namespace.
    const base = lib.get(key) ?? (b ? undefined : [...lib].find(([k]) => k.endsWith(`.${a}`))?.[1]);
    if (!base || depth > 30) {
      warnings.add(`"@${ref}" tidak ditemukan`);
      return def;
    }
    return { ...flatten(base, base["__ns"], vars, depth + 1), ...def, __base: undefined, __ns: def["controls"] ? def["__ns"] : base["__ns"] };
  };

  /** Follows "next" links of an "@ns.anim" reference. */
  const chainOf = (ref: string, ns: string, vars: Json): Chain | null => {
    const steps: Json[] = [];
    const seen: string[] = [];
    let next: any = ref;
    let scope = ns;
    while (typeof next === "string" && next.startsWith("@") && steps.length < 30) {
      const [a, b] = next.slice(1).split(".");
      const key: string = b ? `${a}.${b}` : `${scope}.${a}`;
      if (seen.includes(key)) return { steps, loopAt: seen.indexOf(key) };
      const found = lib.get(key);
      if (!found) {
        warnings.add(`animasi "${next}" tidak ditemukan`);
        break;
      }
      scope = found["__ns"];
      const def = flatten(found, scope, vars, 0);
      const local: Json = { ...vars };
      for (const [k, v] of Object.entries(def)) if (k.startsWith("$") && !(k.replace("|default", "") in local)) local[k.replace("|default", "")] = v;
      const step: Json = {};
      for (const [k, v] of Object.entries(def)) if (!k.startsWith("$") && !k.startsWith("__")) step[k] = k === "next" ? v : evaluate(v, local);
      seen.push(key);
      steps.push(step);
      next = step["next"]?.startsWith?.("$") ? evaluate(step["next"], local) : step["next"];
    }
    return steps.length ? { steps, loopAt: -1 } : null;
  };

  const build = (name: string, raw: Json, ns: string, inherited: Json, depth: number, data: Json = GLOBAL_SAMPLE): Control | null => {
    if (depth > 40 || budget-- <= 0) return null;
    const def = flatten(raw, ns, inherited, 0);
    const scope = def["__ns"] ?? ns;
    const vars: Json = { ...inherited };
    for (const [k, v] of Object.entries(def)) {
      if (k.startsWith("$") && !k.endsWith("|default")) vars[k] = v;
    }
    for (const [k, v] of Object.entries(def)) {
      const bare = k.replace("|default", "");
      if (k.endsWith("|default") && !(bare in vars)) vars[bare] = v;
    }
    for (const rule of def["variables"] ?? []) {
      if (evaluate(rule.requires, vars) !== true) continue;
      for (const [k, v] of Object.entries(rule)) if (k.startsWith("$")) vars[k.replace("|default", "")] = v;
    }
    const bag: Json = { ...data };
    for (const [k, v] of Object.entries(def["property_bag"] ?? {})) bag[k] = evaluate(v, vars);

    // Data bindings take sample values; "view" bindings are computed here or from a sibling.
    const rules: Json[] = [];
    for (const rule of (evaluate(def["bindings"], vars) ?? []) as Json[]) {
      const type = evaluate(rule["binding_type"], vars);
      if (type === "view") {
        const source = String(rule["source_property_name"] ?? "");
        if (rule["source_control_name"]) {
          rules.push({
            from: String(evaluate(rule["source_control_name"], vars)),
            sibling: Boolean(rule["resolve_sibling_scope"]),
            source: String(evaluate(source, vars)),
            target: String(rule["target_property_name"])
          });
          continue;
        }
        const value = evaluate(source, vars, bag);
        if (value !== undefined && value !== source) bag[String(rule["target_property_name"])] = value;
      } else {
        const source = String(evaluate(rule["binding_name"], vars) ?? "");
        const value = source ? evaluate(source, vars, bag) : undefined;
        if (value !== undefined && value !== source) bag[String(evaluate(rule["binding_name_override"], vars) ?? source)] = value;
      }
    }

    const props: Json = {};
    for (const [k, v] of Object.entries(def)) {
      if (k.startsWith("$") || k.startsWith("__") || k === "controls") continue;
      props[k] = evaluate(v, vars, bag);
    }
    if ("#visible" in bag) props["visible"] = bag["#visible"];
    if (typeof bag["#texture"] === "string" && props["type"] === "image") props["texture"] = bag["#texture"];
    if (props["ignored"] === true) return null;

    let list: Json[] = [...(evaluate(def["controls"], vars) ?? [])];
    for (const mod of (def["__mods"] ?? def["modifications"] ?? []) as Json[]) {
      if (mod["array_name"] !== "controls") continue;
      const values: Json[] = mod["value"] === undefined ? [] : ([] as Json[]).concat(mod["value"]);
      const at = list.findIndex(c => Object.keys(c)[0]?.split("@")[0] === mod["control_name"]);
      const op = mod["operation"];
      if (op === "insert_back") list.push(...values);
      else if (op === "insert_front") list.unshift(...values);
      else if (at < 0) warnings.add(`modifications: "${mod["control_name"]}" tidak ditemukan`);
      else if (op === "insert_after") list.splice(at + 1, 0, ...values);
      else if (op === "insert_before") list.splice(at, 0, ...values);
      else if (op === "replace") list.splice(at, 1, ...values);
      else if (op === "remove") list.splice(at, 1);
    }
    if (def["type"] === "grid") {
      const dims = evaluate(def["grid_dimensions"], vars);
      const template = evaluate(def["grid_item_template"], vars);
      if (typeof template === "string") {
        const fixed = Array.isArray(dims) && dims.every(n => Number(n) > 0);
        const max = Number(evaluate(def["maximum_grid_items"], vars)) || 6;
        const count = Math.min(200, fixed ? Number(dims[0]) * Number(dims[1]) : max);
        props["grid_dynamic"] = !fixed;
        list = Array.from({ length: count }, (_, i) => ({ [`sel${i}@${template}`]: {} }));
      }
    }
    const children: Control[] = [];
    for (const item of list) {
      for (const [key, body] of Object.entries(item)) {
        const [childName, base] = key.split("@");
        const child = build(childName!, { ...(body as Json), __ns: scope, __base: base }, scope, vars, depth + 1, data);
        if (child) children.push(child);
      }
    }
    const factory = evaluate(def["factory"], vars) ?? (props["type"] === "factory" ? def : null);
    if (factory) {
      const items = sampleItems(factory, evaluate(def["collection_name"], vars));
      if (!items.length) warnings.add("isi factory berasal dari game, tidak digambar");
      items.forEach((item, i) => {
        const child = build(`item${i}`, { __ns: scope, __base: item.ref }, scope, vars, depth + 1, { ...data, ...item.data });
        if (child) children.push(child);
      });
    }
    const anims: Chain[] = [];
    const refs: string[] = [...(Array.isArray(props["anims"]) ? props["anims"] : [])];
    for (const key of ["alpha", "offset", "size", "color", "uv", "clip_ratio"]) {
      if (typeof props[key] !== "string" || !props[key].startsWith("@")) continue;
      refs.push(props[key]);
      delete props[key]; // the animation supplies the value
    }
    for (const ref of refs) {
      const chain = typeof ref === "string" ? chainOf(ref, scope, vars) : null;
      if (chain) anims.push(chain);
    }
    return { name, props, children: singleScroll(children), anims, bag, rules, path: def["__path"] };
  };

  const find = (c: Control, name: string): Control | undefined => {
    for (const child of c.children) {
      const hit = child.name === name ? child : find(child, name);
      if (hit) return hit;
    }
    return undefined;
  };
  const link = (c: Control, parent?: Control) => {
    for (const rule of c.rules ?? []) {
      const scopeOf = rule["sibling"] ? parent : c;
      const source = scopeOf && find(scopeOf, rule["from"]);
      if (!source) continue;
      const value = evaluate(rule["source"], {}, source.bag);
      if (value === undefined || value === rule["source"]) continue;
      const target: string = rule["target"];
      c.bag![target] = value;
      if (target === "#visible") c.props["visible"] = value;
      if (c.props["text"] === target) c.props["text"] = value;
    }
    c.children.forEach(child => link(child, c));
  };

  const def = lib.get(id);
  const tree = def ? build(id, def, def["__ns"], {}, 0) : null;
  if (tree) link(tree);
  return tree;
}
