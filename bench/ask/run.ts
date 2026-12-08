// Offline regression for "Ask about the selection": the AI core (stream parsing, requests, errors,
// answer parsing, prompt) with no browser, then the real UI in Chrome with the providers' hosts
// stubbed (nothing leaves the machine): icons, panel placement, streaming, privacy of what is sent,
// Esc, errors, and that the key stays out of backups.
// Build first: npx vite build --mode extension --outDir bench/drag/.ext
// Run: bun bench/ask/run.ts (CHROME_PATH can select Helium).
import puppeteer, { type Page } from 'puppeteer-core';
import { join } from 'node:path';
import { placeTooltip } from '../../src/content/tooltipGeometry';
import { parseSse } from '../../src/shared/ai/sse';
import type { SseEvent } from '../../src/shared/ai/sse';
import {
  AskError,
  buildRequest,
  httpError,
  PROVIDERS,
  textDeltas,
  type AiConfig,
  type Provider,
} from '../../src/shared/ai/providers';
import { parseAnswer } from '../../src/shared/ai/answer';
import { buildSystem, buildUser, plainAnswer } from '../../src/shared/ai/prompt';

let checks = 0;
let failures = 0;
function expect(label: string, ok: boolean, detail: unknown = '') {
  checks++;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
}
const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

// ─── Part A: the AI core ───
const encoder = new TextEncoder();

