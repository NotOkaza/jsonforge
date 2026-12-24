import { ChangeEvent, useRef, useState } from "react";
import JSZip from "jszip";
import { readWorkspace, saveWorkspace } from "../../core/json/workspace";
import { useProjectStore } from "../../state/projectStore";
import { useJsonDraft } from "../../state/jsonDraft";
import { useJsonSelection } from "../../state/jsonSelection";

const clean = (path: string) => path.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\//, "");

const template = (path: string) =>
  JSON.stringify({ namespace: path.split("/").pop()!.replace(/\.json$/i, "").replace(/\W+/g, "_") || "screen", root: { type: "panel", size: ["100%", "100%"], controls: [] } }, null, 2);

/** File list of the project, in the style of an editor's home screen. */
export function ManagerPanel() {
  useProjectStore(s => s.version);
  const [folder, setFolder] = useState("");
  const [note, setNote] = useState("");
  const inputs = { files: useRef<HTMLInputElement>(null), zip: useRef<HTMLInputElement>(null), dir: useRef<HTMLInputElement>(null) };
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

  const ask = (message: string, value = "") => clean(window.prompt(message, value) ?? "");

  const newFile = () => {
    let name = ask("Nama file JSON", "baru.json");
    if (!name) return;
    if (!name.endsWith(".json")) name += ".json";
    const path = folder + name;
    if (path in files) return setNote(`${path} sudah ada.`);
    save(f => { f[path] = template(path); }, path);
  };

  const newFolder = () => {
    const name = ask("Nama folder");
    if (name) save(f => { f[`${folder}${name.replace(/\/$/, "")}/`] = ""; });
  };

  const rename = (path: string) => {
    const next = ask("Nama baru", path);
    if (!next || next === path) return;
    if (next in files) return setNote(`${next} sudah ada.`);
    save(f => { f[next] = f[path]!; delete f[path]; }, path === active ? next : undefined);
  };

  const erase = (prefix: string) => {
    if (!window.confirm(`Hapus ${prefix}?`)) return;
    save(f => { for (const k of Object.keys(f)) if (k === prefix || (prefix.endsWith("/") && k.startsWith(prefix))) delete f[k]; });
  };

  const add = (found: Array<[string, string]>, skipped: number) => {
    if (found.length) save(f => { for (const [path, text] of found) f[folder + clean(path)] = text || "{}"; });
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
            <button type="button" className="jf-btn jf-btn--ghost" aria-label={`Hapus ${name}`} onClick={() => erase(`${folder}${name}/`)}>✕</button>
          </div>
        ))}
        {here.map(name => {
          const path = folder + name;
          return (
            <div key={path} className="jf-jsondoc__file">
              <button type="button" className={"jf-jsondoc__row" + (path === active ? " jf-jsondoc__row--on" : "")}
                onClick={() => { useJsonDraft.setState({ text: "" }); save(() => undefined, path); setNote(`${name} dibuka.`); }}>📄 {name}</button>
              <button type="button" className="jf-btn jf-btn--ghost" aria-label={`Ganti nama ${name}`} onClick={() => rename(path)}>✎</button>
              <button type="button" className="jf-btn jf-btn--ghost" aria-label={`Hapus ${name}`} onClick={() => erase(path)}>✕</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
