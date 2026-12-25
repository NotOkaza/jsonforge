import { useState } from "react";

export interface MenuItem { label: string; run(): void; disabled?: boolean }

/** Three dot button with a dropdown; fixed positioning so panels do not clip it. */
export function Menu({ items, label = "Menu" }: { items: MenuItem[]; label?: string }) {
  const [at, setAt] = useState<{ right: number; top?: number; bottom?: number } | null>(null);
  return (
    <>
      <button type="button" className="jf-btn jf-btn--ghost jf-menu__button" aria-label={label} aria-haspopup="menu"
        onClick={e => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          const right = Math.max(4, window.innerWidth - r.right);
          // Opens upwards when the button sits in the lower half.
          setAt(r.top > window.innerHeight / 2 ? { right, bottom: window.innerHeight - r.top + 4 } : { right, top: r.bottom + 4 });
        }}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
          <circle cx="9" cy="3.5" r="1.7" /><circle cx="9" cy="9" r="1.7" /><circle cx="9" cy="14.5" r="1.7" />
        </svg>
      </button>
      {at && (
        <div className="jf-menu__backdrop" onClick={e => { e.stopPropagation(); setAt(null); }} onPointerDown={e => e.stopPropagation()}>
          <div className="jf-menu" role="menu" style={at}>
            {items.map(item => (
              <button type="button" role="menuitem" key={item.label} disabled={item.disabled}
                onClick={e => { e.stopPropagation(); setAt(null); item.run(); }}>{item.label}</button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
