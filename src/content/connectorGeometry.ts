import type { Rect } from './tooltipGeometry';

export interface Point {
  x: number;
  y: number;
}

export interface ConnectorShape {
  d: string; // SVG path, same coordinate space as the rects it was built from
  start: Point; // where it leaves the highlight
  length: number; // straight distance between the two ends
}

export interface ConnectorOptions {
  curve: number; // control-point reach as a fraction of the distance: 0 is a straight line
  markGap: number; // px between the highlight's edge and the start of the line
  tooltipInset: number; // px the line runs under the tooltip, so it never stops short of its edge
}

const CORNER = 12; // keeps the end off the tooltip's rounded corners

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** Squared distance from a point to a rect (0 inside) */
function distanceSq(p: Point, r: Rect): number {
  const dx = p.x - clamp(p.x, r.left, r.right);
  const dy = p.y - clamp(p.y, r.top, r.bottom);
  return dx * dx + dy * dy;
}

/**
 * A line from the highlight to the tooltip. A highlight is one rect per line of text; the line leaves
 * from the rect nearest the tooltip, at the edge that faces it, and arrives at the tooltip's facing
 * edge. Both ends leave their edge head-on, so a curve reads as one smooth S. Null when the tooltip
 * sits over the highlight (nothing to connect).
 */
export function connectHighlight(
  marks: Rect[],
  tooltip: Rect,
  { curve, markGap, tooltipInset }: ConnectorOptions
): ConnectorShape | null {
  if (marks.length === 0) return null;
  const center = { x: (tooltip.left + tooltip.right) / 2, y: (tooltip.top + tooltip.bottom) / 2 };
  let mark = marks[0];
  let best = distanceSq(center, mark);
  for (const r of marks) {
    const d = distanceSq(center, r);
    if (d < best) {
      best = d;
      mark = r;
    }
  }

  let a: Point; // on the highlight
  let da: Point; // direction it leaves the highlight
  let b: Point; // on the tooltip
  let db: Point; // direction it leaves the tooltip (toward the highlight)

  if (tooltip.top >= mark.bottom) {
    const x = clamp(center.x, mark.left, mark.right);
    a = { x, y: mark.bottom + markGap };
    da = { x: 0, y: 1 };
    b = {
      x: clamp(x, tooltip.left + CORNER, tooltip.right - CORNER),
      y: tooltip.top + tooltipInset,
    };
    db = { x: 0, y: -1 };
  } else if (tooltip.bottom <= mark.top) {
    const x = clamp(center.x, mark.left, mark.right);
    a = { x, y: mark.top - markGap };
    da = { x: 0, y: -1 };
    b = {
      x: clamp(x, tooltip.left + CORNER, tooltip.right - CORNER),
      y: tooltip.bottom - tooltipInset,
    };
    db = { x: 0, y: 1 };
  } else if (tooltip.left >= mark.right) {
    const y = clamp(center.y, mark.top, mark.bottom);
    a = { x: mark.right + markGap, y };
    da = { x: 1, y: 0 };
    b = {
      x: tooltip.left + tooltipInset,
      y: clamp(y, tooltip.top + CORNER, tooltip.bottom - CORNER),
    };
    db = { x: -1, y: 0 };
  } else if (tooltip.right <= mark.left) {
    const y = clamp(center.y, mark.top, mark.bottom);
    a = { x: mark.left - markGap, y };
    da = { x: -1, y: 0 };
    b = {
      x: tooltip.right - tooltipInset,
      y: clamp(y, tooltip.top + CORNER, tooltip.bottom - CORNER),
    };
    db = { x: 1, y: 0 };
  } else {
    return null;
  }

  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const reach = curve * length;
  const c1 = { x: a.x + da.x * reach, y: a.y + da.y * reach };
  const c2 = { x: b.x + db.x * reach, y: b.y + db.y * reach };
  const f = (n: number) => Math.round(n * 100) / 100;
  return {
    d: `M${f(a.x)} ${f(a.y)}C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(b.x)} ${f(b.y)}`,
    start: a,
    length,
  };
}
