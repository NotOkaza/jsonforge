import { create } from "zustand";

/** Unapplied text of the JSON tab, so the preview can follow it. */
export const useJsonDraft = create<{ text: string }>(() => ({ text: "" }));
