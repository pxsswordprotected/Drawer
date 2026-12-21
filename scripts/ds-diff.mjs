/**
 * Compares two screenshot folders from ds-shots.mjs: how many pixels differ per state, and where.
 *   node scripts/ds-diff.mjs design-baseline design-after
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const [before, after] = process.argv.slice(2);
if (!before || !after) {
  console.error('usage: node scripts/ds-diff.mjs <before-dir> <after-dir>');
  process.exit(2);
}

const browser = await puppeteer.launch({
  executablePath: process.env.BROWSER_PATH ?? '/Applications/Helium.app/Contents/MacOS/Helium',
  headless: true,
});
const page = await browser.newPage();
const data = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;
let changed = 0;

for (const name of readdirSync(before)
  .filter((f) => f.endsWith('.png'))
  .sort()) {
  const other = join(after, name);
  if (!existsSync(other)) {
    console.log(`${name}  missing from ${after}`);
    changed++;
    continue;
  }
  const result = await page.evaluate(
    async (a, b) => {
      const pixels = async (src) => {
        const image = await createImageBitmap(await (await fetch(src)).blob());
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [x, y] = [await pixels(a), await pixels(b)];
      if (x.width !== y.width || x.height !== y.height) return { size: true };
      let count = 0;
      let max = 0;
      let box = [x.width, x.height, 0, 0];
      for (let i = 0; i < x.data.length; i += 4) {
        const delta = Math.max(...[0, 1, 2].map((c) => Math.abs(x.data[i + c] - y.data[i + c])));
        if (!delta) continue;
        const px = (i / 4) % x.width;
        const py = Math.floor(i / 4 / x.width);
        count++;
        max = Math.max(max, delta);
        box = [
          Math.min(box[0], px),
          Math.min(box[1], py),
          Math.max(box[2], px),
          Math.max(box[3], py),
        ];
      }
      return { count, max, box };
    },
    data(join(before, name)),
    data(other)
  );
  if (result.size) console.log(`${name}  size differs`);
  else if (result.count)
    console.log(
      `${name}  ${result.count} px, max channel delta ${result.max}, box ${result.box.join(',')}`
    );
  if (result.size || result.count) changed++;
}

await browser.close();
console.log(`${changed} states differ`);
