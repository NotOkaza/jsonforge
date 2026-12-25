import { create } from "zustand";

/** Unapplied text of the JSON tab, so the preview can follow it; `stamp` marks outside edits. */
export const useJsonDraft = create<{ text: string; stamp: number }>(() => ({ text: "", stamp: 0 }));

let pending: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export const draftText = (): string => pending ?? useJsonDraft.getState().text;

export function dropDraft(): void {
  clearTimeout(timer);
  pending = null;
}

export function flushDraft(): void {
  const text = pending;
  dropDraft();
  if (text !== null) useJsonDraft.setState({ text });
}

export function queueDraft(text: string): void {
  clearTimeout(timer);
  pending = text;
  timer = setTimeout(flushDraft, 500);
}
