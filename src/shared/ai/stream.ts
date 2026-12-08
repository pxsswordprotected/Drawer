import { AskError, buildRequest, httpError, modelOf, PROVIDERS, textDeltas } from './providers';
import type { AiConfig, Prompt } from './providers';
import { parseSse } from './sse';
import type { SseEvent } from './sse';

export const FIRST_BYTE_TIMEOUT_MS = 30000;

/** The body's events, calling `onFirst` when the first one arrives */
async function* eventsOf(
  body: ReadableStream<Uint8Array>,
  onFirst: () => void
): AsyncGenerator<SseEvent> {
  let first = true;
  for await (const event of parseSse(body)) {
    if (first) {
      first = false;
      onFirst();
    }
    yield event;
  }
}

/**
 * Asks the provider and calls `onText` with each piece of the answer as it arrives. Resolves when the
 * answer is complete, rejects with an AskError, and ends quietly when `signal` aborts.
 * Errors carry only fixed strings: never the key and never a raw response.
 */
export async function streamAnswer(
  config: AiConfig,
  prompt: Prompt,
  signal: AbortSignal,
  onText: (text: string) => void
): Promise<void> {
  const label = PROVIDERS[config.provider].label;
  const { url, init } = buildRequest(config, prompt);
  const controller = new AbortController();
  const forward = () => controller.abort();
  if (signal.aborted) return;
  signal.addEventListener('abort', forward, { once: true });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, FIRST_BYTE_TIMEOUT_MS);
  const stopTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  try {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: controller.signal });
    } catch {
      if (signal.aborted) return;
      throw new AskError(
        'network',
        timedOut
          ? `${label} took too long to respond.`
          : `Couldn't reach ${label}. Check your connection.`
      );
    }
    if (!res.ok) {
      stopTimer();
      throw httpError(
        config.provider,
        res.status,
        await res.text().catch(() => ''),
        modelOf(config)
      );
    }
    if (!res.body) throw new AskError('empty', 'No answer came back.');

    const events = eventsOf(res.body, stopTimer);

    let any = false;
    try {
      for await (const text of textDeltas(config.provider, events)) {
        any = true;
        onText(text);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof AskError) throw error;
      throw new AskError(
        'network',
        timedOut
          ? `${label} took too long to respond.`
          : `Couldn't reach ${label}. Check your connection.`
      );
    }
    if (signal.aborted) return;
    if (!any) throw new AskError('empty', 'No answer came back.');
  } finally {
    stopTimer();
    controller.abort(); // drops the connection when we stop reading early (error, cancel)
    signal.removeEventListener('abort', forward);
  }
}
