import { Container } from "../di/Container";
import { ProjectService } from "../services/ProjectService";
import { HistoryService } from "../services/HistoryService";
import { JsonUiExporter } from "../io/JsonUiExporter";
import { stripComments } from "../io/applyJson";
import { getRaw, RAW_KEY } from "../io/rawJson";
import { useProjectStore } from "../../state/projectStore";
import { draftText, dropDraft, useJsonDraft } from "../../state/jsonDraft";
import type { Json } from "./doc";

/**
 * A project can hold several JSON files. The open one is the screen's manual
 * JSON; the others wait on the root node, so saving and undo cover them.
 */
const FILES = "__files";
const ACTIVE = "__active";

export interface Workspace { files: Record<string, string>; active: string }

const project = () => Container.resolve<ProjectService>(ProjectService.NAME);

export function readWorkspace(): Workspace {
  if (!project().hasProject()) return { files: {}, active: "" };
  const props = project().getRoot().properties as Record<string, unknown>;
  const stored = { ...((props[FILES] as Record<string, string> | undefined) ?? {}) };
  let active = String(props[ACTIVE] ?? "ui/screen.json");
  const text = currentText();
  // "" means every file was deleted; typing into the empty editor brings one back.
  if (!active && text.trim() !== "{}") active = "ui/screen.json";
  if (active) stored[active] = text;
  return { files: stored, active };
}

/** The text every panel should show: unapplied typing first. */
export function currentText(): string {
  const draft = draftText();
  if (draft) return draft;
  if (!project().hasProject()) return "{}";
  const root = project().getRoot();
  return getRaw(root.properties) || new JsonUiExporter().export(project().getMeta().namespace, root).text;
}

function commit(change: (props: Record<string, any>) => void): void {
  const root = project().getRoot();
  const before = root.properties;
  const after: Record<string, any> = { ...before };
  change(after);
  const set = (props: typeof before) => {
    root.properties = props;
    project().markDirty();
  };
  Container.resolve<HistoryService>(HistoryService.NAME).execute({ label: "Edit file", apply: () => set(after as typeof before), revert: () => set(before) });
  dropDraft();
  useJsonDraft.setState(s => ({ text: "", stamp: s.stamp + 1 }));
  useProjectStore.getState().refreshFromServices();
}

export function writeText(text: string): void {
  commit(props => { props[RAW_KEY] = text; });
}

/** Parses the open file, lets `change` edit it, and saves the result. */
export function editDoc<T>(change: (data: Json) => T): T {
  const data = JSON.parse(stripComments(currentText())) as Json;
  const result = change(data);
  writeText(JSON.stringify(data, null, 2));
  return result;
}

/** Applies `change` to the whole file list and opens `open`. */
export function saveWorkspace(change: (files: Record<string, string>) => void, open?: string): void {
  const { files, active } = readWorkspace();
  change(files);
  let next = open ?? active;
  if (!(next in files) || next.endsWith("/")) next = Object.keys(files).find(k => !k.endsWith("/")) ?? "";
  commit(props => {
    const rest = { ...files };
    const text = next ? rest[next]! : "{}";
    delete rest[next];
    props[FILES] = rest;
    props[ACTIVE] = next;
    props[RAW_KEY] = text || "{}";
  });
}

/** Undo or redo from a panel, refreshing everything that shows the text. */
export function step(direction: "undo" | "redo"): void {
  Container.resolve<HistoryService>(HistoryService.NAME)[direction]();
  dropDraft();
  useJsonDraft.setState(s => ({ text: "", stamp: s.stamp + 1 }));
  useProjectStore.getState().refreshFromServices();
}

export function otherFiles(): Array<[string, string]> {
  if (!project().hasProject()) return [];
  const props = project().getRoot().properties as Record<string, unknown>;
  return Object.entries((props[FILES] as Record<string, string> | undefined) ?? {}).filter(([path]) => !path.endsWith("/"));
}
