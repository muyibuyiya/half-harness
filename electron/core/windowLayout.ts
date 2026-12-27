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

/**
 * Computes new window bounds when expanding the right drawer outward so the
 * chat pane keeps its width whenever screen workArea allows.
 * If the window would overflow the right edge of the display workArea, it
 * shifts left up to workArea.x before capping width at workArea.width.
 */
export function computeOutwardExpandBounds(
  current: WindowRect,
  workArea: WindowRect,
  drawerWidth: number
): { next: WindowRect; expandedBy: number } {
  const safeDrawer = Math.max(0, Math.round(drawerWidth));
  const targetWidth = Math.min(workArea.width, current.width + safeDrawer);
  let nextX = current.x;
  const rightEdge = workArea.x + workArea.width;
  if (nextX + targetWidth > rightEdge) {
    nextX = Math.max(workArea.x, rightEdge - targetWidth);
  }
  const next: WindowRect = {
    x: Math.round(nextX),
    y: current.y,
    width: Math.round(targetWidth),
    height: current.height
  };
  return {
    next,
    expandedBy: Math.max(0, next.width - current.width)
  };
}

/**
 * Restores window bounds after closing an outward-expanded right drawer.
 * If the user hasn't manually resized the window significantly, restores the
 * exact pre-expand x & width; otherwise shrinks by the original expanded delta.
 */
export function computeOutwardCollapseBounds(
  current: WindowRect,
  saved: SavedWindowExpansion,
  minWidth = 960
): WindowRect {
  const widthDeltaFromExpanded = Math.abs(current.width - saved.expanded.width);
  if (widthDeltaFromExpanded <= 24) {
    return {
      x: saved.before.x,
      y: current.y,
      width: Math.max(minWidth, saved.before.width),
      height: current.height
    };
  }
  const expandedBy = Math.max(0, saved.expanded.width - saved.before.width);
  return {
    x: current.x,
    y: current.y,
    width: Math.max(minWidth, current.width - expandedBy),
    height: current.height
  };
}
