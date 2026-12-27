import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

interface ContextMenuApi {
  openContextMenu: (e: React.MouseEvent, items: ContextMenuItem[]) => void;
  openContextMenuAt: (anchor: HTMLElement, items: ContextMenuItem[]) => void;
  closeContextMenu: () => void;
}

const Ctx = createContext<ContextMenuApi>({
  openContextMenu: () => {},
  openContextMenuAt: () => {},
  closeContextMenu: () => {}
});

export const useContextMenu = () => useContext(Ctx);

export const ContextMenuProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const closeContextMenu = useCallback(() => setMenu(null), []);

  const openContextMenu = useCallback((e: React.MouseEvent, items: ContextMenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    const visible = items.filter(Boolean);
    if (visible.length === 0) return;

    const estW = 210;
    const estH = visible.length * 34 + 16;
    const x = Math.min(e.clientX, window.innerWidth - estW - 10);
    const y = Math.min(e.clientY, window.innerHeight - estH - 10);
    setMenu({ x: Math.max(8, x), y: Math.max(8, y), items: visible });
  }, []);

  const openContextMenuAt = useCallback((anchor: HTMLElement, items: ContextMenuItem[]) => {
    const visible = items.filter(Boolean);
    if (visible.length === 0) return;
    const rect = anchor.getBoundingClientRect();
    const estW = 210;
    const estH = visible.length * 34 + 16;
    const x = Math.min(rect.left, window.innerWidth - estW - 10);
    const y =
      rect.bottom + 6 + estH > window.innerHeight - 10
        ? Math.max(8, rect.top - estH - 6)
        : rect.bottom + 6;
    setMenu({ x: Math.max(8, x), y, items: visible });
  }, []);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    const onBlur = () => setMenu(null);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [menu]);

  return (
    <Ctx.Provider value={{ openContextMenu, openContextMenuAt, closeContextMenu }}>
      <div
        className="h-full w-full"
        onContextMenu={(e) => {
          // Suppress ugly default Chromium context menu everywhere
          e.preventDefault();
        }}
      >
        {children}
      </div>

      {menu && (
        <div
          ref={menuRef}
          className="hh-popover-surface fixed z-[100] min-w-[196px] overflow-hidden rounded-2xl p-1.5 select-none"
          style={{ left: menu.x, top: menu.y }}
        >
          {menu.items.map((item) => (
            <React.Fragment key={item.id}>
              {item.dividerBefore && (
                <div className="my-1 h-px" style={{ backgroundColor: 'var(--hh-border)' }} />
              )}
              <button
                type="button"
                disabled={item.disabled}
                onClick={() => {
                  setMenu(null);
                  item.onClick();
                }}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] font-medium transition disabled:opacity-40"
                style={{
                  color: item.danger ? 'var(--hh-red)' : 'var(--hh-fg)'
                }}
                onMouseEnter={(e) => {
                  if (!item.disabled) {
                    e.currentTarget.style.backgroundColor = item.danger
                      ? 'var(--hh-red-bg)'
                      : 'var(--hh-muted)';
                  }
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                <span className="flex items-center gap-2">
                  {item.icon && <span className="opacity-80">{item.icon}</span>}
                  <span>{item.label}</span>
                </span>
                {item.shortcut && (
                  <span
                    className="hh-code-font text-[10.5px]"
                    style={{ color: 'var(--hh-fg-subtle)' }}
                  >
                    {item.shortcut}
                  </span>
                )}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </Ctx.Provider>
  );
};
