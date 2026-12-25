import { ChangeEvent, useRef, useState } from "react";
import JSZip from "jszip";
import { readWorkspace, saveWorkspace, step } from "../../core/json/workspace";
import { useProjectStore } from "../../state/projectStore";
import { useMobileTab } from "../../state/mobileTab";
import { Menu } from "../Menu";
import { useJsonSelection } from "../../state/jsonSelection";
import { Container } from "../../core/di/Container";
import { TextureService, texturePath } from "../../core/services/TextureService";
import { useTextureList } from "../../hooks/useTextureList";

const IMAGE = /\.(png|jpe?g)$/i;

const imagePath = (folder: string, path: string) => {
  const at = path.search(/(^|\/)textures\//);
  if (at >= 0) return path.slice(at).replace(/^\//, "");
  return (folder.includes("textures/") ? folder : "textures/ui/") + path;
};

const clean = (path: string) => path.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\//, "");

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
  const [importing, setImporting] = useState(false);
  const { files, active } = readWorkspace();
  const textures = useTextureList().filter(t => t.source === "user");
  const images = new Map(textures.map(t => [texturePath(t.name), t]));
  const all = [...Object.keys(files), ...images.keys()].sort();
  const service = () => Container.resolve<TextureService>(TextureService.NAME);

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
      save(f => { f[path] = "{\n}"; }, path);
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
        const texture = images.get(old);
        if (texture) {
          void service().rename(texture.id, next + (IMAGE.test(next) ? "" : IMAGE.exec(old)?.[0] ?? ""));
          return;
        }
        const moved = (k: string) => (k === old || (isFolder && k.startsWith(old)) ? next + k.slice(old.length) : k);
        if (isFolder) for (const [path, t] of images) if (path.startsWith(old)) void service().rename(t.id, moved(path));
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
        for (const [path, t] of images) if (path === target || (name.endsWith("/") && path.startsWith(target))) void service().remove(t.id);
        if (images.has(target)) return;
        save(f => { for (const k of Object.keys(f)) if (k === target || (name.endsWith("/") && k.startsWith(target))) delete f[k]; });
      }
    });
  };

  const add = async (found: Array<[string, string]>, pictures: Array<[string, Blob]>, skipped: number) => {
    if (found.length) save(f => {
      for (const [path, text] of found) {
        let target = folder + clean(path);
        for (let i = 2; target in f; i++) target = folder + clean(path).replace(/(\.json)?$/, `_${i}.json`);
        f[target] = text || "{}";
      }
    });
    for (const [path, blob] of pictures) {
      const target = imagePath(folder, clean(path));
      const type = /\.png$/i.test(path) ? "image/png" : "image/jpeg";
      await service().upload(new File([blob], target, { type }), target);
    }
    setNote([pictures.length ? `${pictures.length} texture masuk.` : "", skipped ? `${skipped} file lain dilewati.` : ""].join(" ").trim());
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = "";
    const json = list.filter(f => f.name.endsWith(".json"));
    const pictures = list.filter(f => IMAGE.test(f.name));
    await add(
      await Promise.all(json.map(async f => [f.webkitRelativePath || f.name, await f.text()] as [string, string])),
      pictures.map(f => [f.webkitRelativePath || f.name, f] as [string, Blob]),
      list.length - json.length - pictures.length
    );
  };

  const pickZip = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const zip = await JSZip.loadAsync(file);
      const items = Object.values(zip.files).filter(f => !f.dir);
      const json = items.filter(f => f.name.endsWith(".json"));
      const pictures = items.filter(f => IMAGE.test(f.name));
      await add(
        await Promise.all(json.map(async f => [f.name, await f.async("string")] as [string, string])),
        await Promise.all(pictures.map(async f => [f.name, await f.async("blob")] as [string, Blob])),
        items.length - json.length - pictures.length
      );
    } catch {
      setNote("File zip tidak bisa dibaca.");
    }
  };

  return (
    <div className="jf-panel jf-jsondoc">
      <div className="jf-bar">
        {folder && <button type="button" className="jf-btn jf-btn--ghost jf-back" aria-label="Kembali" onClick={() => setFolder(folder.replace(/[^/]+\/$/, ""))}>←</button>}
        <span className="jf-bar__grow">/{folder} · {all.filter(p => !p.endsWith("/")).length} file</span>
        <Menu items={[
          { label: "File baru", run: newFile },
          { label: "Folder baru", run: newFolder },
          { label: "Import", run: () => setImporting(true) },
          { label: "Urungkan", run: () => step("undo") },
          { label: "Ulangi", run: () => step("redo") }
        ]} />
        <input ref={inputs.files} type="file" multiple hidden onChange={pick} />
        <input ref={inputs.zip} type="file" accept=".zip,.mcpack,.mcaddon" hidden onChange={pickZip} />
        <input ref={inputs.dir} type="file" multiple hidden onChange={pick} {...{ webkitdirectory: "" }} />
      </div>
      {note && <div className="jf-panel__hint">{note}</div>}
      <div className="jf-jsondoc__list">
        {[...folders].map(name => (
          <div key={name} className="jf-jsondoc__file">
            <button type="button" className="jf-jsondoc__row" onClick={() => setFolder(`${folder}${name}/`)}>📁 {name}</button>
            <Menu label={`Opsi ${name}`} items={[{ label: "Ganti nama", run: () => rename(`${name}/`) }, { label: "Hapus", run: () => erase(`${name}/`) }]} />
          </div>
        ))}
        {here.map(name => {
          const path = folder + name;
          const texture = images.get(path);
          return (
            <div key={path} className="jf-jsondoc__file">
              <button type="button" className={"jf-jsondoc__row" + (path === active ? " jf-jsondoc__row--on" : "")}
                onClick={() => texture ? setNote(`${name}: ${texture.width}×${texture.height}, pakai "${path.replace(IMAGE, "")}"`) : open(path)}>
                {texture ? <img src={texture.url} alt="" width={16} height={16} style={{ objectFit: "contain", imageRendering: "pixelated", verticalAlign: "middle" }} /> : "📄"} {name}</button>
              <Menu label={`Opsi ${name}`} items={[{ label: "Ganti nama", run: () => rename(name) }, { label: "Hapus", run: () => erase(name) }]} />
            </div>
          );
        })}
      </div>
      {importing && (
        <div className="jf-modal__backdrop" onClick={() => setImporting(false)}>
          <div className="jf-modal__shell jf-dialog" onClick={e => e.stopPropagation()}>
            <strong>Import</strong>
            {([["ZIP", inputs.zip], ["Folder", inputs.dir], ["File", inputs.files]] as const).map(([label, input]) => (
              <button type="button" key={label} className="jf-btn jf-btn--ghost" onClick={() => { input.current?.click(); setImporting(false); }}>{label}</button>
            ))}
          </div>
        </div>
      )}
      {dialog && <Dialog ask={dialog} close={() => setDialog(null)} />}
    </div>
  );
}