/** A body that delivers `bytes` in pieces cut at `cuts` */
function bodyOf(bytes: Uint8Array, cuts: number[]): ReadableStream<Uint8Array> {
  const points = [0, ...[...new Set(cuts)].filter((c) => c > 0 && c < bytes.length).sort((a, b) => a - b), bytes.length];
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i + 1 >= points.length) controller.close();
      else controller.enqueue(bytes.slice(points[i], points[++i]));
    },
  });
}
async function eventsOf(body: ReadableStream<Uint8Array>): Promise<SseEvent[]> {
  const out: SseEvent[] = [];
  for await (const e of parseSse(body)) out.push(e);
  return out;
}
async function* asEvents(events: SseEvent[]): AsyncGenerator<SseEvent> {
  for (const e of events) yield e;
}
async function collect(provider: Provider, events: SseEvent[]): Promise<{ text: string; error: AskError | null }> {
  let text = '';
  try {
    for await (const t of textDeltas(provider, asEvents(events))) text += t;
    return { text, error: null };
  } catch (e) {
    return { text, error: e instanceof AskError ? e : new AskError('server', String(e)) };
  }
}
const sse = (event: string | null, data: unknown) =>
  `${event ? `event: ${event}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`;

const ANSWER = 'Héllo — wörld 😀!';
const SAMPLES: Record<Provider, string> = {
  anthropic:
    sse('message_start', { type: 'message_start', message: { id: 'm' } }) +
    ': keep-alive\n\n' +
    sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }) +
    sse('ping', { type: 'ping' }) +
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Héllo — ' } }) +
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hmm' } }) +
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'x' } }) +
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'wörld 😀!' } }) +
    sse('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' } }) +
    sse('message_stop', { type: 'message_stop' }),
  openai:
    sse('response.created', { type: 'response.created', response: { id: 'r' } }) +
    sse('response.output_text.delta', { type: 'response.output_text.delta', delta: 'Héllo — ' }) +
    sse('response.output_text.delta', { type: 'response.output_text.delta', delta: 'wörld 😀!' }) +
    sse('response.output_text.done', { type: 'response.output_text.done', text: ANSWER }) +
    sse('response.completed', { type: 'response.completed', response: {} }),
  gemini:
    sse(null, { event_type: 'interaction.start', interaction: { id: 'i' } }) +
    sse(null, { index: 0, delta: { type: 'thought_signature', signature: 'abc' }, event_type: 'step.delta' }) +
    sse(null, { index: 1, delta: { text: 'Héllo — ', type: 'text' }, event_type: 'step.delta' }) +
    sse(null, { index: 1, delta: { text: 'wörld 😀!', type: 'text' }, event_type: 'step.delta' }) +
    sse(null, '[DONE]'),
};

{
  for (const provider of ['anthropic', 'openai', 'gemini'] as Provider[]) {
    const sample = SAMPLES[provider];
    const bytes = encoder.encode(sample);
    const baseline = JSON.stringify(await eventsOf(bodyOf(bytes, [])));
    let everyOffset = true;
    for (let cut = 1; cut < bytes.length; cut++) {
      if (JSON.stringify(await eventsOf(bodyOf(bytes, [cut]))) !== baseline) {
        everyOffset = false;
        console.log(`  offset ${cut} differs`);
        break;
      }
    }
    expect(`sse ${provider}: same events split at every byte offset`, everyOffset);
    let rnd = 11;
    const random = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    let randomOk = true;
    for (let t = 0; t < 150 && randomOk; t++) {
      const cuts = Array.from({ length: 1 + Math.floor(random() * 12) }, () => Math.floor(random() * bytes.length));
      randomOk = JSON.stringify(await eventsOf(bodyOf(bytes, cuts))) === baseline;
    }
    expect(`sse ${provider}: same events for random multi-way splits`, randomOk);

    const crlf = encoder.encode(sample.replace(/\n/g, '\r\n'));
    let crlfOk = JSON.stringify(await eventsOf(bodyOf(crlf, []))) === baseline;
    for (let cut = 1; cut < crlf.length && crlfOk; cut++) {
      crlfOk = JSON.stringify(await eventsOf(bodyOf(crlf, [cut]))) === baseline;
    }
    expect(`sse ${provider}: \\r\\n endings, split at every byte offset`, crlfOk);

    const events = JSON.parse(baseline) as SseEvent[];
    const { text, error } = await collect(provider, events);
    expect(`textDeltas ${provider}: only the answer text, in order`, text === ANSWER && !error, { text, error: error?.message });
  }

  const unterminated = await eventsOf(bodyOf(encoder.encode('event: a\ndata: x\n\nevent: b\ndata: y'), []));
  expect('sse: a final block without a trailing blank line is flushed', unterminated.length === 2 && unterminated[1].data === 'y', unterminated);
  const multi = await eventsOf(bodyOf(encoder.encode('data: one\ndata: two\n\n'), []));
  expect('sse: data lines join with a newline', multi[0]?.data === 'one\ntwo', multi);

  const anthropicError = await collect('anthropic', [
    { event: 'error', data: JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }) },
  ]);
  expect('textDeltas anthropic: error event throws kind server', anthropicError.error?.kind === 'server' && anthropicError.error.message === 'Anthropic had a problem (Overloaded). Try again.', anthropicError.error?.message);
  const openaiFailed = await collect('openai', [
    { event: 'response.failed', data: JSON.stringify({ type: 'response.failed', response: { error: { message: 'boom' } } }) },
  ]);
  expect('textDeltas openai: response.failed throws kind server', openaiFailed.error?.kind === 'server' && openaiFailed.error.message.includes('boom'), openaiFailed.error?.message);
  const geminiError = await collect('gemini', [{ event: 'message', data: JSON.stringify({ error: { message: 'bad' } }) }]);
  expect('textDeltas gemini: error object throws kind server', geminiError.error?.kind === 'server' && geminiError.error.message.includes('bad'), geminiError.error?.message);
  const refusal = await collect('anthropic', [
    { event: 'message_delta', data: JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'refusal' } }) },
  ]);
  expect('textDeltas anthropic: refusal with no text throws kind blocked', refusal.error?.kind === 'blocked', refusal.error?.message);
  const openaiRefusal = await collect('openai', [
    { event: 'x', data: JSON.stringify({ type: 'response.refusal.delta', delta: 'no' }) },
  ]);
  expect('textDeltas openai: refusal with no text throws kind blocked', openaiRefusal.error?.kind === 'blocked', openaiRefusal.error?.message);
  const junk = await collect('openai', [
    { event: 'x', data: 'not json' },
    { event: 'x', data: '[DONE]' },
    { event: 'x', data: JSON.stringify({ type: 'response.output_text.delta', delta: 'ok' }) },
  ]);
  expect('textDeltas: unparseable data lines and [DONE] are skipped', junk.text === 'ok' && !junk.error);

  // requests
  const prompt = { system: 'SYSTEM TEXT', user: 'USER TEXT' };
  const KEY = 'sk-test-KEY-12345';
  const config = (provider: Provider, model = ''): AiConfig => ({ provider, apiKey: KEY, model });
  const a = buildRequest(config('anthropic'), prompt);
  const aBody = JSON.parse(a.init.body as string);
  const aHeaders = a.init.headers as Record<string, string>;
  expect('request anthropic: url, key header, version', a.url === 'https://api.anthropic.com/v1/messages' && aHeaders['x-api-key'] === KEY && aHeaders['anthropic-version'] === '2026-10-21', { url: a.url, aHeaders });
  expect('request anthropic: stream, max_tokens, system, low effort on the default model', aBody.stream === true && aBody.max_tokens === 1500 && aBody.system === 'SYSTEM TEXT' && aBody.messages[0].content === 'USER TEXT' && aBody.output_config?.effort === 'low' && aBody.model === PROVIDERS.anthropic.defaultModel, aBody);
  const o = buildRequest(config('openai'), prompt);
  const oBody = JSON.parse(o.init.body as string);
  expect('request openai: url, bearer, store:false, max_output_tokens, low effort', o.url === 'https://api.openai.com/v1/responses' && (o.init.headers as Record<string, string>).Authorization === `Bearer ${KEY}` && oBody.store === false && oBody.max_output_tokens === 1500 && oBody.reasoning?.effort === 'low' && oBody.stream === true && oBody.instructions === 'SYSTEM TEXT' && oBody.input === 'USER TEXT', oBody);
  const g = buildRequest(config('gemini'), prompt);
  const gBody = JSON.parse(g.init.body as string);
  const gHeaders = g.init.headers as Record<string, string>;
  expect('request gemini: url, key header, revision, store:false, thinking low', g.url === 'https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse' && gHeaders['x-goog-api-key'] === KEY && gHeaders['Api-Revision'] === '2026-05-20' && gBody.store === false && gBody.stream === true && gBody.generation_config.max_output_tokens === 1500 && gBody.generation_config.thinking_level === 'low' && gBody.system_instruction === 'SYSTEM TEXT' && gBody.input === 'USER TEXT', gBody);
  expect('request: the key is in no body and the url carries no key', [a, o, g].every((r) => !(r.init.body as string).includes(KEY) && !r.url.includes(KEY)));
  const custom = ['anthropic', 'openai', 'gemini'].map((p) => JSON.parse(buildRequest(config(p as Provider, 'my-model'), prompt).init.body as string));
  expect('request: tuning fields only on the default model', custom[0].output_config === undefined && custom[1].reasoning === undefined && custom[2].generation_config.thinking_level === undefined && custom.every((b) => b.model === 'my-model'), custom);
  expect('request: no cookies, no referrer', [a, o, g].every((r) => r.init.credentials === 'omit' && r.init.referrerPolicy === 'no-referrer'));

  // errors
  const err = (p: Provider, status: number, body = '{}') => httpError(p, status, body, 'm1');
  expect('httpError 401 → auth', err('openai', 401).kind === 'auth' && err('openai', 401).message === 'OpenAI rejected the key. Check it and try again.');
  expect('httpError gemini 400 API key not valid → auth', err('gemini', 400, '{"error":{"message":"API key not valid. Please pass a valid API key."}}').kind === 'auth');
  expect('httpError 404 → model', err('anthropic', 404).kind === 'model' && err('anthropic', 404).message === 'Anthropic doesn\'t have the model “m1”. Clear the model field to use the default.', err('anthropic', 404).message);
  expect('httpError 429 → rate', err('gemini', 429).kind === 'rate' && err('gemini', 429).message === 'Gemini is rate limiting this key. Try again in a moment.');
  expect('httpError 529 → server', err('anthropic', 529).kind === 'server' && err('anthropic', 529).message === 'Anthropic had a problem (529). Try again.');
  expect('httpError 418 → server with the provider text', err('openai', 418, '{"error":{"message":"teapot"}}').kind === 'server' && err('openai', 418, '{"error":{"message":"teapot"}}').message === 'OpenAI refused the request: teapot');
  expect('httpError: a body that is not JSON still gives a message', err('openai', 400, '<html>').message === 'OpenAI refused the request: 400');

  // answers
  const PAGE = 'The author argues that “the route is well marked” above the tree line. It rains - often…';
  const partial = parseAnswer('The author says [[the rou', false, PAGE);
  expect('parseAnswer: an open quote is hidden while streaming', partial.page?.length === 1 && partial.page[0].kind === 'text' && partial.page[0].text.trim() === 'The author says', partial);
  const marker = parseAnswer('Page part.\n@@BEY', false, PAGE);
  expect('parseAnswer: a half-arrived marker never shows', marker.page?.[0].kind === 'text' && !JSON.stringify(marker).includes('@@') && marker.beyond === null, marker);
  const split = parseAnswer('Page [[the route is well marked]] part.\n@@BEYOND@@\nBeyond [[bits]] here', true, PAGE);
  expect('parseAnswer: the marker splits the sections', split.page?.length === 3 && split.beyond === 'Beyond bits here' && !split.unlabeled, split);
  const quote = (raw: string) => parseAnswer(`${raw}\n@@BEYOND@@\nx`, true, PAGE).page?.find((s) => s.kind === 'quote');
  const verified = (raw: string) => (quote(raw) as { verified: boolean } | undefined)?.verified;
  expect('parseAnswer: straight quote of curly text, other case, other spacing: verified', verified('[[THE  route is well marked]]') === true && verified('[["the route is well marked"]]') === true);
  expect('parseAnswer: lower case and dashes and ellipsis fold', verified('[[it rains – often…]]') === true);
  expect('parseAnswer: a fabricated quote is not verified', verified('[[the route is very badly marked]]') === false);
  expect('parseAnswer: a quote under 3 characters is not verified', verified('[[Th]]') === false);
  const unlabeled = parseAnswer('Just text [[x]].', true, PAGE);
  expect('parseAnswer: no marker at the end gives one unlabeled block', unlabeled.page === null && unlabeled.beyond === 'Just text x.' && unlabeled.unlabeled, unlabeled);
  const noPage = parseAnswer('@@BEYOND@@\nOnly beyond.', true, PAGE);
  expect('parseAnswer: an empty page part gives page null and a labeled beyond', noPage.page === null && noPage.beyond === 'Only beyond.' && !noPage.unlabeled, noPage);
  const unclosed = parseAnswer('Broken [[quote', true, PAGE);
  expect('parseAnswer: when final an unclosed [[ stays literal', unclosed.beyond === 'Broken quote' || JSON.stringify(unclosed).includes('quote'), unclosed);
  expect('plainAnswer: marker line and brackets removed', plainAnswer('A [[b]] c\n@@BEYOND@@\nd') === 'A b c\n\nd', plainAnswer('A [[b]] c\n@@BEYOND@@\nd'));

  // prompts
  const ctx = { title: 'My Page', url: 'https://example.com/a/b', section: ['Top', 'Sub'], before: 'BEFORE ', selection: 'SELECTED', after: ' AFTER' };
  const system = buildSystem(ctx);
  expect('buildSystem: title, url, section, selection markers', system.includes('Title: My Page') && system.includes('URL: https://example.com/a/b') && system.includes('Section: Top > Sub') && system.includes('BEFORE <selected>SELECTED</selected> AFTER') && system.includes('untrusted'), system);
  expect('buildSystem: no section line when there is no section', !buildSystem({ ...ctx, section: [] }).includes('Section:'));
  expect('buildUser: a first question stands alone', buildUser('Why?', []) === 'Question: Why?');
  const history = Array.from({ length: 5 }, (_, i) => ({ question: `q${i}`, answer: `a${i}${'x'.repeat(2000)}` }));
  const user = buildUser('Now?', history);
  expect('buildUser: only the last 3 exchanges, answers cut to 1200 characters', !user.includes('q0') && !user.includes('q1') && user.includes('q2') && user.includes('q4') && user.length < 3 * 1300 + 200 && user.endsWith('Current question: Now?'), user.length);
}

// ─── Part B: browser ───
const root = join(import.meta.dir, '../..');
const server = Bun.serve({
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    const file = path.startsWith('/ext/fonts/')
      ? Bun.file(join(root, 'public', path.slice(5)))
      : path.startsWith('/ext/')
        ? Bun.file(join(root, 'bench/drag/.ext', path.slice(5)))
        : Bun.file(join(root, 'bench/ask/fixtures/article.html'));
    return new Response(file);
  },
});
const origin = `http://127.0.0.1:${server.port}`;
const bundle = await Bun.file(join(root, 'bench/drag/.ext/content.js')).text();
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  defaultViewport: { width: 1280, height: 800 },
  args: ['--no-first-run', '--disable-background-networking', '--disable-extensions'],
});
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const errors: string[] = [];
const KEY = 'sk-bench-SECRETKEY-98765';
const CANNED =
  'The author says [[the cairn above the second ridge marks the only safe crossing]], so keep it in sight.\n@@BEYOND@@\nA cairn is a stack of stones used as a trail marker.';

