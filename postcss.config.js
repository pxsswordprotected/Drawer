import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

// The UI renders inside a host page, and `rem` resolves against the page's <html> font-size
// (a shadow root doesn't change that). Pages with `html { font-size: 62.5% }` would shrink every
// Tailwind spacing and size to 62.5%, so emit px at the browser default of 16px per rem instead.
const remToPx = () => ({
  postcssPlugin: 'rem-to-px',
  Declaration(decl) {
    if (!decl.value.includes('rem')) return;
    decl.value = decl.value.replace(/(-?\d*\.?\d+)rem\b/g, (_, n) => `${parseFloat(n) * 16}px`);
  },
});
remToPx.postcss = true;

export default {
  plugins: [tailwindcss, remToPx, autoprefixer],
};
