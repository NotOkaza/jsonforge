import { ElementNode } from "../element/ElementNode";
import { ElementRegistry } from "../element/ElementRegistry";
import { Container } from "../di/Container";
import { BindingService } from "../services/BindingService";
import { stripComments } from "./applyJson";
import { getRaw } from "./rawJson";

export interface ExportResult {
  json: Record<string, unknown>;
  text: string;
}

export class JsonUiExporter {
  public export(namespace: string, root: ElementNode): ExportResult {
    const raw = getRaw(root.properties);
    if (raw) return { json: JSON.parse(stripComments(raw)), text: raw };
    const out: Record<string, unknown> = { namespace };
    out[root.name] = this.exportNode(root, true);
    for (const child of this.collectControls(root)) {
      out[child.name] = this.exportNode(child, false);
    }
    const text = JSON.stringify(out, null, 2);
    return { json: out, text };
  }

  private exportNode(node: ElementNode, isRoot: boolean): Record<string, unknown> {
    const type = ElementRegistry.get().get(node.typeId);
    if (!type) return {};
    const props = this.normalizeProperties(node.properties);
    const result = type.toJsonUi(props);

    const bindings = Container.isBooted() ? Container.resolve<BindingService>(BindingService.NAME).get(node.id) : [];
    if (bindings.length > 0) result["bindings"] = bindings.map(b => this.exportBinding(b));

    if (isRoot && node.children.length > 0) {
      result["controls"] = node.children.map(child => ({ [child.name]: { type: child.typeId } }));
    } else if (!isRoot && node.children.length > 0) {
      result["controls"] = node.children.map(child => ({ [child.name]: { type: child.typeId } }));
    }
    return result;
  }

  private collectControls(root: ElementNode): ElementNode[] {
    const out: ElementNode[] = [];
    const walk = (node: ElementNode) => {
      for (const child of node.children) {
        out.push(child);
        walk(child);
      }
    };
    walk(root);
    return out;
  }

  private exportBinding(binding: object): Record<string, unknown> {
    // Everything but the editor's own id, so collection bindings survive.
    return Object.fromEntries(Object.entries(binding).filter(([key, value]) => key !== "id" && value !== undefined && value !== ""));
  }

  private normalizeProperties(input: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (key.startsWith("__") || value === undefined || value === null) continue;
      if (Array.isArray(value) && value.length === 0) continue;
      if (typeof value === "string" && value === "") continue;
      out[key] = value;
    }
    return out;
  }
}