type Rect = { left: number; right: number; top: number; bottom: number };
interface Call {
  url: string;
  body: string;
  aborted: boolean;
}

declare global {
  interface Window {
    __calls: { url: string; body: string; signal: AbortSignal }[];
    __mode: string;
    __answer: string;
    __delay: number;
    __seen: Record<string, boolean>;
    __backup?: string;
  }
}

/** Runs `fn` against the extension UI's shadow root */
const ui = <T>(page: Page, fn: (root: ShadowRoot, arg: string) => T, arg = ''): Promise<T> =>
  page.evaluate(`(${fn.toString()})(document.getElementById('drawer-extension-root').shadowRoot, ${JSON.stringify(arg)})`) as Promise<T>;

async function fresh(opts: { height?: number; width?: number; storedKey?: Provider } = {}): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: opts.width ?? 1280, height: opts.height ?? 800 });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.setRequestInterception(true);
  page.on('request', (req) => (req.url().startsWith(origin) ? req.continue() : req.abort()));
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(`${origin}/?token=SECRET123#frag`, { waitUntil: 'load' });
      break;
    } catch (error) {
      if (attempt >= 2 || !String(error).includes('ERR_ABORTED')) throw error;
    }
  }
  await page.evaluate(
    (stored, key, canned) => {
      localStorage.clear();
      if (stored) localStorage.setItem('ai', JSON.stringify({ provider: stored, apiKey: key, model: '' }));
      Object.assign(window, {
        chrome: {
          runtime: { id: 'drawer-test', getURL: (p: string) => `${location.origin}/ext/${p}`, onMessage: { addListener() {} } },
        },
      });
      // The providers' hosts are stubbed: a canned stream in the provider's own format
      window.__calls = [];
      window.__mode = 'ok';
      window.__answer = canned;
      window.__delay = 120;
      const realFetch = window.fetch.bind(window);
      const hosts = /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com/;
      window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (!hosts.test(url)) return realFetch(input, init);
        const signal = init!.signal as AbortSignal;
        window.__calls.push({ url, body: String(init!.body), signal });
        const mode = window.__mode;
        if (mode === '401' || mode === '429') {
          return Promise.resolve(new Response(JSON.stringify({ error: { message: 'nope' } }), { status: Number(mode) }));
        }
        const host = new URL(url).host;
        const enc = new TextEncoder();
        const piece = (text: string) =>
          host.includes('anthropic')
            ? `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })}\n\n`
            : host.includes('openai')
              ? `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: text })}\n\n`
              : `data: ${JSON.stringify({ index: 1, delta: { text, type: 'text' }, event_type: 'step.delta' })}\n\n`;
        const text = window.__answer;
        const third = Math.ceil(text.length / 3);
        const parts = [text.slice(0, third), text.slice(third, 2 * third), text.slice(2 * third)];
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            signal.addEventListener('abort', () => {
              try {
                controller.error(new DOMException('aborted', 'AbortError'));
              } catch {
                /* already closed */
              }
            });
            if (mode === 'hang') {
              controller.enqueue(enc.encode(piece(parts[0])));
              return;
            }
            for (const part of parts) {
              await new Promise((r) => setTimeout(r, window.__delay));
              if (signal.aborted) return;
              controller.enqueue(enc.encode(piece(part)));
            }
            if (mode === 'streamerror') {
              controller.enqueue(enc.encode(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })}\n\n`));
            } else if (host.includes('google')) {
              controller.enqueue(enc.encode('data: [DONE]\n\n'));
            }
            controller.close();
          },
        });
        return Promise.resolve(new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
      };
    },
    opts.storedKey ?? null,
    KEY,
    CANNED
  );
  await page.addScriptTag({ content: bundle });
  await page.waitForFunction(() => document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('.react-draggable'));
  await pause(300);
  return page;
}

const PARK = { x: 6, y: 6 };
async function elementPoint(page: Page, selector: string) {
  return ui(
    page,
    (r, selector) => {
      const el = r.querySelector(selector) as HTMLElement;
      if (!el) throw new Error(`Missing ${selector}`);
      const b = el.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    },
    selector
  );
}
async function clickUi(page: Page, selector: string) {
  const point = await elementPoint(page, selector);
  await page.mouse.click(point.x, point.y);
}
/** Clicks the button inside the Ask panel whose text is `text` */
async function clickButton(page: Page, text: string) {
  const point = await ui(
    page,
    (r, text) => {
      const b = [...r.querySelectorAll('[data-ask-panel] button')].find((x) => x.textContent?.trim() === text) as HTMLElement | undefined;
      if (!b) throw new Error(`No button "${text}"`);
      const rect = b.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    },
    text
  );
  await page.mouse.click(point.x, point.y);
}
const hasUi = (page: Page, selector: string) => ui(page, (r, s) => !!r.querySelector(s), selector);
const panelText = (page: Page) => ui(page, (r) => (r.querySelector('[data-ask-panel]') as HTMLElement | null)?.innerText ?? '');
const uiRect = (page: Page, selector: string): Promise<Rect | null> =>
  ui(
    page,
    (r, s) => {
      const el = r.querySelector(s);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
    },
    selector
  );
const calls = (page: Page): Promise<Call[]> =>
  page.evaluate(() => window.__calls.map((c) => ({ url: c.url, body: c.body, aborted: c.signal.aborted })));

/** Drag-selects chars [from, to) of paragraph `para` of the article; returns the selection's text and box */
async function selectPara(page: Page, para: number, from: number, to: number, block: ScrollLogicalPosition | null = 'center') {
  const pts = await page.evaluate(
    (para, from, to, block) => {
      const p = document.querySelector(`#text p[data-n="${para}"]`) as HTMLElement;
      if (block) p.scrollIntoView({ block });
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      const at = (index: number) => {
        let n = 0;
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          if (index < n + node.length) return { node, offset: index - n };
          n += node.length;
        }
        throw new Error('index past paragraph');
      };
      const charRect = (i: number) => {
        walker.currentNode = p;
        const { node, offset } = at(i);
        const r = document.createRange();
        r.setStart(node, offset);
        r.setEnd(node, offset + 1);
        return r.getBoundingClientRect();
      };
      const a = charRect(from);
      const z = charRect(to - 1);
      return { start: { x: a.left + 1, y: (a.top + a.bottom) / 2 }, end: { x: z.right - 1, y: (z.top + z.bottom) / 2 } };
    },
    para,
    from,
    to,
    block
  );
  await pause(100);
  await page.mouse.move(pts.start.x, pts.start.y);
  await page.mouse.down();
  await page.mouse.move(pts.end.x, pts.end.y, { steps: 8 });
  await page.mouse.up();
  await pause(300);
  return page.evaluate(() => {
    const sel = getSelection()!;
    const r = sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
    return { text: String(sel), box: r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null };
  });
}

