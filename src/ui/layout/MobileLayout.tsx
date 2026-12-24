import { ReactNode, useState } from "react";
import { DockId } from "./DockLayout";

const TABS: Array<{ id: DockId; label: string }> = [
  { id: "manager", label: "Manager" },
  { id: "canvas", label: "Canvas" },
  { id: "toolbox", label: "Tambah" },
  { id: "hierarchy", label: "Pohon" },
  { id: "properties", label: "Properti" },
  { id: "textures", label: "Tekstur" },
  { id: "bindings", label: "Binding" },
  { id: "json", label: "JSON" },
  { id: "preview", label: "Preview" }
];

interface Props {
  panels: Record<DockId, { title: string; content: ReactNode }>;
}

export function MobileLayout({ panels }: Props) {
  const [active, setActive] = useState<DockId>("canvas");
  // A tab mounts on first visit, then stays, so startup stays light.
  const [visited, setVisited] = useState<Set<DockId>>(() => new Set<DockId>(["canvas"]));
  return (
    <div className="jf-mobile">
      <div className="jf-mobile__stack">
        {TABS.map(tab => (
          // Panels stay mounted so zoom, scroll and tree state survive a tab switch.
          <div key={tab.id} className={"jf-mobile__page" + (tab.id === active ? " jf-mobile__page--active" : "")}>
            {visited.has(tab.id) && panels[tab.id].content}
          </div>
        ))}
      </div>
      <nav className="jf-mobile__tabs">
        {TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            className={"jf-mobile__tab" + (tab.id === active ? " jf-mobile__tab--active" : "")}
            onClick={() => {
              setActive(tab.id);
              setVisited(seen => new Set(seen).add(tab.id));
            }}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
