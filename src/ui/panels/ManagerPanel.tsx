import { ChangeEvent, useRef, useState } from "react";
import JSZip from "jszip";
import { readWorkspace, saveWorkspace, step } from "../../core/json/workspace";
import { useProjectStore } from "../../state/projectStore";
import { useMobileTab } from "../../state/mobileTab";
import { useJsonSelection } from "../../state/jsonSelection";

const clean = (path: string) => path.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\//, "");

const template = (path: string) =>
  JSON.stringify({ namespace: path.split("/").pop()!.replace(/\.json$/i, "").replace(/\W+/g, "_") || "screen", root: { type: "panel", size: ["100%", "100%"], controls: [] } }, null, 2);

/** `ok` returns a message to keep the dialog open. Without `value` it is a yes/no question. */
interface Ask { title: string; value?: string; ok(value: string): string | void }

function Dialog({ ask, close }: { ask: Ask; close(): void }) {
  const [value, setValue] = useState(ask.value ?? "");
  const [error, setError] = useState("");
  const input = ask.value !== undefined;
  return (
    <div className="jf-modal__backdrop" onClick={close}>
      <form className="jf-modal__shell jf-dialog" onClick={e => e.stopPropagation()} onSubmit={e => {
        e.preventDefault();
        const next = input ? clean(value).replace(/\/$/, "") : "";
        if (input && (!next || next.includes("/"))) return setError("Nama tidak boleh kosong atau memakai /.");
        const failed = ask.ok(next);
        if (failed) setError(failed);
        else close();
      }}>
        <strong>{ask.title}</strong>
        {input && <input className="jf-input" autoFocus autoCapitalize="off" value={value} onChange={e => setValue(e.target.value)}
          onFocus={e => e.target.setSelectionRange(0, value.replace(/\.json$/, "").length)} />}
        {error && <div className="jf-json-preview__error">{error}</div>}
        <div className="jf-dialog__actions">
          <button type="button" className="jf-btn jf-btn--ghost" onClick={close}>Batal</button>
          <button type="submit" className="jf-btn jf-btn--primary">{input ? "OK" : "Ya"}</button>
        </div>
      </form>
    </div>
  );
}