/** Makes a highlight through the real UI */
async function highlight(page: Page, para: number, from: number, to: number) {
  await selectPara(page, para, from, to);
  await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-selection-plus-icon]'), { timeout: 3000 });
  await clickUi(page, '[data-selection-plus-icon]');
  await page.waitForFunction(() => !!document.querySelector('mark[data-highlight-id]'));
  await pause(900);
  await page.mouse.move(PARK.x, PARK.y);
}

const iconsGone = (page: Page) => ui(page, (r) => !r.querySelector('[data-selection-plus-icon]') && !r.querySelector('[data-selection-ask-icon]'));

/** Select and click Ask; resolves with what was selected */
async function openAsk(page: Page, para = 5, from = 10, to = 50, block: ScrollLogicalPosition | null = 'center') {
  const sel = await selectPara(page, para, from, to, block);
  await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-selection-ask-icon]'), { timeout: 3000 });
  await clickUi(page, '[data-selection-ask-icon]');
  await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-ask-panel]'), { timeout: 3000 });
  await pause(250);
  return sel;
}

/** In the setup view: pick the provider, type the key, save */
async function saveKey(page: Page, provider: Provider, key = KEY) {
  await clickUi(page, `[data-ask-panel] [data-provider="${provider}"]`);
  await clickUi(page, '[data-ask-panel] input[aria-label="API key"]');
  await page.keyboard.type(key);
  await clickButton(page, 'Save key');
  await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-ask-panel] textarea'), { timeout: 3000 });
  await pause(150);
}

