/// <reference types="vite/client" />
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import { peekVanilla } from "./core/preview/vanilla";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";

// Ship Monaco with the app: no CDN, and it keeps working offline.
(self as any).MonacoEnvironment = {
  getWorker: (_id: string, label: string) => (label === "json" ? new JsonWorker() : new EditorWorker())
};
loader.config({ monaco });

// Suggest "namespace.name" after "@" (inherit, anims, animated properties).
monaco.languages.registerCompletionItemProvider("json", {
  triggerCharacters: ["@", "."],
  provideCompletionItems(model, position) {
    const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
    const typed = /@([\w.]*)$/.exec(before)?.[1];
    if (typed === undefined) return { suggestions: [] };
    const range = new monaco.Range(position.lineNumber, position.column - typed.length, position.lineNumber, position.column);

    // Read names with a pattern so it works while the JSON is still unfinished.
    const text = model.getValue();
    const own = /"namespace"\s*:\s*"(\w+)"/.exec(text)?.[1];
    const names = new Map<string, string>();
    if (own) {
      for (const m of text.matchAll(/^ {0,4}"(\w+)(?:@[\w.$]+)?"\s*:\s*\{/gm)) names.set(`${own}.${m[1]}`, "file ini");
    }
    for (const id of peekVanilla()?.keys() ?? []) if (!names.has(id)) names.set(id, "vanilla");

    return {
      suggestions: [...names].map(([label, detail]) => ({
        label,
        detail,
        insertText: label,
        range,
        kind: monaco.languages.CompletionItemKind.Reference,
        sortText: (detail === "vanilla" ? "1" : "0") + label
      }))
    };
  }
});