/** File list of the project, in the style of an editor's home screen. */
export function ManagerPanel() {
  useProjectStore(s => s.version);
  const [folder, setFolder] = useState("");
  const [note, setNote] = useState("");
  const inputs = { files: useRef<HTMLInputElement>(null), zip: useRef<HTMLInputElement>(null), dir: useRef<HTMLInputElement>(null) };
  const [dialog, setDialog] = useState<Ask | null>(null);
  const { files, active } = readWorkspace();
  const all = Object.keys(files).sort();

  // Direct children of the folder on screen.
  const folders = new Set<string>();
  const here: string[] = [];
  for (const path of all) {
    if (!path.startsWith(folder)) continue;
    const rest = path.slice(folder.length);
    if (rest.includes("/")) folders.add(rest.slice(0, rest.indexOf("/")));
    else if (rest) here.push(rest);
  }

  const save = (change: (f: Record<string, string>) => void, open?: string) => {
    saveWorkspace(change, open);
    useJsonSelection.setState({ path: null });
  };

  const open = (path: string) => {
    if (path !== active) save(() => undefined, path);
    useMobileTab.setState({ active: "json" });
  };

  const newFile = () => setDialog({
    title: "File baru", value: "baru.json", ok: value => {
      const name = value.endsWith(".json") ? value : `${value}.json`;
      const path = folder + name;
      if (path in files) return `${name} sudah ada.`;
      save(f => { f[path] = template(path); }, path);
      useMobileTab.setState({ active: "json" });
    }
  });

  const newFolder = () => setDialog({
    title: "Folder baru", value: "", ok: name => {
      const path = `${folder}${name}/`;
      if (all.some(k => k.startsWith(path))) return `${name} sudah ada.`;
      save(f => { f[path] = ""; });
    }
  });

  /** Renames a file, or with a trailing slash a whole folder, inside the current folder. */
  const rename = (name: string) => {
    const isFolder = name.endsWith("/");
    const old = folder + name;
    setDialog({
      title: "Ganti nama", value: name.replace(/\/$/, ""), ok: value => {
        const next = folder + value + (isFolder ? "/" : "");
        if (next === old) return;
        if (all.some(k => (isFolder ? k.startsWith(next) : k === next))) return `${value} sudah ada.`;
        const moved = (k: string) => (k === old || (isFolder && k.startsWith(old)) ? next + k.slice(old.length) : k);
        save(f => {
          const entries = Object.entries(f);
          for (const [k] of entries) delete f[k];
          for (const [k, v] of entries) f[moved(k)] = v;
        }, moved(active));
      }
    });
  };

  const erase = (name: string) => {
    const target = folder + name;
    setDialog({
      title: `Hapus ${name}?`, ok: () => {
        save(f => { for (const k of Object.keys(f)) if (k === target || (name.endsWith("/") && k.startsWith(target))) delete f[k]; });
        setNote(`${name} dihapus. Bisa dibatalkan dengan ↶.`);
      }
    });
  };

  const add = (found: Array<[string, string]>, skipped: number) => {
    if (found.length) save(f => {
      for (const [path, text] of found) {
        let target = folder + clean(path);
        for (let i = 2; target in f; i++) target = folder + clean(path).replace(/(\.json)?$/, `_${i}.json`);
        f[target] = text || "{}";
      }
    });
    setNote(`${found.length} file diimpor${skipped ? `, ${skipped} bukan JSON dilewati` : ""}.`);
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = "";
    const json = list.filter(f => f.name.endsWith(".json"));
    add(await Promise.all(json.map(async f => [f.webkitRelativePath || f.name, await f.text()] as [string, string])), list.length - json.length);
  };

  const pickZip = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const zip = await JSZip.loadAsync(file);
      const items = Object.values(zip.files).filter(f => !f.dir);
      const json = items.filter(f => f.name.endsWith(".json"));
      add(await Promise.all(json.map(async f => [f.name, await f.async("string")] as [string, string])), items.length - json.length);
    } catch {
      setNote("File zip tidak bisa dibaca.");
    }
  };

  return (
    <div className="jf-panel jf-jsondoc">
      <div className="jf-jsondoc__bar">
        <button type="button" className="jf-btn jf-btn--primary" onClick={newFile}>+ File</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={newFolder}>+ Folder</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={() => inputs.files.current?.click()}>Import</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={() => inputs.zip.current?.click()}>Import ZIP</button>
        <button type="button" className="jf-btn jf-btn--ghost" onClick={() => inputs.dir.current?.click()}>Import Folder</button>
        <button type="button" className="jf-btn jf-btn--ghost" aria-label="Urungkan" onClick={() => step("undo")}>↶</button>
        <button type="button" className="jf-btn jf-btn--ghost" aria-label="Ulangi" onClick={() => step("redo")}>↷</button>
        <input ref={inputs.files} type="file" accept=".json,application/json" multiple hidden onChange={pick} />
        <input ref={inputs.zip} type="file" accept=".zip,.mcpack,.mcaddon" hidden onChange={pickZip} />
        <input ref={inputs.dir} type="file" multiple hidden onChange={pick} {...{ webkitdirectory: "" }} />
      </div>
      {note && <div className="jf-panel__hint">{note}</div>}
      <div className="jf-panel__hint">/{folder} · {all.filter(p => !p.endsWith("/")).length} file</div>
      <div className="jf-jsondoc__list">
        {folder && <button type="button" className="jf-jsondoc__row" onClick={() => setFolder(folder.replace(/[^/]+\/$/, ""))}>⬑ ..</button>}
        {[...folders].map(name => (
          <div key={name} className="jf-jsondoc__file">
            <button type="button" className="jf-jsondoc__row" onClick={() => setFolder(`${folder}${name}/`)}>📁 {name}</button>
            <button type="button" className="jf-btn jf-btn--ghost" aria-label={`Ganti nama ${name}`} onClick={() => rename(`${name}/`)}>✎</button>
            <button type="button" className="jf-btn jf-btn--ghost" aria-label={`Hapus ${name}`} onClick={() => erase(`${name}/`)}>✕</button>
          </div>
        ))}
        {here.map(name => {
          const path = folder + name;
          return (
            <div key={path} className="jf-jsondoc__file">
              <button type="button" className={"jf-jsondoc__row" + (path === active ? " jf-jsondoc__row--on" : "")}
                onClick={() => open(path)}>📄 {name}</button>
              <button type="button" className="jf-btn jf-btn--ghost" aria-label={`Ganti nama ${name}`} onClick={() => rename(name)}>✎</button>
              <button type="button" className="jf-btn jf-btn--ghost" aria-label={`Hapus ${name}`} onClick={() => erase(name)}>✕</button>
            </div>
          );
        })}
      </div>
      {dialog && <Dialog ask={dialog} close={() => setDialog(null)} />}
    </div>
  );
}
