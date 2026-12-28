import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface PopoverOption {
  value: string;
  label: string;
  group?: string;
  description?: string;
  badge?: string;
  icon?: React.ReactNode;
}

/**
 * Custom glass/paper rounded Popover selector — completely replaces ugly native browser <select>.
 */
export const PopoverMenu: React.FC<{
  value: string;
  options: PopoverOption[];
  placeholder?: string;
  searchable?: boolean;
  align?: 'left' | 'right';
  direction?: 'up' | 'down';
  widthClass?: string;
  triggerClassName?: string;
  maxLabelWidthClass?: string;
  icon?: React.ReactNode;
  emptyAction?: { label: string; onClick: () => void };
  onChange: (value: string) => void;
}> = ({
  value,
  options,
  placeholder = '请选择',
  searchable = false,
  align = 'left',
  direction = 'up',
  widthClass = 'w-64',
  triggerClassName = '',
  maxLabelWidthClass = 'max-w-[180px]',
  icon,
  emptyAction,
  onChange
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = rootRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;
    let resolvedDir = direction;
    if (direction === 'up' && spaceAbove < 240 && spaceBelow > spaceAbove) {
      resolvedDir = 'down';
    } else if (direction === 'down' && spaceBelow < 240 && spaceAbove > spaceBelow) {
      resolvedDir = 'up';
    }

    const next: React.CSSProperties = { position: 'fixed', zIndex: 2000 };
    if (resolvedDir === 'up') {
      next.bottom = Math.max(8, window.innerHeight - rect.top + 8);
    } else {
      next.top = Math.max(8, rect.bottom + 6);
    }
    if (align === 'right') {
      next.right = Math.max(8, window.innerWidth - rect.right);
    } else {
      next.left = Math.max(8, rect.left);
    }
    setMenuStyle(next);
  }, [align, direction]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
        setQuery('');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };
    const onScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, updatePosition]);

  const selected = options.find((o) => o.value === value);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? options.filter(
          (o) =>
            o.label.toLowerCase().includes(q) ||
            (o.group && o.group.toLowerCase().includes(q)) ||
            (o.description && o.description.toLowerCase().includes(q))
        )
      : options;

    const map = new Map<string, PopoverOption[]>();
    for (const item of filtered) {
      const key = item.group ?? '';
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return Array.from(map.entries());
  }, [options, query]);

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium transition ${triggerClassName}`}
        style={{
          backgroundColor: open ? 'var(--hh-muted)' : 'transparent',
          color: 'var(--hh-fg-secondary)'
        }}
        onMouseEnter={(e) => {
          if (!open) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
        }}
        onMouseLeave={(e) => {
          if (!open) e.currentTarget.style.backgroundColor = 'transparent';
        }}
      >
        {icon}
        <span className={`${maxLabelWidthClass} truncate`}>{selected?.label ?? placeholder}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 opacity-65 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            className={`hh-popover-surface ${widthClass} overflow-hidden rounded-2xl p-1.5`}
            style={menuStyle}
          >
          {searchable && options.length > 5 && (
            <div
              className="mb-1.5 flex items-center gap-1.5 rounded-xl px-2.5 py-1.5"
              style={{ backgroundColor: 'var(--hh-muted)' }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-fg-subtle)' }} />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索…"
                className="w-full bg-transparent text-[12px] outline-none"
                style={{ color: 'var(--hh-fg)' }}
              />
            </div>
          )}

          <div className="max-h-64 overflow-y-auto">
            {grouped.length === 0 ? (
              <div className="px-3 py-4 text-center text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                <div>暂无可选项</div>
                {emptyAction && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      emptyAction.onClick();
                    }}
                    className="mt-2 rounded-full px-3 py-1 text-[11.5px] font-medium"
                    style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
                  >
                    {emptyAction.label}
                  </button>
                )}
              </div>
            ) : (
              grouped.map(([groupName, items]) => (
                <div key={groupName} className="mb-1 last:mb-0">
                  {groupName && (
                    <div
                      className="px-2.5 py-1 text-[10.5px] font-semibold"
                      style={{ color: 'var(--hh-fg-subtle)' }}
                    >
                      {groupName}
                    </div>
                  )}
                  {items.map((item) => {
                    const isSelected = item.value === value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => {
                          onChange(item.value);
                          setOpen(false);
                          setQuery('');
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] transition"
                        style={{
                          backgroundColor: isSelected ? 'var(--hh-accent-soft)' : 'transparent',
                          color: isSelected ? 'var(--hh-accent)' : 'var(--hh-fg)'
                        }}
                        onMouseEnter={(e) => {
                          if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--hh-muted)';
                        }}
                        onMouseLeave={(e) => {
                          if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {item.icon}
                          <div className="min-w-0">
                            <div className="truncate font-medium">{item.label}</div>
                            {item.description && (
                              <div
                                className="truncate text-[10.5px]"
                                style={{ color: 'var(--hh-fg-muted)' }}
                              >
                                {item.description}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.badge && (
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[10px]"
                              style={{ backgroundColor: 'var(--hh-muted)', color: 'var(--hh-fg-muted)' }}
                            >
                              {item.badge}
                            </span>
                          )}
                          {isSelected && <Check className="h-3.5 w-3.5" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
