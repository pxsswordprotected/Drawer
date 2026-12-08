// How the Ask panel talks to the AI side. In the extension everything goes through the background
// script, so the key never reaches the tab. The dev page and the benches have no background and no
// extension storage: there the same calls run in the page, with the key in localStorage.
import { AI_CONFIG_MESSAGE, ASK_PORT } from '@/shared/constants';
import { clearAiConfig, readAiConfig, saveAiConfig, toStatus } from '@/shared/ai/config';
import { AskError } from '@/shared/ai/providers';
import type { AiConfig, AiStatus, AskErrorKind, Prompt } from '@/shared/ai/providers';
import { streamAnswer } from '@/shared/ai/stream';
import { extensionApi, isExtensionContext } from '@/shared/storage';

export interface StreamHandlers {
  onText(text: string): void;
  onDone(): void;
  onError(error: AskError): void;
}

const UNREACHABLE = "Couldn't reach the extension. Reload this page.";
const GENERIC = 'Something went wrong. Try again.';

async function configCall(action: 'get' | 'set' | 'clear', config?: AiConfig): Promise<AiStatus> {
  if (!isExtensionContext()) {
    if (action === 'set' && config) await saveAiConfig(config);
    if (action === 'clear') await clearAiConfig();
    return toStatus(await readAiConfig());
  }
  let reply: unknown;
  try {
    reply = await (
      await extensionApi()
    ).runtime.sendMessage({ type: AI_CONFIG_MESSAGE, action, config });
  } catch {
    throw new Error(UNREACHABLE);
  }
  if (typeof reply !== 'object' || reply === null) throw new Error(UNREACHABLE);
  if ('error' in reply && typeof reply.error === 'string') throw new Error(reply.error);
  return reply as AiStatus;
}

function streamInExtension(prompt: Prompt, handlers: StreamHandlers): () => void {
  let cancelled = false;
  let settled = false;
  let port: { disconnect(): void } | null = null;

  const settle = (fn: () => void) => {
    if (settled || cancelled) return;
    settled = true;
    fn();
  };

  void (async () => {
    try {
      const api = await extensionApi();
      if (cancelled) return;
      const p = api.runtime.connect({ name: ASK_PORT });
      port = p;
      p.onMessage.addListener((message: unknown) => {
        if (typeof message !== 'object' || message === null || !('type' in message)) return;
        if (message.type === 'delta' && 'text' in message && typeof message.text === 'string') {
          if (!settled && !cancelled) handlers.onText(message.text);
        } else if (message.type === 'done') {
          settle(handlers.onDone);
        } else if (message.type === 'error') {
          const kind = 'kind' in message ? (message.kind as AskErrorKind) : 'server';
          const text =
            'message' in message && typeof message.message === 'string' ? message.message : GENERIC;
          settle(() => handlers.onError(new AskError(kind, text)));
        }
      });
      p.onDisconnect.addListener(() => {
        settle(() => handlers.onError(new AskError('network', UNREACHABLE)));
      });
      p.postMessage({ type: 'ask', prompt });
    } catch {
      settle(() => handlers.onError(new AskError('network', UNREACHABLE)));
    }
  })();

  return () => {
    cancelled = true;
    port?.disconnect();
  };
}

function streamInPage(prompt: Prompt, handlers: StreamHandlers): () => void {
  const controller = new AbortController();
  void (async () => {
    try {
      const config = await readAiConfig();
      if (!config) throw new AskError('nokey', 'Add an API key first.');
      await streamAnswer(config, prompt, controller.signal, handlers.onText);
      if (!controller.signal.aborted) handlers.onDone();
    } catch (error) {
      if (controller.signal.aborted) return;
      handlers.onError(error instanceof AskError ? error : new AskError('server', GENERIC));
    }
  })();
  return () => controller.abort();
}

export const askService = {
  status: (): Promise<AiStatus> => configCall('get'),
  saveConfig: (config: AiConfig): Promise<AiStatus> => configCall('set', config),
  clearConfig: (): Promise<AiStatus> => configCall('clear'),
  /** Returns a function that cancels the answer */
  stream: (prompt: Prompt, handlers: StreamHandlers): (() => void) =>
    isExtensionContext() ? streamInExtension(prompt, handlers) : streamInPage(prompt, handlers),
};
