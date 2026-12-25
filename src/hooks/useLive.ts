import { createContext, useContext, useRef } from "react";

export const PageActive = createContext(true);

export function useLive<T>(value: T): T {
  const active = useContext(PageActive);
  const held = useRef(value);
  if (active) held.current = value;
  return held.current;
}
