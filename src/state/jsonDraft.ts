import { create } from "zustand";

/** Unapplied text of the JSON tab, so the preview can follow it; `stamp` marks outside edits. */
export const useJsonDraft = create<{ text: string; stamp: number }>(() => ({ text: "", stamp: 0 }));
