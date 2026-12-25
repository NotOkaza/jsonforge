import { ReactNode, useEffect, useState } from "react";
import { useMobileTab } from "../../state/mobileTab";
import { DockId } from "./DockLayout";
import { PageActive } from "../../hooks/useLive";

const TABS: Array<{ id: DockId; label: string }> = [
  { id: "canvas", label: "Canvas" },
  { id: "toolbox", label: "Tambah" },
  { id: "hierarchy", label: "Pohon" },
  { id: "properties", label: "Properti" },
  { id: "textures", label: "Tekstur" },
  { id: "bindings", label: "Binding" },
  { id: "manager", label: "Manager" },
  { id: "json", label: "JSON" },
  { id: "preview", label: "Preview" }
];

interface Props {
  panels: Record<DockId, { title: string; content: ReactNode }>;
}

export function MobileLayout({ panels }: Props) {
  const active = useMobileTab(s => s.active);
  // A tab mounts on first visit, then stays, so startup stays light.
  const [visited, setVisited] = useState<Set<DockId>>(() => new Set<DockId>([active]));
  useEffect(() => setVisited(seen => new Set(seen).add(active)), [active]);
  return (
    <div className="jf-mobile">
      <div className="jf-mobile__stack">
        {TABS.map(tab => (
          // Panels stay mounted so zoom, scroll and tree state survive a tab switch.
          <div key={tab.id} className={"jf-mobile__page" + (tab.id === active ? " jf-mobile__page--active" : "")}>
            <PageActive.Provider value={tab.id === active}>
              {visited.has(tab.id) && panels[tab.id].content}
            </PageActive.Provider>
          </div>
        ))}
      </div>
      <nav className="jf-mobile__tabs">
        {TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            className={"jf-mobile__tab" + (tab.id === active ? " jf-mobile__tab--active" : "")}
            onClick={() => useMobileTab.setState({ active: tab.id })}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
