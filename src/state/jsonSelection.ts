import { create } from "zustand";
import type { Path } from "../core/json/doc";

export const useJsonSelection = create<{ path: Path | null }>(() => ({ path: null }));
