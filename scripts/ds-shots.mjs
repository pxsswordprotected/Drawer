/**
 * Screenshots every UI state of the built extension, so the design migration can be compared before
 * and after. Fixture pages, stored data and dates are fixed, so two runs of one build match.
 *
 *   npm run build:extension && node scripts/ds-shots.mjs <out-dir>
 *
 * BROWSER_PATH: a Chromium that still accepts --load-extension (branded Chrome does not).
 * ONLY: a regular expression; capture just the file names that match it.
 * EXT_DIR: the built extension to load (default dist), e.g. a build of an older commit.
 * GEOMETRY=1: also write <state>.json with every UI element's box and paint, for exact comparisons.
 */
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const out = resolve(process.argv[2] ?? 'design-shots');
const browserPath = process.env.BROWSER_PATH ?? '/Applications/Helium.app/Contents/MacOS/Helium';
const PORT = 4987; // fixed: the URL is shown in the library and stored with each highlight
const WIDTH = 1280;
const HEIGHT = 800;
const LOGO = { x: WIDTH - 46, y: HEIGHT - 46 };
const DRAWER_CLIP = { x: 640, y: 280, width: 640, height: 520 };
const LOGO_CLIP = { x: 1180, y: 700, width: 100, height: 100 };

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const paragraphs = [
  'Most of the cost of a bad tool is paid in thoughts we never get to the point of having.',
  'Issues should move at the speed of thought, so every action is one keystroke away.',
  'A better way of juxtaposing two passages led to a new concept, and the concept to a new tool.',
  'What would you have learned to do with it by now?',
];

const fixture = (
  bg,
  fg
) => `<!doctype html><meta charset="utf-8"><title>The Cost of a Thought</title>
<style>body{margin:0;background:${bg};color:${fg};font:18px/1.6 Georgia,serif}
main{width:560px;padding:48px}h1{font-size:28px}p{margin:0 0 24px}</style>
<main><h1>The Cost of a Thought</h1>${paragraphs.map((p, i) => `<p id="p${i}">${p}</p>`).join('')}</main>`;

const pages = {
  light: fixture('#ffffff', '#1a1a1a'),
  dark: fixture('#0b0b0c', '#e8e8e8'),
  other: fixture('#f3ead8', '#3a2f1e'), // the page shown in the link preview
};

const at = (day, hour) => new Date(2026, 4, day, hour).getTime();
const emptyPosition = {
  startXPath: '',
  endXPath: '',
  startOffset: 0,
  endOffset: 0,
  textContext: { before: '', after: '' },
};
const highlight = (id, url, pageTitle, text, color, day, notes = []) => ({
  id,
  url,
  pageTitle,
  text,
  color,
  timestamp: at(day, 9),
  position: emptyPosition,
  notes: notes.map((note, i) => ({ id: `${id}-n${i}`, text: note, timestamp: at(day, 10 + i) })),
});

const linear = 'https://linear.example.app/how-linear-builds-software';
const essays = 'https://essays.example.com/augmenting-human-intellect';

function seed(url) {
  const highlights = [
    highlight('h1', url, 'The Cost of a Thought', paragraphs[0], '#ffff02', 1, [
      'Good line. The cost is invisible.',
      'Compare with the pencil-and-brick experiment.',
    ]),
    highlight('h2', url, 'The Cost of a Thought', paragraphs[1], '#1780fd', 2),
    highlight(
      'h3',
      linear,
      'How Linear Builds Software',
      'Triage is where most backlogs go to die.',
      '#E91E63',
      3,
      ['Check whether this matches how the product works.']
    ),
    highlight(
      'h4',
      linear,
      'How Linear Builds Software',
      'Roadmaps are just projects sorted by date.',
      '#7c4bf5',
      4
    ),
    highlight(
      'h5',
      essays,
      'Augmenting Human Intellect: A Conceptual Framework, 1962',
      'The executive work of deciding what to do next.',
      '#FF9800',
      5
    ),
  ];
  return {
    ...Object.fromEntries(highlights.map((h) => [`h:${h.id}`, h])),
    'f:folder-1': { id: 'folder-1', name: 'Reading', timestamp: at(1, 8) },
    [`p:${essays}`]: 'folder-1',
  };
}

