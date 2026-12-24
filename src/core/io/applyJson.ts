import { Container } from "../di/Container";
import { ElementNode } from "../element/ElementNode";
import { ElementRegistry } from "../element/ElementRegistry";
import { BindingDescriptor, BindingService } from "../services/BindingService";
import { HistoryService } from "../services/HistoryService";
import { ProjectService } from "../services/ProjectService";
import { PropertyValue } from "../property/base/PropertyType";

type Json = Record<string, unknown>;
const STRUCTURAL = new Set(["type", "controls", "bindings"]);

/** JSON UI allows comments; JSON.parse does not. */
export function stripComments(text: string): string {
  return text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_m, str) => str ?? "");
}

/**
 * Writes edited JSON back into the tree as one undo step. Elements are matched
 * by name and only keys that differ from the current export are touched, so
 * editor-only properties survive. Anything that cannot be represented throws
 * instead of being dropped silently.
 */
export function applyJson(text: string): void {
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  const history = Container.resolve<HistoryService>(HistoryService.NAME);
  const bindingService = Container.resolve<BindingService>(BindingService.NAME);
  const registry = ElementRegistry.get();

  const data = JSON.parse(stripComments(text)) as Json;
  const root = project.getRoot();

  const existing = new Map<string, ElementNode>();
  const collect = (node: ElementNode) => {
    if (existing.has(node.name)) throw new Error(`Nama elemen ganda: ${node.name}. Ganti dulu di Pohon.`);
    existing.set(node.name, node);
    node.children.forEach(collect);
  };
  collect(root);

  const typeIds = [...registry.byCategory().values()].flat().map(t => t.metadata().id);
  const used = new Set<string>(["namespace"]);
  const bindingsNext = new Map<string, BindingDescriptor[]>();

  interface Plan { node: ElementNode; typeId: string; properties: Record<string, PropertyValue>; children: Plan[] }

  const build = (name: string, inline?: Json): Plan => {
    const top = data[name] as Json | undefined;
    const def = top ?? inline;
    if (!def) throw new Error(`Elemen "${name}" tidak ada definisinya.`);
    if (used.has(name)) throw new Error(`"${name}" dipakai lebih dari sekali.`);
    used.add(name);
    const type = def["type"];
    if (typeof type !== "string") throw new Error(`"${name}" tidak punya "type" (inherit "@" belum didukung).`);

    const old = existing.get(name);
    const oldType = old ? registry.get(old.typeId) : null;
    const oldOut = old && oldType
      ? oldType.toJsonUi(Object.fromEntries(Object.entries(old.properties).filter(([, v]) => v !== "" && !(Array.isArray(v) && v.length === 0))))
      : null;
    let typeId = old && oldOut?.["type"] === type ? old.typeId : undefined;
    typeId ??= typeIds.find(id => registry.get(id)?.metadata().jsonUiType === type);
    if (!typeId) throw new Error(`Tipe "${type}" belum didukung (${name}).`);

    const properties: Record<string, PropertyValue> = { ...(old?.properties ?? {}) };
    delete properties["__raw"];
    for (const key of Object.keys(oldOut ?? {})) {
      if (!STRUCTURAL.has(key) && !(key in def)) delete properties[key];
    }
    for (const [key, value] of Object.entries(def)) {
      if (STRUCTURAL.has(key)) continue;
      if (!oldOut || JSON.stringify(oldOut[key]) !== JSON.stringify(value)) properties[key] = value as PropertyValue;
    }

    const node = old ?? new ElementNode(typeId, name);
    const list = (def["bindings"] as Json[] | undefined) ?? [];
    bindingsNext.set(node.id, list.map((b, i) => ({ ...b, id: `${node.id}_${i}` }) as unknown as BindingDescriptor));

    const controls = (def["controls"] as Json[] | undefined) ?? [];
    const children = controls.flatMap(c => Object.entries(c).map(([child, body]) => build(child, body as Json)));
    return { node, typeId, properties, children };
  };

  const plan = build(root.name);
  const extra = Object.keys(data).filter(key => !used.has(key));
  if (extra.length) throw new Error(`Tidak terhubung ke "${root.name}": ${extra.join(", ")}`);
  const namespace = data["namespace"];

  interface State { node: ElementNode; typeId: string; properties: Record<string, PropertyValue>; bindings: BindingDescriptor[]; children: State[] }
  const snapshot = (node: ElementNode): State => ({
    node, typeId: node.typeId, properties: node.properties,
    bindings: bindingService.get(node.id), children: node.children.map(snapshot)
  });
  const target = (p: Plan): State => ({
    node: p.node, typeId: p.typeId, properties: p.properties,
    bindings: bindingsNext.get(p.node.id) ?? [], children: p.children.map(target)
  });
  const restore = (s: State) => {
    s.node.typeId = s.typeId;
    s.node.properties = s.properties;
    bindingService.set(s.node.id, s.bindings);
    s.node.children = [];
    for (const child of s.children) {
      restore(child);
      s.node.addChild(child.node);
    }
  };

  const before = snapshot(root);
  const after = target(plan);
  const oldNamespace = project.getMeta().namespace;
  history.execute({
    label: "Edit JSON",
    apply: () => {
      restore(after);
      if (typeof namespace === "string" && namespace) project.setNamespace(namespace);
      project.markDirty();
    },
    revert: () => {
      restore(before);
      project.setNamespace(oldNamespace);
      project.markDirty();
    }
  });
}
