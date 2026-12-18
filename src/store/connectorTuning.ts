import { create } from 'zustand';

// TEMPORARY: live-tunable look of the lines between pinned notes tooltips and their highlights.
// Delete this file, ConnectorTuner.tsx and its mount in ContentApp once the values are settled.
export const CONNECTOR_DEFAULTS = {
  enabled: true,
  curve: 0.35, // control-point reach, fraction of the distance (0 = straight)
  markGap: 1, // px between the highlight's edge and the line
  tooltipInset: 4, // px the line runs under the tooltip
  width: 1.5, // px
  opacity: 0.85,
  haloWidth: 4, // px added to the line's width for the soft casing
  haloOpacity: 0.25,
  dotRadius: 2.5, // px, 0 = no dot
  drawMs: 220, // draw-in
  drawDelayMs: 60, // draw-in starts this long after the tooltip pins
  exitMs: 110, // retract on unpin
  blur: 0, // px of blur while drawing in / out
  dimOthers: 50, // % the other lines fade while one tooltip is hovered
  hoverBoost: 0.5, // px the hovered tooltip's line thickens
  distanceFade: 0, // % a 600px-long line fades (scaled by length)
};

export type ConnectorTuning = typeof CONNECTOR_DEFAULTS;

interface ConnectorTuningStore extends ConnectorTuning {
  set: (patch: Partial<ConnectorTuning>) => void;
  reset: () => void;
}

export const useConnectorTuning = create<ConnectorTuningStore>((set) => ({
  ...CONNECTOR_DEFAULTS,
  set: (patch) => set(patch),
  reset: () => set(CONNECTOR_DEFAULTS),
}));
