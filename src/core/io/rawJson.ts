import { Container } from "../di/Container";
import { HistoryService } from "../services/HistoryService";
import { ProjectService } from "../services/ProjectService";
import { applyJson, stripComments } from "./applyJson";
import { JsonUiExporter } from "./JsonUiExporter";

/** Root property holding hand written JSON the canvas cannot represent. */
export const RAW_KEY = "__raw";

export function getRaw(properties: Record<string, unknown>): string {
  const raw = properties[RAW_KEY];
  return typeof raw === "string" ? raw : "";
}

/** Stores (or, with "", clears) the manual JSON as one undo step. */
export function setRaw(text: string): void {
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  const history = Container.resolve<HistoryService>(HistoryService.NAME);
  const root = project.getRoot();
  const before = root.properties;
  const after = { ...before };
  if (text) {
    const data = JSON.parse(stripComments(text));
    if (!data || typeof data.namespace !== "string") throw new Error('JSON harus punya "namespace".');
    after[RAW_KEY] = text;
  } else {
    delete after[RAW_KEY];
  }
  const set = (props: typeof before) => {
    root.properties = props;
    project.markDirty();
  };
  history.execute({ label: "Edit JSON manual", apply: () => set(after), revert: () => set(before) });
}

/** First element of the file that no other element lists as a child. */
export function entryOf(data: Record<string, unknown>, preferred: string): string {
  const names = Object.keys(data).filter(k => k !== "namespace").map(k => k.split("@")[0]!);
  if (names.includes(preferred)) return preferred;
  const used = JSON.stringify(data);
  return names.find(n => !used.includes(`.${n}"`) && !used.includes(`.${n}":`)) ?? names[0] ?? preferred;
}

/** Key order does not matter in JSON, so compare with sorted keys. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v
  );

/**
 * Keeps the canvas tree editable when it can express the text exactly;
 * otherwise the text itself becomes the screen, so nothing is lost.
 */
export function applyEdited(text: string): void {
  const data = JSON.parse(stripComments(text));
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  if ((project.getRoot().properties as Record<string, unknown>)["__active"]) return setRaw(text);
  try {
    applyJson(text);
  } catch {
    return setRaw(text);
  }
  const out = new JsonUiExporter().export(project.getMeta().namespace, project.getRoot()).json;
  if (canonical(out) === canonical(data)) return;
  Container.resolve<HistoryService>(HistoryService.NAME).undo();
  setRaw(text);
}
