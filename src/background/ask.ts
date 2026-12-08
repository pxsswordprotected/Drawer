// The only place the API key is read and the only place a provider is called from (page CSP and
// CORS would block the call from a tab, and the key would have to travel to the tab). A tab sends
// AI_CONFIG messages to read or change the config, and opens an ASK_PORT port per question; neither
// reply ever contains the key.
import { AI_CONFIG_MESSAGE, ASK_PORT } from '@/shared/constants';
import { clearAiConfig, readAiConfig, saveAiConfig, toStatus } from '@/shared/ai/config';
import { AskError } from '@/shared/ai/providers';
import type { AiConfig, Prompt } from '@/shared/ai/providers';
import { streamAnswer } from '@/shared/ai/stream';

interface Port {
  name: string;
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

interface Runtime {
  onMessage: {
    addListener(
      listener: (
        message: unknown,
        sender: unknown,
        sendResponse: (reply: unknown) => void
      ) => boolean | undefined
    ): void;
  };
  onConnect: { addListener(listener: (port: Port) => void): void };
}

interface ConfigMessage {
  type: typeof AI_CONFIG_MESSAGE;
  action: 'get' | 'set' | 'clear';
  config?: AiConfig;
}

const isConfigMessage = (message: unknown): message is ConfigMessage =>
  typeof message === 'object' &&
  message !== null &&
  'type' in message &&
  message.type === AI_CONFIG_MESSAGE &&
  'action' in message &&
  (message.action === 'get' || message.action === 'set' || message.action === 'clear');

const isAsk = (message: unknown): message is { type: 'ask'; prompt: Prompt } =>
  typeof message === 'object' &&
  message !== null &&
  'type' in message &&
  message.type === 'ask' &&
  'prompt' in message &&
  typeof message.prompt === 'object' &&
  message.prompt !== null &&
  typeof (message.prompt as Prompt).system === 'string' &&
  typeof (message.prompt as Prompt).user === 'string';

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function initAsk(runtime: Runtime): void {
  runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isConfigMessage(message)) return undefined;
    if (message.action === 'get') {
      readAiConfig().then(
        (config) => sendResponse(toStatus(config)),
        (error: unknown) => sendResponse({ error: errorText(error) })
      );
    } else if (message.action === 'set') {
      saveAiConfig(message.config as AiConfig)
        .then(readAiConfig)
        .then(
          (config) => sendResponse(toStatus(config)),
          (error: unknown) => sendResponse({ error: errorText(error) })
        );
    } else {
      clearAiConfig().then(
        () => sendResponse(toStatus(null)),
        (error: unknown) => sendResponse({ error: errorText(error) })
      );
    }
    return true; // the reply comes after storage answers
  });

  runtime.onConnect.addListener((port) => {
    if (port.name !== ASK_PORT) return;
    const controller = new AbortController();
    let started = false;
    let finished = false;

    // the tab may have gone away: posting to a closed port throws
    const post = (message: unknown) => {
      try {
        port.postMessage(message);
      } catch {
        /* nobody is listening */
      }
    };
    const finish = (message: unknown) => {
      if (finished) return;
      finished = true;
      post(message);
      try {
        port.disconnect();
      } catch {
        /* already closed */
      }
    };

    port.onDisconnect.addListener(() => {
      finished = true;
      controller.abort();
    });

    port.onMessage.addListener((message) => {
      if (started || !isAsk(message)) return;
      started = true;
      void (async () => {
        try {
          const config = await readAiConfig();
          if (!config) {
            finish({ type: 'error', kind: 'nokey', message: 'Add an API key first.' });
            return;
          }
          await streamAnswer(config, message.prompt, controller.signal, (text) => {
            if (!finished) post({ type: 'delta', text });
          });
          finish({ type: 'done' });
        } catch (error) {
          // only AskError's fixed text is shown: never a raw error, which could echo a request
          if (error instanceof AskError)
            finish({ type: 'error', kind: error.kind, message: error.message });
          else
            finish({ type: 'error', kind: 'server', message: 'Something went wrong. Try again.' });
        }
      })();
    });
  });
}
