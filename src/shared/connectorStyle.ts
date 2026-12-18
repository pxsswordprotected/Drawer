// Look of the lines between pinned notes tooltips and their highlights.
export const CONNECTOR_STYLE = {
  curve: 0.15, // control-point reach, fraction of the distance (0 = straight)
  markGap: 1, // px between the highlight's edge and the line
  tooltipInset: 14, // px the line runs under the tooltip
  width: 1.25, // px
  opacity: 0.6,
  haloWidth: 4, // px added to the line's width for the soft casing
  haloOpacity: 0,
  dotRadius: 2, // px, 0 = no dot
  drawMs: 0, // draw-in
  drawDelayMs: 60, // draw-in starts this long after the tooltip pins
  exitMs: 150, // retract on unpin
  blur: 6, // px of blur while drawing in / out
  dimOthers: 70, // % the other lines fade while one tooltip is hovered
  hoverBoost: 0, // px the hovered tooltip's line thickens
  distanceFade: 50, // % a 600px-long line fades (scaled by length)
};

export type ConnectorStyle = typeof CONNECTOR_STYLE;