const server = createServer((req, res) => {
  const page = pages[req.url.slice(1)];
  res.writeHead(page ? 200 : 404, { 'content-type': 'text/html' });
  res.end(page ?? '');
});
await new Promise((done) => server.listen(PORT, '127.0.0.1', done));

const scratch = mkdtempSync(join(tmpdir(), 'ds-shots-'));
const badBackup = join(scratch, 'bad-backup.json');
writeFileSync(badBackup, 'not a backup');
const extension = resolve(process.env.EXT_DIR ?? 'dist');
const browser = await puppeteer.launch({
  executablePath: browserPath,
  userDataDir: join(scratch, 'profile'),
  headless: true,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [
    `--load-extension=${extension}`,
    `--disable-extensions-except=${extension}`,
    `--window-size=${WIDTH},${HEIGHT}`,
  ],
  env: { ...process.env, TZ: 'UTC' },
});

const taken = [];
const failed = [];
try {
  const target = await browser.waitForTarget((t) => t.type() === 'service_worker', {
    timeout: 15000,
  });
  const worker = await target.worker();
  const extensionId = new URL(target.url()).host;
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await (
    await page.createCDPSession()
  ).send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: scratch,
  });

  const store = (items) =>
    worker.evaluate(async (items) => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set(items);
    }, items);

  // Elements of the overlay (shadow root) or, on the library page, of the document
  const find = (selector, text) =>
    page.evaluate(
      (selector, text) => {
        const root = document.getElementById('drawer-extension-root')?.shadowRoot ?? document;
        const el = [...root.querySelectorAll(selector)].find(
          (e) => !text || e.textContent.trim() === text || e.getAttribute('aria-label') === text
        );
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (!r.width || getComputedStyle(el).visibility === 'hidden') return null;
        return {
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
          left: r.x,
          top: r.y,
          width: r.width,
          height: r.height,
        };
      },
      selector,
      text
    );
  const need = async (selector, text) => {
    for (let i = 0; i < 40; i++) {
      const box = await find(selector, text);
      if (box) return box;
      await sleep(100);
    }
    throw new Error(`not found: ${selector} ${text ?? ''}`);
  };
  const click = async (selector, text, options) => {
    const box = await need(selector, text);
    await page.mouse.click(box.x, box.y, options);
    await sleep(500);
  };
  const away = async () => {
    await page.mouse.move(4, HEIGHT - 4);
    await sleep(500);
  };
  // A blinking caret would differ between runs
  const hideCaret = () =>
    page.evaluate(() => {
      const root = document.getElementById('drawer-extension-root')?.shadowRoot ?? document.head;
      const style = document.createElement('style');
      style.textContent = '*{caret-color:transparent!important}';
      root.appendChild(style);
    });

  const load = async (url) => {
    await page.mouse.up().catch(() => {});
    await page.keyboard.up('Meta');
    // The first navigation can be aborted while the extension is still starting
    await page.goto(url, { waitUntil: 'load' }).catch(async () => {
      await sleep(1000);
      await page.goto(url, { waitUntil: 'load' });
    });
    await sleep(1200);
    if (!url.startsWith('chrome-extension:')) await need('svg.lucide-gallery-vertical-end'); // the logo
    await hideCaret();
    await away();
  };

  // Clipped captures default to reaching beyond the viewport, which loses position:fixed UI
  const capture = (clip) =>
    page.screenshot({ captureBeyondViewport: false, ...(clip ? { clip } : {}) });

  // What each state is about. A capture that looks the same with it hidden did not show it.
  const subjectOf = (name) => {
    if (prefix === 'library') return 'body';
    if (/logo/.test(name)) return 'svg.lucide-gallery-vertical-end';
    if (/add-button/.test(name)) return '[data-selection-plus-icon]';
    if (/tooltip/.test(name)) return '[data-highlight-tooltip]';
    if (/title-hint/.test(name)) return '[data-page-hint]';
    if (/page-menu/.test(name)) return '[data-page-menu]';
    if (/link-preview/.test(name)) return '[data-page-preview]';
    if (/toolbar/.test(name)) return 'button[aria-label="Settings"]';
    return '[data-drawer]';
  };
  const hide = (selector) =>
    page.evaluate((selector) => {
      const root = document.getElementById('drawer-extension-root')?.shadowRoot ?? document;
      const el = root.querySelector(selector);
      el.style.setProperty('transition', 'none', 'important');
      el.style.setProperty('opacity', '0', 'important');
    }, selector);

  // Every element of the UI (not the fixture page around it), keyed by its place in the tree
  const geometry = () =>
    page.evaluate(() => {
      const root = document.getElementById('drawer-extension-root')?.shadowRoot ?? document.body;
      const rows = [];
      const walk = (el, path) => {
        if (/^(STYLE|LINK|SCRIPT)$/.test(el.tagName)) return;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        const round = (n) => Math.round(n * 10) / 10;
        rows.push({
          path,
          is: `${el.tagName.toLowerCase()} ${el.getAttribute('class') ?? ''}`.slice(0, 140),
          text: el.childElementCount ? '' : el.textContent.slice(0, 24),
          box: [round(r.x), round(r.y), round(r.width), round(r.height)],
          paint: [
            s.color,
            s.backgroundColor,
            s.borderRadius,
            s.boxShadow,
            s.borderTopWidth === '0px' ? '' : `${s.borderTopWidth} ${s.borderTopColor}`,
            `${s.fontSize}/${s.lineHeight}/${s.fontWeight}`,
          ],
        });
        [...el.children].forEach((child, i) => walk(child, `${path}.${i}`));
      };
      [...root.children].forEach((child, i) => walk(child, String(i)));
      return JSON.stringify(rows);
    });

  let prefix = '';
  let currentUrl = '';
  const shot = async (name, clip, run, data) => {
    const file = `${prefix}-${name}.png`;
    if (process.env.ONLY && !new RegExp(process.env.ONLY).test(file)) return;
    try {
      await store(data ?? seed(currentUrl));
      await load(currentUrl);
      await run();
      if (process.env.GEOMETRY) writeFileSync(join(out, `${prefix}-${name}.json`), await geometry());
      const image = Buffer.from(await capture(clip));
      await hide(subjectOf(name));
      await sleep(100);
      if (image.equals(Buffer.from(await capture(clip)))) {
        throw new Error(`${subjectOf(name)} is not painted in the capture`);
      }
      writeFileSync(join(out, file), image);
      taken.push(file);
    } catch (error) {
      failed.push(`${file}: ${error.message}`);
    }
  };

  const openDrawer = async () => {
    await page.mouse.click(LOGO.x, LOGO.y);
    await need('[data-drawer-visible]');
    await away();
    await sleep(700);
  };
  const toolbar = async (label) => {
    await openDrawer();
    await click('button', label);
    await away();
  };
  // The drawer is short: bring the header into view before pointing at it
  const header = async (url) => {
    const selector = `[data-page-header][data-page-url="${url}"]`;
    await need(selector);
    await page.evaluate((selector) => {
      const root = document.getElementById('drawer-extension-root').shadowRoot;
      root.querySelector(selector).scrollIntoView({ block: 'center' });
    }, selector);
    await sleep(500);
    return need(selector);
  };
  const selectText = async (id) => {
    const box = await page.$eval(`#${id}`, (el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = range.getClientRects();
      const first = rects[0];
      const last = rects[rects.length - 1];
      return {
        x1: first.left + 1,
        y1: first.top + first.height / 2,
        x2: last.right - 1,
        y2: last.top + last.height / 2,
      };
    });
    await page.mouse.move(box.x1, box.y1);
    await page.mouse.down();
    await page.mouse.move(box.x2, box.y2, { steps: 12 });
    await page.mouse.up();
    await sleep(600);
  };
  const hoverMark = async () => {
    const mark = await page.$eval('#p0 mark', (el) => {
      const r = el.getClientRects()[0];
      return { x: r.left + 40, y: r.top + r.height / 2 };
    });
    await page.mouse.move(mark.x, mark.y, { steps: 4 });
    await need('[data-highlight-tooltip]');
    await sleep(900);
  };

  mkdirSync(out, { recursive: true });

  for (const theme of ['light', 'dark']) {
    prefix = theme;
    currentUrl = `http://127.0.0.1:${PORT}/${theme}`;

    await shot('01-logo-idle', LOGO_CLIP, async () => {});
    await shot('02-logo-hover', LOGO_CLIP, async () => {
      await page.mouse.move(LOGO.x, LOGO.y);
      await sleep(600);
    });
    await shot('03-logo-pressed', LOGO_CLIP, async () => {
      await page.mouse.move(LOGO.x, LOGO.y);
      await page.mouse.down();
      await sleep(600);
    });
    await shot('04-logo-dragged', DRAWER_CLIP, async () => {
      await page.mouse.move(LOGO.x, LOGO.y);
      await page.mouse.down();
      await page.mouse.move(LOGO.x - 240, LOGO.y - 160, { steps: 10 });
      await sleep(600);
    });
    await shot('05-selection-add-button', null, async () => {
      await selectText('p2');
      await need('[data-selection-plus-icon]');
    });
    await shot('06-tooltip', null, hoverMark);
    await shot('07-tooltip-pinned', null, async () => {
      await hoverMark();
      const tip = await need('[data-highlight-tooltip]');
      await page.mouse.move(tip.left + tip.width / 2, tip.top + 10, { steps: 6 });
      await page.mouse.down();
      await page.mouse.move(tip.left + tip.width / 2 + 220, tip.top + 160, { steps: 10 });
      await page.mouse.up();
      await need('[data-tooltip-pinned]');
      await away();
      await sleep(800);
    });
    await shot('08-drawer-empty', DRAWER_CLIP, openDrawer, {});
    await shot(
      '09-drawer-empty-error',
      DRAWER_CLIP,
      async () => {
        await toolbar('Toggle export mode');
      },
      {}
    );
    await shot('10-drawer-list', DRAWER_CLIP, async () => {
      await openDrawer();
      // The current page's group opens by itself; fold it to show the plain list
      const h = await header(currentUrl);
      await page.mouse.click(h.x, h.y);
      await away();
    });
    await shot('11-drawer-group-expanded', DRAWER_CLIP, openDrawer);
    await shot('12-drawer-highlight-expanded', DRAWER_CLIP, async () => {
      await openDrawer();
      await click('[data-expanded="false"]');
      await need('[data-expanded="true"]');
      await away();
      await sleep(600);
    });
    await shot('13-drawer-title-hint', DRAWER_CLIP, async () => {
      await openDrawer();
      const h = await header(linear);
      await page.mouse.move(h.left + 40, h.y);
      await page.mouse.move(h.left + 44, h.y);
      await need('[data-page-hint]');
      await sleep(300);
    });
    await shot('14-drawer-page-menu', DRAWER_CLIP, async () => {
      await openDrawer();
      const h = await header(linear);
      await page.mouse.click(h.left + 40, h.y, { button: 'right' });
      await need('[data-page-menu]');
      await away();
    });
    await shot('15-drawer-folders', DRAWER_CLIP, async () => {
      await toolbar('Folders');
      await need('[data-folder-list]');
    });
    await shot('16-drawer-settings', DRAWER_CLIP, async () => {
      await toolbar('Settings');
      await need('button', 'Delete all');
    });
    await shot('17-toolbar-hover', DRAWER_CLIP, async () => {
      await openDrawer();
      const b = await need('button', 'Settings');
      await page.mouse.move(b.x, b.y);
      await sleep(400);
    });
    await shot('18-settings-restore-error', DRAWER_CLIP, async () => {
      await toolbar('Settings');
      await need('button', 'Restore');
      const input = await page.$('pierce/input[type=file]');
      await input.uploadFile(badBackup);
      await need('p.text-danger, p.text-error'); // text-error: builds from before the migration
      await sleep(400);
    });
    await shot('19-settings-backup-success', DRAWER_CLIP, async () => {
      await toolbar('Settings');
      await click('button', 'Backup');
      await away();
    });
    await shot('20-delete-all-held', DRAWER_CLIP, async () => {
      await toolbar('Settings');
      const b = await need('button', 'Delete all');
      await page.mouse.move(b.x, b.y);
      await page.mouse.down();
      await sleep(250);
      // Freeze the hold fill at 600 of its 1000ms: every run shows one frame, and nothing is deleted
      await page.evaluate(() => {
        for (const a of document
          .getElementById('drawer-extension-root')
          .shadowRoot.getAnimations()) {
          a.pause();
          a.currentTime =
            a.transitionProperty === 'clip-path' ? 600 : a.effect.getComputedTiming().endTime;
        }
      });
    });
    await shot('21-export-select', DRAWER_CLIP, async () => {
      await toolbar('Toggle export mode');
      await need('button', 'Next');
    });
    await shot('22-export-options', DRAWER_CLIP, async () => {
      await toolbar('Toggle export mode');
      await click('button', 'Next');
      await need('button', 'Download');
      await away();
    });
    const other = `http://127.0.0.1:${PORT}/other`;
    const withOther = {
      ...seed(currentUrl),
      'h:h6': highlight('h6', other, 'A Preview Page', paragraphs[0], '#4CAF50', 1),
    };
    await shot(
      '23-link-preview',
      null,
      async () => {
        // The background only has a thumbnail of a page once a highlight was saved on it
        // Reduced motion here, so the thumbnail isn't taken halfway through the mark's draw-in
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        await load(other);
        await selectText('p2');
        await page.keyboard.press('Enter');
        await sleep(2500);
        await page.emulateMediaFeatures([]);
        await load(currentUrl);
        await openDrawer();
        const h = await header(other);
        await page.keyboard.down('Meta');
        await page.mouse.move(h.left + 40, h.y);
        await page.mouse.move(h.left + 44, h.y);
        await need('[data-page-preview]');
        await sleep(800);
      },
      withOther
    );
  }

  prefix = 'library';
  currentUrl = `chrome-extension://${extensionId}/library.html`;
  const data = () => seed(`http://127.0.0.1:${PORT}/light`);
  await shot('01-list', null, async () => need('[aria-current]'), data());
  await shot(
    '02-selected',
    null,
    async () => {
      await click('nav button span', 'The Cost of a Thought');
      await need('textarea');
      await away();
    },
    data()
  );
  await shot(
    '03-note-focused',
    null,
    async () => {
      await click('nav button span', 'The Cost of a Thought');
      const note = await page.evaluateHandle(() =>
        [...document.querySelectorAll('textarea')].find((t) => t.value.startsWith('Good line'))
      );
      await note.click();
      await sleep(400);
      await away();
    },
    data()
  );
  await shot(
    '04-scope-open',
    null,
    async () => {
      await click('button[data-scope="Highlights"]');
      await away();
    },
    data()
  );
  for (const [name, scope] of [
    ['05-scope-notes', 'Notes'],
    ['06-scope-pages', 'Pages'],
  ]) {
    await shot(
      name,
      null,
      async () => {
        await click('button[data-scope="Highlights"]');
        await click(`button[data-scope="${scope}"]`);
        await away();
        await sleep(800); // the pill's text settles after it closes
      },
      data()
    );
  }
  await shot('07-empty', null, async () => sleep(400), {});
} finally {
  await browser.close();
  server.close();
  rmSync(scratch, { recursive: true, force: true });
}

console.log(`${taken.length} screenshots in ${out}`);
if (failed.length) {
  console.log(`${failed.length} states not captured:\n  ${failed.join('\n  ')}`);
  process.exitCode = 1;
}
