type Json = Record<string, any>;

/** Only what decides visibility; texts stay as their property names. */
export const GLOBAL_SAMPLE: Json = { "#submit_button_visible": true };

const entry = (kind: string): [string, Json] => [kind, kind === "button" ? { "#form_button_texture": "" } : {}];
const FORM_BUTTONS = ["header", "button", "button", "divider", "label", "button"].map(entry);
const CUSTOM: Json = {};

export interface Item { ref: string; data: Json }

/** What a factory would spawn: form collections get sample entries, a screen factory its first control. */
export function sampleItems(factory: Json, collection: unknown): Item[] {
  const ids: Json = factory["control_ids"] ?? {};
  const names = Object.keys(ids);
  const ref = (name: string) => String(ids[name]).replace(/^@/, "");
  if (collection === "form_buttons") {
    return FORM_BUTTONS.filter(([kind]) => ids[kind]).map(([kind, data]) => ({ ref: ref(kind), data }));
  }
  if (factory["control_name"]) {
    const one = String(factory["control_name"]).replace(/^@/, "");
    return [1, 2, 3].map(() => ({ ref: one, data: {} }));
  }
  const used = collection ? names : names.slice(0, 1);
  return used.map(name => ({ ref: ref(name), data: collection ? CUSTOM : {} }));
}
