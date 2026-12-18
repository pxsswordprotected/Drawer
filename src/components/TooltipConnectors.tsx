import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getPageRoot } from '@/content/shadowRoot';
import { connectHighlight } from '@/content/connectorGeometry';
import { useDrawerStore } from '@/store/drawerStore';
import { useConnectorTuning, type ConnectorTuning } from '@/store/connectorTuning';

export interface ConnectorItem {
  key: string; // the tooltip's key
  highlightId: string;
  closing: boolean; // the tooltip is animating out: the line retracts
}

const FADE_LENGTH = 600; // px at which the distance fade reaches its full strength

let syncNow: (() => void) | null = null;
/** Re-aim every line now (call after a tooltip moved or resized, in the same commit) */
export function syncConnectors(): void {
  syncNow?.();
}

interface LayerProps {
  items: ConnectorItem[];
  hoverKey: string | null; // the pinned tooltip under the cursor, if any
}

/**
 * A line from each pinned notes tooltip to its highlight, in the page layer: the lines sit at page
 * positions like the tooltips and the highlights do, so scrolling moves all three together without
 * any script running. Geometry is written straight to the SVG (React would be a frame behind a
 * drag); it is re-measured on drag, scroll, resize and layout changes, which also covers highlights
 * inside fixed or inner-scrolling parts of a page. The lines paint under every tooltip.
 */
export const TooltipConnectors: React.FC<LayerProps> = ({ items, hoverKey }) => {
  const tuning = useConnectorTuning();
  const svgRef = useRef<SVGSVGElement>(null);
  const latest = useRef({ items, hoverKey, tuning });
  latest.current = { items, hoverKey, tuning };
  const frame = useRef(0);
  const observer = useRef<ResizeObserver | null>(null);

  const update = useCallback(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const { items: list, hoverKey: hovered, tuning: t } = latest.current;
    const root = getPageRoot();
    const origin = root.getBoundingClientRect();
    const hoveredKey = list.some((i) => i.key === hovered) ? hovered : null;

    // Rects in the page layer's space, which is where the lines are drawn
    const toLayer = (r: DOMRect) => ({
      left: r.left - origin.left,
      right: r.right - origin.left,
      top: r.top - origin.top,
      bottom: r.bottom - origin.top,
    });
    // Read everything first, then write: one layout, however many lines
    const measured = list.map((item) => {
      const panel = root.querySelector(`[data-tooltip-key="${item.key}"]`);
      if (!panel) return null;
      const marks = Array.from(
        document.querySelectorAll(`mark[data-highlight-id="${item.highlightId}"]`)
      ).flatMap((m) => Array.from(m.getClientRects()).filter((r) => r.height > 0));
      return connectHighlight(marks.map(toLayer), toLayer(panel.getBoundingClientRect()), t);
    });

    list.forEach((item, i) => {
      const g = svg.querySelector<SVGGElement>(`[data-connector="${item.key}"]`);
      if (!g) return;
      const shape = measured[i];
      g.style.visibility = shape ? 'visible' : 'hidden';
      if (!shape) return;
      const [halo, line, dot] = Array.from(g.children);
      halo.setAttribute('d', shape.d);
      line.setAttribute('d', shape.d);
      dot.setAttribute('cx', String(shape.start.x));
      dot.setAttribute('cy', String(shape.start.y));

      let opacity = t.opacity;
      if (hoveredKey) opacity = item.key === hoveredKey ? 1 : opacity * (1 - t.dimOthers / 100);
      opacity *= 1 - (t.distanceFade / 100) * Math.min(shape.length / FADE_LENGTH, 1);
      g.style.opacity = String(opacity);
    });
  }, []);

  const schedule = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      update();
    });
  }, [update]);

  // Every render: new lines, new values, a different hover
  useLayoutEffect(() => {
    update();
    // Tooltips change height as notes come and go: re-aim when they do
    observer.current?.disconnect();
    const root = getPageRoot();
    for (const item of items) {
      const panel = root.querySelector(`[data-tooltip-key="${item.key}"]`);
      if (panel) observer.current?.observe(panel);
    }
  });

  useEffect(() => {
    syncNow = update;
    observer.current = new ResizeObserver(schedule);
    const content = new ResizeObserver(schedule); // the page itself reflowed
    content.observe(document.documentElement);
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (syncNow === update) syncNow = null;
      observer.current?.disconnect();
      content.disconnect();
      window.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [update, schedule]);

  if (!tuning.enabled) return null;
  return (
    <svg
      ref={svgRef}
      aria-hidden
      width={1}
      height={1}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        overflow: 'visible',
        pointerEvents: 'none',
        zIndex: 999, // under every tooltip (1000+)
      }}
    >
      {items.map((item) => (
        <ConnectorLine key={item.key} item={item} hovered={item.key === hoverKey} tuning={tuning} />
      ))}
    </svg>
  );
};

interface LineProps {
  item: ConnectorItem;
  hovered: boolean;
  tuning: ConnectorTuning;
}

/** Halo, line, dot (in that order: `update` addresses them by position). Draws in from the highlight. */
const ConnectorLine: React.FC<LineProps> = ({ item, hovered, tuning: t }) => {
  const color = useDrawerStore(
    (s) => s.allHighlights.find((h) => h.id === item.highlightId)?.color ?? '#ffff02'
  );
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const show = drawn && !item.closing;
  const ms = show ? t.drawMs : t.exitMs;
  const delay = show ? t.drawDelayMs : 0;
  const ease = show ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'cubic-bezier(0.4, 0, 1, 1)';
  const stroke: React.CSSProperties = {
    strokeDasharray: 1,
    strokeDashoffset: show ? 0 : 1,
    filter: show ? 'blur(0px)' : `blur(${t.blur}px)`,
    transition: `stroke-dashoffset ${ms}ms ${ease} ${delay}ms, filter ${ms}ms ${ease} ${delay}ms, stroke-width 120ms`,
  };
  const width = t.width + (hovered ? t.hoverBoost : 0);

  return (
    <g data-connector={item.key} style={{ transition: 'opacity 120ms', visibility: 'hidden' }}>
      <path
        pathLength={1}
        fill="none"
        stroke={color}
        strokeOpacity={t.haloOpacity}
        strokeWidth={width + t.haloWidth}
        style={stroke}
      />
      <path pathLength={1} fill="none" stroke={color} strokeWidth={width} style={stroke} />
      <circle
        r={t.dotRadius}
        fill={color}
        style={{
          opacity: show ? 1 : 0,
          transition: `opacity ${ms}ms ${ease} ${show ? delay : ms / 2}ms`,
        }}
      />
    </g>
  );
};