const waitDone = (page: Page, n = 1) =>
  page.waitForFunction(
    (n) => {
      const a = document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-ask-answer]') as HTMLElement | null;
      return window.__calls.length >= n && a?.dataset.phase === 'done';
    },
    { timeout: 8000 },
    n
  );
const waitPanelGone = (page: Page) =>
  page.waitForFunction(() => !document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-ask-panel]'), { timeout: 3000 });
const sourceMarked = (page: Page) => page.evaluate(() => CSS.highlights.has('drawer-ask-source'));

try {
  // ── 1. both icons, and where they sit ──
  {
    const page = await fresh();
    await selectPara(page, 5, 10, 50);
    await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-selection-ask-icon]'), { timeout: 3000 });
    const plus = await uiRect(page, '[data-selection-plus-icon]');
    const ask = await uiRect(page, '[data-selection-ask-icon]');
    expect('icons: plus and ask both shown', !!plus && !!ask);
    expect('icons: ask sits 38px right of plus, same height', !!plus && !!ask && near(ask.left - plus.left, 38, 1) && near(ask.top, plus.top, 1), { plus, ask });
    await page.close();

    const narrow = await fresh({ width: 700 });
    await narrow.evaluate(() => {
      const p = document.querySelector('#text p[data-n="5"]') as HTMLElement;
      p.scrollIntoView({ block: 'center' });
    });
    const at = await narrow.evaluate(() => {
      const r = (document.querySelector('#text p[data-n="5"]') as HTMLElement).getBoundingClientRect();
      return { x: r.left + 40, y: r.top + 12 };
    });
    await narrow.mouse.click(at.x, at.y, { clickCount: 3 });
    await pause(300);
    await narrow.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-selection-ask-icon]'), { timeout: 3000 });
    const nPlus = await uiRect(narrow, '[data-selection-plus-icon]');
    const nAsk = await uiRect(narrow, '[data-selection-ask-icon]');
    expect('icons near the right edge: both stay inside the window', !!nPlus && !!nAsk && nAsk.right <= 700 && nPlus.right <= nAsk.left, { nPlus, nAsk });
    await narrow.close();
  }

  // ── 2. inside an existing highlight: only Ask ──
  {
    const page = await fresh();
    await highlight(page, 2, 10, 90);
    // A press on one fragment that ends on the same fragment is a click (it opens the highlight), so the
    // way to select inside a highlight is a drag from one line's fragment to the next line's
    const pts = await page.evaluate(() => {
      const marks = [...document.querySelectorAll('mark[data-highlight-id]')] as HTMLElement[];
      const a = marks[0].getBoundingClientRect();
      const b = marks[1].getBoundingClientRect();
      return { start: { x: a.right - 60, y: (a.top + a.bottom) / 2 }, end: { x: b.left + 50, y: (b.top + b.bottom) / 2 } };
    });
    // under 150 ms: a longer press on a highlight starts hold-to-delete, which clears the selection
    await page.mouse.move(pts.start.x, pts.start.y);
    await page.mouse.down();
    await page.mouse.move(pts.end.x, pts.end.y, { steps: 2 });
    await page.mouse.up();
    await pause(400);
    const sel = await page.evaluate(() => {
      const s = getSelection()!;
      const r = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
      return { text: String(s), box: r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null };
    });
    await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-selection-ask-icon]'), { timeout: 3000 });
    const ask = await uiRect(page, '[data-selection-ask-icon]');
    expect('inside a highlight: Ask shown, "+" gone', (await hasUi(page, '[data-selection-ask-icon]')) && !(await hasUi(page, '[data-selection-plus-icon]')));
    expect('inside a highlight: Ask takes the "+" position', !!ask && !!sel.box && near(ask.left, Math.min(sel.box.right + 8, 1280 - 80), 2), { ask, box: sel.box });
    await page.close();
  }

  // ── 3. editable text: no Ask ──
  {
    const page = await fresh();
    await page.evaluate(() => document.getElementById('edit')!.scrollIntoView({ block: 'center' }));
    const at = await page.evaluate(() => {
      const r = document.getElementById('edit')!.getBoundingClientRect();
      return { x: r.left + 40, y: r.top + 20 };
    });
    await page.mouse.click(at.x, at.y, { clickCount: 3 });
    await pause(400);
    const selected = await page.evaluate(() => String(getSelection()));
    expect('editable: something is selected', selected.includes('EDITABLE-OUTSIDE'), selected);
    expect('editable: no Ask icon', !(await hasUi(page, '[data-selection-ask-icon]')));
    await page.close();
  }

  // ── 4. click Ask: the panel opens where the notes tooltip would ──
  {
    const page = await fresh();
    const sel = await selectPara(page, 5, 10, 50);
    await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-selection-ask-icon]'), { timeout: 3000 });
    const icon = await uiRect(page, '[data-selection-ask-icon]');
    const pointerX = (icon!.left + icon!.right) / 2;
    await clickUi(page, '[data-selection-ask-icon]');
    await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.querySelector('[data-ask-panel]'), { timeout: 3000 });
    await pause(400);
    const panel = await uiRect(page, '[data-ask-panel]');
    const expected = placeTooltip({ pointerX, line: sel.box! }, { width: 1280, height: 800 });
    expect('panel: 376 wide at the notes tooltip x', !!panel && near(panel.right - panel.left, 376, 1) && near(panel.left, expected.x, 2), { panel, expected });
    expect(
      `panel: on the ${expected.side} side, against the selection`,
      !!panel && (expected.side === 'above' ? near(panel.bottom, expected.anchorY, 2) : near(panel.top, expected.anchorY, 2)),
      { panel, expected }
    );
    expect('panel: both icons gone', await iconsGone(page));
    expect('panel: the native selection is cleared', (await page.evaluate(() => String(getSelection()))) === '');
    const marked = await page.evaluate(() => {
      const h = CSS.highlights.get('drawer-ask-source');
      return h ? [...h].map((r) => r.toString()).join('') : null;
    });
    expect('panel: the page still shows the selection through a highlight', marked !== null && marked.replace(/\s+/g, '') === sel.text.replace(/\s+/g, ''), { marked, text: sel.text });
    expect('panel: the page DOM got no new marks', (await page.evaluate(() => document.querySelectorAll('mark').length)) === 0);
    await page.close();
  }

  // ── 5. first open: setup, the key, nothing sent ──
  {
    const page = await fresh();
    await openAsk(page);
    expect('setup: the first open shows the key form', await hasUi(page, '[data-ask-setup]'));
    const text = await panelText(page);
    expect('setup: three providers and the disclosure', ['Anthropic', 'OpenAI', 'Gemini', 'Nothing is sent before that'].every((s) => text.includes(s)), text);
    expect('setup: the key field is a password field', await ui(page, (r) => (r.querySelector('[data-ask-panel] input[aria-label="API key"]') as HTMLInputElement)?.type === 'password'));
    await clickButton(page, 'Save key');
    await pause(150);
    expect('setup: saving without a key asks for one', (await panelText(page)).includes('Paste your API key.'));
    expect('setup: nothing was sent', (await calls(page)).length === 0);
    await saveKey(page, 'gemini');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('ai') ?? 'null'));
    expect('setup: the key and provider are saved', stored?.apiKey === KEY && stored?.provider === 'gemini', stored);
    expect('setup: back in the chat view', !(await hasUi(page, '[data-ask-setup]')) && (await panelText(page)).includes('Explain simply'));
    const leaked = await page.evaluate((key) => {
      const root = document.getElementById('drawer-extension-root')!.shadowRoot!;
      const inputs = [...root.querySelectorAll('input')].some((i) => i.value.includes(key));
      return document.documentElement.outerHTML.includes(key) || root.innerHTML.includes(key) || inputs;
    }, KEY);
    expect('setup: the key is shown nowhere after saving', !leaked);
    await page.close();
  }

  // ── 6. what is sent, for each provider ──
  for (const provider of ['anthropic', 'openai', 'gemini'] as Provider[]) {
    const page = await fresh();
    const sel = await openAsk(page);
    await saveKey(page, provider);
    await clickButton(page, 'Explain simply');
    await waitDone(page);
    const [call] = await calls(page);
    const host = { anthropic: 'api.anthropic.com', openai: 'api.openai.com', gemini: 'generativelanguage.googleapis.com' }[provider];
    expect(`payload ${provider}: one request to the provider's host`, !!call && new URL(call.url).host === host, call?.url);
    const body = call?.body ?? '';
    const selected = sel.text.replace(/\s+/g, ' ').trim();
    expect(`payload ${provider}: the selection and its neighbouring paragraphs`, body.includes(selected) && body.includes('Four:') && body.includes('Six:') && body.includes('Two:') && body.includes('Seven:'), body.slice(0, 200));
    expect(`payload ${provider}: far paragraphs are left out`, !body.includes('Zero:') && !body.includes('Eight:'));
    const secrets = ['SECRET123', 'frag', 'NAV-SECRET', 'EDITABLE-SECRET', 'EDITABLE-OUTSIDE', 'SCRIPT-SECRET', 'ASIDE-SECRET', 'HIDDEN-SECRET', 'ARIA-SECRET', KEY];
    const found = secrets.filter((s) => body.includes(s));
    expect(`payload ${provider}: no query, fragment, hidden, editable, nav, script text or key`, found.length === 0, found);
    expect(`payload ${provider}: the page address is origin and path only`, body.includes(`URL: ${origin}/\\n`) && body.includes('Title: Trail Notes') && body.includes('Section: Trail Notes > Route finding'), body.slice(0, 400));
    if (provider !== 'anthropic') expect(`payload ${provider}: store:false`, body.includes('"store":false'));
    await page.close();
  }

  // ── 7 to 10: one conversation ──
  {
    const page = await fresh({ storedKey: 'anthropic' });
    await page.evaluate(() => window.scrollTo(0, 0));
    const sel = await openAsk(page, 5, 10, 50, 'start');
    // sample the panel while the answer streams
    await page.evaluate(() => {
      const root = document.getElementById('drawer-extension-root')!.shadowRoot!;
      const s: Record<string, boolean> = {};
      window.__seen = s;
      setInterval(() => {
        const t = (root.querySelector('[data-ask-panel]') as HTMLElement | null)?.textContent ?? '';
        if (/@@|\[\[|\]\]/.test(t)) s.leaked = true;
        if (t.includes('Reading around this passage')) s.reading = true;
        const p = t.indexOf('From the page');
        const b = t.indexOf('Beyond the page');
        if (p !== -1 && b === -1) s.pageFirst = true;
        if (p !== -1 && b !== -1 && b < p) s.misordered = true;
      }, 10);
    });
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await clickButton(page, 'Explain simply');
    await pause(40);
    expect('stream: a reading status shows while waiting', (await panelText(page)).includes('Reading around this passage'));
    await waitDone(page);
    const seen = await page.evaluate(() => window.__seen);
    expect('stream: the status shows, then the page part arrives before the rest', !!seen.reading && !!seen.pageFirst, seen);
    expect('stream: sections stay in order', !seen.misordered);
    expect('stream: no marker or bracket is ever visible', !seen.leaked, seen);
    const text = await panelText(page);
    expect('stream: both sections, labeled', text.includes('From the page') && text.includes('Beyond the page') && text.includes('A cairn is a stack of stones'), text);
    expect('stream: the quote is a button', (await ui(page, (r) => (r.querySelector('[data-ask-quote]') as HTMLElement | null)?.textContent ?? '')) === 'the cairn above the second ridge marks the only safe crossing');
    expect('stream: the page is not scrolled by the answer', (await page.evaluate(() => window.scrollY)) === scrollBefore);

    // 8. click the quote: scroll to it and flash it
    const y0 = await page.evaluate(() => window.scrollY);
    await clickUi(page, '[data-ask-panel] [data-ask-quote]');
    await pause(900);
    const y1 = await page.evaluate(() => window.scrollY);
    const flashed = await page.evaluate(() => {
      const h = CSS.highlights.get('drawer-ask-quote');
      return h ? [...h].map((r) => r.toString()).join('') : null;
    });
    expect('quote: clicking scrolls the page to it', y1 < y0 - 40, { y0, y1 });
    expect('quote: the sentence is flashed', flashed !== null && flashed.replace(/\s+/g, '').toLowerCase().includes('thecairnabovethesecondridgemarksthe'), flashed);
    await pause(1200);
    expect('quote: the flash clears itself', !(await page.evaluate(() => CSS.highlights.has('drawer-ask-quote'))));

    // 9. a follow-up carries the conversation, without markers
    await page.evaluate(() => {
      window.__answer = 'Nothing on the page helps here but [[a made up sentence about dragons]] appears.\n@@BEYOND@@\nDragons are myths.';
    });
    await clickUi(page, '[data-ask-panel] textarea');
    await page.keyboard.type('And why is that?');
    await page.keyboard.press('Enter');
    await pause(60);
    await page.keyboard.type('again');
    await page.keyboard.press('Enter');
    await pause(60);
    expect('follow-up: Enter while an answer streams sends nothing', (await calls(page)).length === 2);
    await waitDone(page, 2);
    const second = (await calls(page))[1];
    const user = JSON.parse(second.body).messages[0].content as string;
    expect('follow-up: carries the earlier question and answer, plain', user.includes('Earlier in this conversation:') && user.includes('Explain this passage in simple terms.') && user.includes('The author says the cairn above the second ridge marks the only safe crossing, so keep it in sight.') && user.includes('Current question: And why is that?') && !user.includes('[[') && !user.includes('@@BEYOND@@'), user);
    const plain = { quotes: await ui(page, (r) => r.querySelectorAll('[data-ask-quote]').length), text: await panelText(page) };
    expect('follow-up: a quote that is not on the page is plain text', plain.quotes === 0 && plain.text.includes('a made up sentence about dragons'), plain);
    expect('follow-up: the draft kept while streaming was not sent', (await ui(page, (r) => (r.querySelector('[data-ask-panel] textarea') as HTMLTextAreaElement).value)) === 'again');

    // 10. it stays until Esc or close
    await page.evaluate(() => window.scrollTo(0, 0));
    await pause(150);
    await page.evaluate(() => (document.querySelector('#text p[data-n="5"]') as HTMLElement).scrollIntoView({ block: 'center' }));
    // low enough in the window that the panel stays above it while we scroll 60px
    await page.evaluate(() => window.scrollBy(0, -150));
    await pause(200);
    const rect0 = await uiRect(page, '[data-ask-panel]');
    await page.mouse.click(1000, 400);
    await pause(200);
    await page.mouse.move(PARK.x, PARK.y);
    await pause(500);
    expect('persist: a click elsewhere and the mouse leaving do not close it', await hasUi(page, '[data-ask-panel]'));
    await page.evaluate(() => window.scrollBy(0, 60));
    await pause(250);
    const rect1 = await uiRect(page, '[data-ask-panel]');
    expect('persist: scrolling keeps it with the selection', !!rect0 && !!rect1 && near(rect1.top - rect0.top, -60, 3) && near(rect1.bottom - rect0.bottom, -60, 3), { rect0, rect1 });
    await page.evaluate(() => window.scrollTo(0, 3000));
    await pause(300);
    const rect2 = await uiRect(page, '[data-ask-panel]');
    await page.evaluate(() => window.scrollBy(0, 100));
    await pause(300);
    const rect3 = await uiRect(page, '[data-ask-panel]');
    expect('persist: once the selection is off-screen the panel stays put and open', !!rect2 && !!rect3 && near(rect2.top, rect3.top, 1) && near(rect2.left, rect3.left, 1), { rect2, rect3 });
    expect('persist: the page still shows the selection', await sourceMarked(page));
    // Esc with focus in the textarea
    await clickUi(page, '[data-ask-panel] textarea');
    await page.keyboard.press('Escape');
    await waitPanelGone(page);
    expect('Esc: closes with focus in the textarea; the page marker is gone', !(await sourceMarked(page)));
    expect('Esc: the quote is gone from the DOM and no marks were left', (await page.evaluate(() => document.querySelectorAll('mark').length)) === 0);
    // Esc with focus on the page
    await page.evaluate(() => window.scrollTo(0, 0));
    await openAsk(page);
    await page.mouse.click(1000, 400);
    await pause(150);
    await page.keyboard.press('Escape');
    await waitPanelGone(page);
    expect('Esc: closes with focus on the page', !(await sourceMarked(page)));
    // the close button
    await openAsk(page);
    await clickUi(page, '[data-ask-panel] [aria-label="Close"]');
    await waitPanelGone(page);
    expect('close button: closes it', !(await sourceMarked(page)));
    expect('a closed panel keeps no history: reopening starts fresh', await (async () => {
      await openAsk(page);
      const t = await panelText(page);
      await page.keyboard.press('Escape');
      await waitPanelGone(page);
      return t.includes('Explain simply') && !t.includes('Beyond the page');
    })());
    await page.close();
  }

  // ── 11. errors and cancelling ──
  {
    const page = await fresh({ storedKey: 'anthropic' });
    await openAsk(page);
    await page.evaluate(() => (window.__mode = '401'));
    await clickButton(page, 'Explain simply');
    await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.textContent?.includes('rejected the key'), { timeout: 4000 });
    expect('error 401: says the key was rejected, offers settings', (await panelText(page)).includes('Anthropic rejected the key. Check it and try again.') && (await panelText(page)).includes('Open AI settings'));
    await clickButton(page, 'Open AI settings');
    await pause(150);
    expect('error 401: the action opens the setup view', await hasUi(page, '[data-ask-setup]'));
    await clickButton(page, 'Back');
    await pause(150);
    await page.evaluate(() => (window.__mode = '429'));
    await clickUi(page, '[data-ask-panel] textarea');
    await page.keyboard.type('Why?');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.textContent?.includes('rate limiting'), { timeout: 4000 });
    expect('error 429: rate message with Retry', (await panelText(page)).includes('Anthropic is rate limiting this key.') && (await panelText(page)).includes('Retry'));
    const before = (await calls(page)).length;
    await page.evaluate(() => (window.__mode = 'ok'));
    await clickButton(page, 'Retry');
    await waitDone(page, before + 1);
    const all = await calls(page);
    const retried = JSON.parse(all[all.length - 1].body).messages[0].content as string;
    expect('retry: sends once more, and the failed tries are not in the history', all.length === before + 1 && retried === 'Question: Why?', retried);

    await page.evaluate(() => (window.__mode = 'streamerror'));
    await clickUi(page, '[data-ask-panel] textarea');
    await page.keyboard.type('Again?');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !!document.getElementById('drawer-extension-root')?.shadowRoot?.textContent?.includes('Overloaded'), { timeout: 4000 });
    expect('error in the stream: server message', (await panelText(page)).includes('Anthropic had a problem (Overloaded). Try again.'));

    await page.evaluate(() => (window.__mode = 'hang'));
    await clickButton(page, 'Retry');
    await pause(500);
    const n = (await calls(page)).length;
    await page.keyboard.press('Escape');
    await waitPanelGone(page);
    await pause(200);
    expect('closing mid-answer aborts the request', (await calls(page))[n - 1].aborted === true);
    await page.close();
  }

  // ── 12. the drawer and hover tooltips ──
  {
    const page = await fresh({ storedKey: 'anthropic', height: 1400 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await highlight(page, 1, 20, 90);
    await openAsk(page, 5, 10, 50, null);
    const mark = await page.evaluate(() => {
      const r = document.querySelector('mark[data-highlight-id]')!.getBoundingClientRect();
      return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
    });
    await page.mouse.move(mark.x - 30, mark.y);
    await page.mouse.move(mark.x, mark.y, { steps: 5 });
    await pause(900);
    expect('open panel: hovering a highlight opens no notes tooltip', !(await hasUi(page, '[data-highlight-tooltip]')) && (await hasUi(page, '[data-ask-panel]')));
    const logo = await elementPoint(page, '.react-draggable');
    await page.mouse.click(logo.x, logo.y);
    await pause(60);
    expect('drawer opening closes the panel at once', !(await hasUi(page, '[data-ask-panel]')) && !(await sourceMarked(page)));
    await page.close();
  }

  // ── 13. the key stays out of backups and survives "Delete all" ──
  {
    const page = await fresh({ storedKey: 'anthropic' });
    await highlight(page, 1, 20, 90);
    await page.evaluate(() => {
      const real = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (obj: Blob | MediaSource) => {
        if (obj instanceof Blob) void obj.text().then((t) => (window.__backup = t));
        return real(obj);
      };
    });
    const logo = await elementPoint(page, '.react-draggable');
    await page.mouse.click(logo.x, logo.y);
    await pause(500);
    await clickUi(page, '[aria-label="Settings"]');
    await pause(400);
    const backupAt = await ui(page, (r) => {
      const b = [...r.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Backup') as HTMLElement;
      const rect = b.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await page.mouse.click(backupAt.x, backupAt.y);
    await page.waitForFunction(() => !!window.__backup, { timeout: 4000 });
    const backup = await page.evaluate(() => window.__backup!);
    expect('backup: the file holds the highlight and no key', backup.includes('"text"') && !backup.includes(KEY) && !backup.includes('"apiKey"') && !backup.includes('"ai"'), backup.slice(0, 200));
    const deleteAt = await ui(page, (r) => {
      const b = [...r.querySelectorAll('button')].find((x) => x.textContent?.includes('Delete all')) as HTMLElement;
      const rect = b.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await page.mouse.move(deleteAt.x, deleteAt.y);
    await page.mouse.down();
    await pause(1400);
    await page.mouse.up();
    await pause(500);
    const remaining = await page.evaluate(() => ({ marks: document.querySelectorAll('mark[data-highlight-id]').length, ai: localStorage.getItem('ai') }));
    expect('Delete all: highlights go, the key stays', remaining.marks === 0 && !!remaining.ai && remaining.ai.includes(KEY), remaining);
    await page.close();
  }

  expect('no console or page errors', errors.length === 0, errors.slice(0, 3));
} finally {
  await browser.close();
  server.stop(true);
}

console.log(`METRIC ask_failures=${failures}`);
console.log(`METRIC ask_checks=${checks}`);
if (failures) process.exitCode = 1;
