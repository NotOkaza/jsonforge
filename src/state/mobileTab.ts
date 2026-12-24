import { create } from "zustand";
import type { DockId } from "../ui/layout/DockLayout";

export const useMobileTab = create<{ active: DockId }>(() => ({ active: "canvas" }));
