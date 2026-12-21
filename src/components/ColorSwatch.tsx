import { HIGHLIGHT_COLORS, isMetalColor } from '@/shared/constants';
import { text } from '@/design/tokens';

export const COLOR_OPTIONS = [
  { name: 'Yellow', value: HIGHLIGHT_COLORS.yellow },
  { name: 'Green', value: HIGHLIGHT_COLORS.green },
  { name: 'Orange', value: HIGHLIGHT_COLORS.orange },
  { name: 'Blue', value: HIGHLIGHT_COLORS.blue },
  { name: 'Pink', value: HIGHLIGHT_COLORS.pink },
  { name: 'Purple', value: HIGHLIGHT_COLORS.purple },
  { name: 'Metal', value: HIGHLIGHT_COLORS.metal },
] as const;

/** The metal swatch: fine horizontal brushing, a diagonal sheen, and the top-to-bottom light of the page's metal.
 * The rgba values are that painted material (light and shade), not interface colors. */
const metalSwatchImage = (color: string) =>
  `repeating-linear-gradient(180deg, rgba(0,0,0,0.07) 0 1px, transparent 1px 3px), linear-gradient(69deg, transparent 15%, rgba(255,255,255,0.45) 38%, transparent 58%, rgba(0,0,0,0.14) 82%), linear-gradient(180deg, color-mix(in srgb, ${color}, white 22%), ${color} 55%, color-mix(in srgb, ${color}, black 16%))`;

/** Inline style of a highlighter-stroke swatch button of `size` px */
export const highlighterStyle = (color: string, isSelected: boolean, size = 20) => ({
  width: `${size}px`,
  height: `${size}px`,
  backgroundColor: 'transparent',
  backgroundImage: isMetalColor(color) ? metalSwatchImage(color) : `linear-gradient(175deg, ${color} 20%, color-mix(in srgb, ${color}, white 30%) 50%, ${color} 80%), linear-gradient(83.4deg, ${color}, color-mix(in srgb, ${color}, white 20%) 4%, color-mix(in srgb, ${color}, white 10%) 96%, ${color})`,
  backgroundSize: '100% 100%',
  borderRadius: '0.1em 0.5em 0.15em 0.4em / 0.5em 0.1em 0.4em 0.15em',
  boxShadow: `1px 1px 3px color-mix(in srgb, ${color}, transparent 85%)`,
  outline: isSelected ? `2px solid ${text.primary}` : 'none',
  outlineOffset: '2px',
  border: 'none',
  padding: 0,
});
