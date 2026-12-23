import puppeteer from 'puppeteer-core';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
const dist = resolve('dist');
const profile = mkdtempSync(join(tmpdir(), 'dx-'));
const server = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<p>web</p>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const web = `http://127.0.0.1:${server.address().port}/a`;
const browser = await puppeteer.launch({ executablePath: '/Applications/Helium.app/Contents/MacOS/Helium', userDataDir: profile, headless: true, ignoreDefaultArgs: ['--disable-extensions'], args: [`--load-extension=${dist}`, `--disable-extensions-except=${dist}`] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
try {
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('background.js'));
  const page = await browser.newPage();
  await page.goto(`chrome-extension://${new URL(sw.url()).host}/library.html`);
  await page.evaluate(async (web) => { const pos = { startXPath: '', endXPath: '', startOffset: 0, endOffset: 0, textContext: { before: '', after: '' } }; const h = (id, url) => ({ id, url, pageTitle: 'Page ' + id, text: 'q' + id, color: '#ffff02', timestamp: +id, position: pos, notes: [] });
    await chrome.storage.local.set({ 'h:1': h('1', web), 'h:2': h('2', 'https://example.com/b'), 'f:a': { id: 'a', name: 'Alpha', timestamp: 1 }, 'f:b': { id: 'b', name: 'Beta folder', timestamp: 2 }, 'f:c': { id: 'c', name: 'Gamma', timestamp: 3 }, ['p:' + web]: 'a' }); }, web);
  const keys = await page.evaluate(async () => Object.keys(await chrome.storage.local.get(null)));
  await sleep(600);
  const tab = await browser.newPage(); tab.on('pageerror', (e) => errors.push(e.message)); tab.on('console', (m) => m.type() === 'error' && errors.push(m.text())); await tab.setViewport({ width: 1280, height: 800 }); await sleep(1500); await tab.goto(web).catch(async () => { await sleep(1000); await tab.goto(web); }); await sleep(800);
  const logo = await tab.waitForFunction(() => document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('svg.lucide-gallery-vertical-end'));
  await logo.asElement().click(); await sleep(1500);
  const R = `document.getElementById('drawer-extension-root').shadowRoot`;
  const labels = () => tab.evaluate(`[...${R}.querySelectorAll('[data-folder-label], [data-folder-header]')].filter((e) => e.offsetParent).map((e) => e.innerText.replace(/\\n+/g, ' '))`);
  const box = (sel, n) => tab.evaluate(`(() => { const e = [...${R}.querySelectorAll('${sel}')].filter((x) => x.offsetParent)[${n}]; const r = e.getBoundingClientRect(); return { x: r.x + 40, y: r.y + r.height / 2 + (e.matches('[data-folder-label]') ? 6 : 0) }; })()`);
  const right = async (sel, n) => { const b = await box(sel, n); await tab.mouse.click(b.x, b.y, { button: 'right' }); await sleep(200); };
  const menu = () => tab.evaluate(`(() => { const m = ${R}.querySelector('[data-context-menu]'); if (!m) return null; let o = 1; for (let e = m; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; const r = m.getBoundingClientRect(); const top = ${R}.elementFromPoint(r.x + 20, r.y + 20); return { items: [...m.querySelectorAll('button')].map((b) => b.querySelector('span')?.textContent ?? b.textContent).join('/'), opacity: +o.toFixed(2), onTop: !!top?.closest('[data-context-menu]') }; })()`);
  const itemBox = (i) => tab.evaluate(`(() => { const r = ${R}.querySelectorAll('[data-context-menu] button')[${i}].getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; })()`);
  const nameScale = (sel, n) => tab.evaluate(`(() => { const t = [...${R}.querySelectorAll('${sel}')].filter((x) => x.offsetParent)[${n}].querySelector('[data-folder-title]'); const s = getComputedStyle(t).transform; return s === 'none' ? 1 : +new DOMMatrix(s).a.toFixed(2); })()`);
  const stored = () => page.evaluate(async () => Object.values(Object.fromEntries(Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('f:')))).map((f) => f.name).join(','));

  console.log('primary labels', await labels());
  await right('[data-folder-label]', 0); console.log('label menu', JSON.stringify(await menu()));
  let p = await itemBox(0); await tab.mouse.click(p.x, p.y); await sleep(200); await tab.keyboard.type('Renamed'); await tab.keyboard.press('Enter'); await sleep(400);
  console.log('after rename', await labels(), '|', await stored(), '| drawer still open', await tab.evaluate(`!!${R}.querySelector('[data-drawer-visible]')`));
  await right('[data-folder-label]', 0); p = await itemBox(1); await tab.mouse.move(p.x, p.y); await tab.mouse.down(); await sleep(600); console.log('label held 0.6s scale', await nameScale('[data-folder-label]', 0)); await tab.mouse.up(); await sleep(600); console.log('released scale', await nameScale('[data-folder-label]', 0)); await tab.keyboard.press('Escape');
  await right('[data-folder-label]', 1); console.log('menu on unfiled label', JSON.stringify(await menu()));

  // folders view
  await tab.evaluate(`${R}.querySelector('button[aria-label="Folders"]').click()`); await sleep(800);
  console.log('folders view', await labels(), '| red icons on folders', await tab.evaluate(`[...${R}.querySelectorAll('[data-folder-header]')].filter((h) => h.querySelector('svg.text-danger')).length`));
  await tab.evaluate(`[...${R}.querySelectorAll('[data-folder-header]')].find((h) => h.textContent.startsWith('Renamed')).click()`); await sleep(400);
  console.log('page remove icons in open folder', await tab.evaluate(`[...${R}.querySelectorAll('[data-folder-page] button')].length`));
  await right('[data-folder-header]', 1); console.log('menu on a dimmed folder', JSON.stringify(await menu())); await tab.keyboard.press('Escape'); await sleep(200);
  await right('[data-folder-header]', 1); p = await itemBox(0); await tab.mouse.click(p.x, p.y); await sleep(200); await tab.keyboard.type('Beta two'); await tab.keyboard.press('Enter'); await sleep(400); console.log('renamed in folders view', await stored());
  await right('[data-folder-header]', 1); p = await itemBox(1); await tab.mouse.move(p.x, p.y); await tab.mouse.down(); await sleep(900); console.log('held 0.9s scale', await nameScale('[data-folder-header]', 1)); await sleep(500); await tab.mouse.up(); await sleep(400); console.log('after full hold', await stored(), '| open folder still shows', (await labels())[0]);

  // the library sidebar shrinks too
  await page.bringToFront(); await page.setViewport({ width: 1280, height: 800 }); await page.reload(); await page.waitForSelector('[data-folder-row]'); await sleep(500);
  const row = await (await page.$$('[data-folder-row]'))[2].boundingBox(); await page.mouse.click(row.x + 60, row.y + 16, { button: 'right' }); await sleep(200);
  const del = await (await page.$$('[data-context-menu] button'))[1].boundingBox(); await page.mouse.move(del.x + 20, del.y + 10); await page.mouse.down(); await sleep(700);
  console.log('library held 0.7s', await page.$$eval('[data-folder-row] [data-folder-title]', (e) => e.map((t) => getComputedStyle(t).transform).filter((t) => t !== 'none').map((t) => +new DOMMatrix(t).a.toFixed(2)))); await page.mouse.up();
  console.log('errors', errors);
} finally { await browser.close(); server.close(); rmSync(profile, { recursive: true, force: true }); }
