import "../../monacoSetup";
import { useEffect, useMemo, useRef, useState } from "react";
import Editor, { OnMount } from "@monaco-editor/react";
import { Container } from "../../core/di/Container";
import { ProjectService } from "../../core/services/ProjectService";
import { JsonUiExporter } from "../../core/io/JsonUiExporter";
import { useProjectStore } from "../../state/projectStore";
import { attachEditorKit } from "../editorKit/kit";
import "../editorKit/kit.css";
import { useJsonDraft } from "../../state/jsonDraft";
import { applyJson } from "../../core/io/applyJson";

const SCHEMA_URL = "https://kalmemarq.github.io/Bugrock-JSON-UI-Schemas/ui.schema.json";

export function JsonPreviewPanel() {
  const version = useProjectStore(s => s.version);
  const [text, setText] = useState("{}");

  const [edited, setEdited] = useState(false);
  const [error, setError] = useState("");
  const [wrap, setWrap] = useState(true);
  const [fontSize, setFontSize] = useState(13);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);

  const exporter = useMemo(() => new JsonUiExporter(), []);

  useEffect(() => {
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    if (!project.hasProject()) {
      setText("{}");
      return;
    }
    // Never overwrite what is being typed.
    if (edited) return;
    // Serializing the whole tree into Monaco on every version bump would run
    // once per frame while dragging; the preview can lag a moment behind.
    const timer = setTimeout(() => {
      setText(exporter.export(project.getMeta().namespace, project.getRoot()).text);
    }, 150);
    return () => clearTimeout(timer);
  }, [version, exporter, edited]);

  const applyRef = useRef<() => void>(() => undefined);
  const apply = () => {
    try {
      applyJson(editorRef.current?.getValue() ?? text);
      useProjectStore.getState().refreshFromServices();
      setError("");
      setEdited(false);
      useJsonDraft.setState({ text: "" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  applyRef.current = apply;

  const discard = () => {
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    const fresh = exporter.export(project.getMeta().namespace, project.getRoot()).text;
    editorRef.current?.setValue(fresh);
    setText(fresh);
    setError("");
    setEdited(false);
      useJsonDraft.setState({ text: "" });
  };

  const copy = () => navigator.clipboard.writeText(text).catch(() => undefined);

  return (
    <div className="jf-panel jf-json-preview">
      <div className="jf-json-preview__toolbar">
        <button type="button" className="jf-btn jf-btn--primary" disabled={!edited} onClick={apply}>Terapkan</button>
        <button type="button" className="jf-btn jf-btn--ghost" disabled={!edited} onClick={discard}>Batal</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={() => editorRef.current?.getAction("editor.action.formatDocument")?.run()}>Format</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={() => setWrap(!wrap)}>Wrap</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={() => setFontSize(n => Math.max(10, n - 1))}>A-</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={() => setFontSize(n => Math.min(24, n + 1))}>A+</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={copy}>Copy</button>
      </div>
      {error && <div className="jf-json-preview__error" role="alert">{error}</div>}
      <div className="jf-json-preview__body">
        <div id="editor-container" style={{ height: "100%" }}>
        <Editor
          height="100%"
          language="json"
          path="file:///ui/screen.json"
          theme="vs-dark"
          value={text}
          onChange={(value, event) => {
            if (event.isFlush) return;
            setEdited(true);
            useJsonDraft.setState({ text: value ?? "" });
          }}
          beforeMount={monaco => {
            // Typed loosely: the location of the json namespace differs between Monaco versions.
            const api = monaco as any;
            (api.json ?? api.languages.json).jsonDefaults.setDiagnosticsOptions({
              validate: true,
              allowComments: true,
              enableSchemaRequest: true,
              schemas: [{ uri: SCHEMA_URL, fileMatch: ["*"] }]
            });
          }}
          onMount={editor => {
            editorRef.current = editor;
            attachEditorKit(editor, { apply: () => applyRef.current() });
          }}
          options={{
            minimap: { enabled: false },
            fontSize,
            tabSize: 2,
            scrollBeyondLastLine: false,
            wordWrap: wrap ? "on" : "off",
            automaticLayout: true,
            folding: false,
            lineNumbersMinChars: 2,
            accessibilitySupport: "off",
            editContext: false,
            fixedOverflowWidgets: true,
            quickSuggestions: { other: true, strings: true, comments: false },
            lineDecorationsWidth: 6,
            glyphMargin: false,
            smoothScrolling: false,
            autoIndent: "brackets",
            formatOnPaste: false,
            stickyScroll: { enabled: false }
          }}
        />
        </div>
      </div>
      <div id="actionbar">
        <button type="button" id="btn-show-suggestion">Suggest</button>
        <button type="button" id="btn-mod-ctrl" className="mod-hold">Ctrl</button>
        <button type="button" id="btn-mod-alt" className="mod-hold">Alt</button>
        <button type="button" id="btn-mod-shift" className="mod-hold">Shift</button>
        <button type="button" id="btn-undo">↶</button>
        <button type="button" id="btn-redo">↷</button>
        <button type="button" id="btn-left">←</button>
        <button type="button" id="btn-right">→</button>
        <button type="button" id="btn-up">↑</button>
        <button type="button" id="btn-down">↓</button>
        <button type="button" id="btn-del-char">⌫ Huruf</button>
        <button type="button" id="btn-del-word">⌫ Kata</button>
        <button type="button" id="btn-ckb">⌨ Keyboard</button>
      </div>
      <div id="ckb"></div>
    </div>
  );
}
