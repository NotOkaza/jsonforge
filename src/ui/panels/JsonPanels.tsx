import { ReactNode, useState } from "react";
import { addChild, at, duplicate, entries, move, remove, rename, Path, Json } from "../../core/json/doc";
import { editDoc, step } from "../../core/json/workspace";
import { useJsonDoc } from "../../hooks/useJsonDoc";
import { useJsonSelection } from "../../state/jsonSelection";

const TYPES = ["panel", "image", "label", "button", "stack_panel", "grid", "scroll_view", "toggle", "custom"];

const same = (a: Path | null, b: Path) => a !== null && a.join("\u0000") === b.join("\u0000");

const select = (path: Path | null) => useJsonSelection.setState({ path });

function run(action: () => void, fail: (message: string) => void) {
  try {
    action();
    fail("");
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

/** Shows the element panel, or its JSON counterpart while JSON drives the screen. */
export function JsonAware({ view, children }: { view: "tree" | "props" | "add" | "bindings"; children: ReactNode }) {
  const doc = useJsonDoc();
  if (!doc.on) return <>{children}</>;
  if (!doc.data) return <div className="jf-panel jf-jsondoc"><div className="jf-json-preview__error">{doc.error}</div></div>;
  if (view === "tree") return <Tree data={doc.data} />;
  if (view === "add") return <Add data={doc.data} />;
  if (view === "bindings") return <div className="jf-panel jf-panel__hint">Binding file ini diubah lewat tab Properti (baris "bindings") atau tab JSON.</div>;
  return <Props data={doc.data} />;
}

function Tree({ data }: { data: Json }) {
  const selected = useJsonSelection(s => s.path);
  const [error, setError] = useState("");
  const act = (change: (d: Json, path: Path) => Path | null) =>
    run(() => select(editDoc(d => change(d, selected!))), setError);
  const has = Boolean(selected && at(data, selected));
  return (
    <div className="jf-panel jf-jsondoc">
      <div className="jf-jsondoc__bar">
        <button type="button" className="jf-btn jf-btn--ghost" aria-label="Urungkan" onClick={() => step("undo")}>↶</button>
        <button type="button" className="jf-btn jf-btn--ghost" aria-label="Ulangi" onClick={() => step("redo")}>↷</button>
        <button type="button" className="jf-btn jf-btn--ghost" disabled={!has} onClick={() => act((d, p) => move(d, p, -1))}>↑</button>
        <button type="button" className="jf-btn jf-btn--ghost" disabled={!has} onClick={() => act((d, p) => move(d, p, 1))}>↓</button>
        <button type="button" className="jf-btn jf-btn--ghost" disabled={!has} onClick={() => act((d, p) => duplicate(d, p))}>Duplikat</button>
        <button type="button" className="jf-btn jf-btn--ghost" disabled={!has} onClick={() => act((d, p) => { remove(d, p); return null; })}>Hapus</button>
      </div>
      {error && <div className="jf-json-preview__error">{error}</div>}
      <div className="jf-jsondoc__list">
        {entries(data).map(e => (
          <button type="button" key={e.path.join("/")} style={{ paddingLeft: 8 + e.depth * 16 }}
            className={"jf-jsondoc__row" + (same(selected, e.path) ? " jf-jsondoc__row--on" : "")} onClick={() => select(e.path)}>
            <span>{e.key}</span><small>{e.type}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function Add({ data }: { data: Json }) {
  const selected = useJsonSelection(s => s.path);
  const [error, setError] = useState("");
  const parent = selected && at(data, selected) ? selected : null;
  return (
    <div className="jf-panel jf-jsondoc">
      <div className="jf-panel__hint">Ditambahkan ke: {parent ? String(parent[parent.length - 1]) : "file (definisi baru)"}</div>
      {error && <div className="jf-json-preview__error">{error}</div>}
      <div className="jf-jsondoc__grid">
        {TYPES.map(type => (
          <button type="button" key={type} className="jf-btn jf-btn--ghost"
            onClick={() => run(() => select(editDoc(d => addChild(d, parent, type))), setError)}>{type}</button>
        ))}
      </div>
    </div>
  );
}

/** Numbers, booleans, arrays and objects are typed as JSON; anything else is text. */
function parseValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

function Field({ value, onCommit }: { value: string; onCommit(next: string): void }) {
  return (
    <textarea className="jf-input" key={value} defaultValue={value} rows={Math.min(5, Math.ceil(value.length / 28) || 1)}
      spellCheck={false} autoCapitalize="off" autoCorrect="off"
      onBlur={e => { if (e.target.value !== value) onCommit(e.target.value); }} />
  );
}

function Props({ data }: { data: Json }) {
  const selected = useJsonSelection(s => s.path);
  const [error, setError] = useState("");
  const [key, setKey] = useState("");
  const body = selected ? at(data, selected) : null;
  if (!selected || !body) return <div className="jf-panel jf-panel__hint">Pilih elemen di Pohon atau Canvas.</div>;
  const name = String(selected[selected.length - 1]);
  const change = (edit: (target: Json) => void) => run(() => editDoc(d => edit(at(d, selected))), setError);
  return (
    <div className="jf-panel jf-jsondoc jf-jsondoc__list">
      {error && <div className="jf-json-preview__error">{error}</div>}
      <label className="jf-jsondoc__prop">
        <span>nama</span>
        <Field value={name} onCommit={v => run(() => select(editDoc(d => rename(d, selected, v.trim()))), setError)} />
      </label>
      {Object.entries(body).filter(([k]) => k !== "controls").map(([k, v]) => (
        <div className="jf-jsondoc__prop" key={k}>
          <span>{k}</span>
          <Field value={show(v)} onCommit={next => change(t => { t[k] = typeof v === "string" ? next : parseValue(next); })} />
          <button type="button" className="jf-btn jf-btn--ghost" aria-label={`Hapus ${k}`} onClick={() => change(t => { delete t[k]; })}>✕</button>
        </div>
      ))}
      <form className="jf-jsondoc__prop" onSubmit={e => {
        e.preventDefault();
        const k = key.trim();
        if (k && !(k in body)) change(t => { t[k] = ""; });
        setKey("");
      }}>
        <input className="jf-input" list="jf-keys" value={key} placeholder="properti baru" autoCapitalize="off" onChange={e => setKey(e.target.value)} />
        <datalist id="jf-keys">
          {["size", "offset", "anchor_from", "anchor_to", "layer", "alpha", "color", "text", "texture", "visible", "font_type", "font_size", "shadow", "text_alignment", "nineslice_size", "orientation", "bindings", "anims"].map(k => <option key={k} value={k} />)}
        </datalist>
        <button type="submit" className="jf-btn jf-btn--primary">Tambah</button>
      </form>
    </div>
  );
}
