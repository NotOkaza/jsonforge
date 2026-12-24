type Json = Record<string, any>;

/** Stand-ins for values the game would send. */
export const GLOBAL_SAMPLE: Json = {
  "#title_text": "Judul Form",
  "#form_text": "Ini contoh isi teks form.",
  "#submit_text": "Kirim",
  "#submit_button_visible": true
};

const button = (n: number, icon: string): [string, Json] => ["button", {
  "#form_button_text": `Tombol ${n}`,
  "#form_button_texture": `textures/items/${icon}`,
  "#form_button_texture_file_system": "InUserPackage"
}];

const FORM_BUTTONS: [string, Json][] = [
  ["header", { "#form_button_text": "Header contoh" }],
  button(1, "diamond"), button(2, "emerald"),
  ["divider", {}],
  ["label", { "#form_button_text": "Label contoh" }],
  button(3, "apple"), button(4, "gold_ingot"), button(5, "iron_sword"), button(6, "book_normal")
];

const CUSTOM: Json = {
  "#custom_text": "Opsi contoh",
  "#custom_tooltip_text": "",
  "#custom_placeholder_text": "Ketik di sini",
  "#custom_input_text": "",
  "#custom_input_enabled": true,
  "#custom_toggle_state": true,
  "#custom_toggle_enabled": true,
  "#custom_slider_text": "Slider: 5",
  "#custom_slider_step_text": "Langkah: 2",
  "#custom_slider_value": 0.5,
  "#custom_slider_enabled": true,
  "#dropdown_option_text": "Pilihan 1",
  "#multiselect_option_text": "Pilih beberapa"
};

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
    return [1, 2, 3].map(n => ({ ref: one, data: { "#custom_radio_text": `Pilihan ${n}`, "#custom_multiselect_text": `Pilihan ${n}` } }));
  }
  const used = collection ? names : names.slice(0, 1);
  return used.map(name => ({ ref: ref(name), data: collection ? CUSTOM : {} }));
}
