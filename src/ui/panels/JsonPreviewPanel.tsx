import "../../monacoSetup";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import Editor, { OnMount } from "@monaco-editor/react";
import { Container } from "../../core/di/Container";
import { ProjectService } from "../../core/services/ProjectService";
import { JsonUiExporter } from "../../core/io/JsonUiExporter";
import { useProjectStore } from "../../state/projectStore";
import { attachEditorKit } from "../editorKit/kit";
import "../editorKit/kit.css";
import { dropDraft, flushDraft, queueDraft, useJsonDraft } from "../../state/jsonDraft";
import { PageActive, useLive } from "../../hooks/useLive";
import { SearchReplace } from "./SearchReplace";
import { Menu } from "../Menu";
import { applyEdited, getRaw } from "../../core/io/rawJson";
import { readWorkspace } from "../../core/json/workspace";

const SCHEMA_URL = "https://kalmemarq.github.io/Bugrock-JSON-UI-Schemas/ui.schema.json";

export function JsonPreviewPanel() {
  const version = useLive(useProjectStore(s => s.version));
  const visible = useContext(PageActive);
  const [searching, setSearching] = useState(false);
  useEffect(() => { if (!visible) flushDraft(); }, [visible]);
  const [doc, setDoc] = useState({ path: "", text: "{}" });
  const text = doc.text;

  const [edited, setEdited] = useState(false);
  const [error, setError] = useState("");
  const [wrap, setWrap] = useState(() => localStorage.getItem("jf-wrap") !== "off");
  const [fontSize, setFontSize] = useState(() => Number(localStorage.getItem("jf-font")) || 13);
  const [full, setFull] = useState(false);
  useEffect(() => {
    localStorage.setItem("jf-wrap", wrap ? "on" : "off");
    localStorage.setItem("jf-font", String(fontSize));
  }, [wrap, fontSize]);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);

  const exporter = useMemo(() => new JsonUiExporter(), []);
  const stamp = useJsonDraft(s => s.stamp);
  const active = readWorkspace().active || "ui/screen.json";
  const setText = (next: string) => setDoc({ path: active, text: next });
  // An edit from another panel or another file replaces whatever was being typed.
  useEffect(() => { setEdited(false); setError(""); }, [stamp]);

  useEffect(() => {
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    if (!project.hasProject()) {
      setText("{}");
      return;
    }
    // Never overwrite what is being typed.
    if (edited) return;
    const fresh = () => getRaw(project.getRoot().properties) || exporter.export(project.getMeta().namespace, project.getRoot()).text;
    if (doc.path !== active) {
      setText(fresh());
      return;
    }
    // Serializing the whole tree into Monaco on every version bump would run
    // once per frame while dragging; the preview can lag a moment behind.
    const timer = setTimeout(() => {
      setText(fresh());
    }, 150);
    return () => clearTimeout(timer);
  }, [version, exporter, edited, active, doc.path]);

  const applyRef = useRef<() => void>(() => undefined);
  const apply = () => {
    const value = editorRef.current?.getValue() ?? text;
    try {
      applyEdited(value);
      useProjectStore.getState().refreshFromServices();
      setText(value);
      setError("");
      setEdited(false);
      dropDraft();
      useJsonDraft.setState({ text: "" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  applyRef.current = apply;

  return (
    <div className={"jf-panel jf-json-preview" + (full ? " jf-json-preview--full" : "")}>
      <div className="jf-json-preview__toolbar jf-bar">
        {full && <button type="button" className="jf-btn jf-btn--ghost" aria-label="Tutup layar penuh" onClick={() => setFull(false)}>✕</button>}
        <span className="jf-json-preview__name jf-bar__grow">{active}</span>
        <button type="button" className="jf-btn jf-btn--primary" disabled={!edited} onClick={apply}>Terapkan</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={() => setSearching(true)}>Cari</button>
        <Menu items={[
          { label: "Cari & Ganti", run: () => setSearching(true) },
          { label: full ? "Keluar layar penuh" : "Layar penuh", run: () => setFull(!full) },
          { label: `Wrap: ${wrap ? "on" : "off"}`, run: () => setWrap(!wrap) },
          { label: "Huruf lebih kecil", run: () => setFontSize(n => Math.max(10, n - 1)) },
          { label: "Huruf lebih besar", run: () => setFontSize(n => Math.min(24, n + 1)) }
        ]} />
      </div>
      {error && <div className="jf-json-preview__error" role="alert">{error}</div>}
      <div className="jf-json-preview__body">
        <div id="editor-container" style={{ height: "100%" }}>
        <Editor
          height="100%"
          language="json"
          path={`file:///${doc.path || active}`}
          theme="vs-dark"
          value={text}
          onChange={(value, event) => {
            if (event.isFlush) return;
            setEdited(true);
            queueDraft(value ?? "");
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
      {searching && visible && <SearchReplace editor={editorRef.current} onClose={() => setSearching(false)} />}
    </div>
  );
}
