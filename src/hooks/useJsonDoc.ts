import { useMemo } from "react";
import { Container } from "../core/di/Container";
import { ProjectService } from "../core/services/ProjectService";
import { getRaw } from "../core/io/rawJson";
import { stripComments } from "../core/io/applyJson";
import { currentText } from "../core/json/workspace";
import { useProjectStore } from "../state/projectStore";
import { useJsonDraft } from "../state/jsonDraft";
import { useLive } from "./useLive";
import type { Json } from "../core/json/doc";

/** `on` when the screen is driven by JSON text rather than the element tree. */
export function useJsonDoc(): { on: boolean; data: Json | null; error: string } {
  const version = useLive(useProjectStore(s => s.version));
  const draft = useLive(useJsonDraft(s => s.text));
  return useMemo(() => {
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    const on = project.hasProject() && Boolean(draft || getRaw(project.getRoot().properties));
    if (!on) return { on, data: null, error: "" };
    try {
      return { on, data: JSON.parse(stripComments(currentText())) as Json, error: "" };
    } catch (err) {
      return { on, data: null, error: String(err) };
    }
  }, [version, draft]);
}
