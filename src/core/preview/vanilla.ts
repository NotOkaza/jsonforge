import { stripComments } from "../io/applyJson";
import { Json, Library, addFile } from "./resolve";

/** Official Mojang samples, fetched on demand and never copied into this repo. */
export const VANILLA = "https://raw.githubusercontent.com/Mojang/bedrock-samples/main/resource_pack/";

async function getJson(path: string): Promise<Json | null> {
  try {
    const res = await fetch(VANILLA + path);
    return res.ok ? (JSON.parse(stripComments(await res.text()).replace(/,(\s*[}\]])/g, "$1")) as Json) : null;
  } catch {
    return null;
  }
}

let cache: Promise<{ lib: Library; globals: Json }> | null = null;
let loaded: Library | null = null;

/** Vanilla English strings, filled by loadVanilla. */
export const lang = new Map<string, string>();

/** The vanilla library if it was already fetched; never starts a download. */
export const peekVanilla = (): Library | null => loaded;

export function loadVanilla(): Promise<{ lib: Library; globals: Json }> {
  cache ??= (async () => {
    const defs = await getJson("ui/_ui_defs.json");
    if (!defs) {
      cache = null;
      throw new Error("Gagal mengambil UI vanilla. Cek koneksi.");
    }
    const lib: Library = new Map();
    const paths: string[] = defs["ui_defs"];
    for (let i = 0; i < paths.length; i += 12) {
      (await Promise.all(paths.slice(i, i + 12).map(getJson))).forEach(f => f && addFile(lib, f));
    }
    try {
      const res = await fetch(VANILLA + "texts/en_US.lang");
      for (const line of res.ok ? (await res.text()).split("\n") : []) {
        const at = line.indexOf("=");
        if (at > 0) lang.set(line.slice(0, at), line.slice(at + 1).split("\t#")[0]!.trimEnd());
      }
    } catch {
      // Keys are shown as written when the strings cannot be fetched.
    }
    loaded = lib;
    return { lib, globals: (await getJson("ui/_global_variables.json")) ?? {} };
  })();
  return cache;
}

const slices = new Map<string, Promise<Json | null>>();
export function vanillaSlice(path: string): Promise<Json | null> {
  if (!slices.has(path)) slices.set(path, getJson(`${path}.json`));
  return slices.get(path)!;
}
