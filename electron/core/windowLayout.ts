export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SavedWindowExpansion {
  before: WindowRect;
  expanded: WindowRect;
}

/** Prefer a narrow drawer over reflowing the conversation. All native bounds are DIP. */
export function computeOutwardExpandBounds(
  current: WindowRect, workArea: WindowRect, drawerWidth: number, zoom = 1, minDelta = 128
): { next: WindowRect; expandedBy: number } {
  const delta = Math.round(drawerWidth * zoom);
  const room = Math.min(workArea.width, workArea.x + workArea.width - current.x) - current.width;
  const minimum = Math.max(1, Math.round(minDelta * zoom));
  const expandedBy = Number.isSafeInteger(delta) && delta >= minimum && room >= minimum
    ? Math.min(room, delta) : 0;
  return { next: { ...current, width: current.width + expandedBy }, expandedBy };
}

export function computeOutwardCollapseBounds(
  current: WindowRect, saved: SavedWindowExpansion, minWidth = 960
): WindowRect {
  const delta = saved.expanded.width - saved.before.width;
  return { ...current, width: Math.max(minWidth, current.width - delta) };
}

/** Electron 44 preserves the Windows origin but rounds the extent outwards
 * at fractional DPI. Start one DIP inside and check the actual bounds after applying. */
export function writableBounds(rect: WindowRect, scale: number): WindowRect {
  if (Number.isInteger(scale)) return rect;
  return { ...rect, width: rect.width - 1, height: rect.height - 1 };
}
