export type Json = Record<string, any>;
export type Library = Map<string, Json>; // "namespace.name" -> definition
export interface Control { name: string; props: Json; children: Control[] }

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

export function resolve(lib: Library, id: string, warnings: Set<string>): Control | null {
  let budget = 1500;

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

  const build = (name: string, raw: Json, ns: string, inherited: Json, depth: number): Control | null => {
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
    const bag: Json = {};
    for (const [k, v] of Object.entries(def["property_bag"] ?? {})) bag[k] = evaluate(v, vars);

    const props: Json = {};
    for (const [k, v] of Object.entries(def)) {
      if (k.startsWith("$") || k.startsWith("__") || k === "controls") continue;
      props[k] = evaluate(v, vars, bag);
    }
    if ("#visible" in bag) props["visible"] = bag["#visible"];
    if (props["ignored"] === true) return null;
    if (def["factory"] || props["type"] === "factory") warnings.add("isi factory berasal dari game, tidak digambar");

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
      if (Array.isArray(dims) && typeof template === "string") {
        const count = Math.min(200, Number(dims[0]) * Number(dims[1]));
        list = Array.from({ length: count }, (_, i) => ({ [`sel${i}@${template}`]: {} }));
      } else warnings.add("grid tanpa grid_dimensions statis tidak digambar");
    }
    const children: Control[] = [];
    for (const item of list) {
      for (const [key, body] of Object.entries(item)) {
        const [childName, base] = key.split("@");
        const child = build(childName!, { ...(body as Json), __ns: scope, __base: base }, scope, vars, depth + 1);
        if (child) children.push(child);
      }
    }
    return { name, props, children };
  };

  const def = lib.get(id);
  return def ? build(id, def, def["__ns"], {}, 0) : null;
}
