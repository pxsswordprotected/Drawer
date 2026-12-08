// What differs between the three providers: the request, the stream's shape, and their errors.
// Everything here is plain TypeScript with no DOM, so the background script and the dev page share it.
import type { SseEvent } from './sse';

export type Provider = 'anthropic' | 'openai' | 'gemini';
export interface AiConfig {
  provider: Provider;
  apiKey: string;
  model: string; // '' means the provider's default
}
export interface AiStatus {
  provider: Provider | null;
  model: string;
  hasKey: boolean;
}
export interface Prompt {
  system: string;
  user: string;
}
export type AskErrorKind =
  | 'nokey'
  | 'auth'
  | 'model'
  | 'rate'
  | 'server'
  | 'network'
  | 'blocked'
  | 'empty';

/** `message` is shown to the user as is, so it never carries a key or a raw response */
export class AskError extends Error {
  constructor(
    readonly kind: AskErrorKind,
    message: string
  ) {
    super(message);
  }
}

export const MAX_OUTPUT_TOKENS = 1500;

export const PROVIDERS: Record<
  Provider,
  { label: string; defaultModel: string; keyHint: string; note: string }
> = {
  anthropic: {
    label: 'Anthropic',
    defaultModel: 'claude-haiku-5-5',
    keyHint: 'sk-ant-…',
    note: 'Not used to train models by default.',
  },
  openai: {
    label: 'OpenAI',
    defaultModel: 'gpt-6-luna',
    keyHint: 'sk-…',
    note: 'Not used to train models by default; kept up to 30 days for abuse monitoring.',
  },
  gemini: {
    label: 'Gemini',
    defaultModel: 'gemini-4-hydrogen',
    keyHint: 'AIza…',
    note: 'Free-tier keys: Google may use and human-review what you send (outside the EEA, Switzerland and the UK). Paid keys: not used for training.',
  },
};

export const modelOf = (config: Pick<AiConfig, 'provider' | 'model'>): string =>
  config.model.trim() || PROVIDERS[config.provider].defaultModel;

/** Tuning fields are only sent to the default model: a model the user typed may reject them */
export function buildRequest(config: AiConfig, prompt: Prompt): { url: string; init: RequestInit } {
  const model = modelOf(config);
  const tuned = model === PROVIDERS[config.provider].defaultModel;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let url: string;
  let body: unknown;

  if (config.provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages';
    headers['x-api-key'] = config.apiKey;
    headers['anthropic-version'] = '2026-10-21';
    // needed when the dev page calls from a page origin; harmless from the background
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    body = {
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      stream: true,
      system: prompt.system,
      messages: [{ role: 'user', content: prompt.user }],
      ...(tuned ? { output_config: { effort: 'low' } } : {}),
    };
  } else if (config.provider === 'openai') {
    url = 'https://api.openai.com/v1/responses';
    headers.Authorization = `Bearer ${config.apiKey}`;
    body = {
      model,
      instructions: prompt.system,
      input: prompt.user,
      stream: true,
      store: false, // do not keep the exchange on OpenAI's side
      max_output_tokens: MAX_OUTPUT_TOKENS,
      ...(tuned ? { reasoning: { effort: 'low' } } : {}),
    };
  } else {
    url = 'https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse';
    headers['x-goog-api-key'] = config.apiKey;
    headers['Api-Revision'] = '2026-05-20';
    body = {
      model,
      input: prompt.user,
      system_instruction: prompt.system,
      stream: true,
      store: false, // the Interactions API stores interactions unless told not to
      generation_config: {
        max_output_tokens: MAX_OUTPUT_TOKENS,
        ...(tuned ? { thinking_level: 'low' } : {}),
      },
    };
  }

  return {
    url,
    init: {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    },
  };
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function parseJson(text: string): Json | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Json) : null;
  } catch {
    return null;
  }
}

/** The text of an answer as it streams. Throws an AskError for an error that arrives inside the stream. */
export async function* textDeltas(
  provider: Provider,
  events: AsyncIterable<SseEvent>
): AsyncGenerator<string> {
  const label = PROVIDERS[provider].label;
  const serverError = (detail: unknown) =>
    new AskError(
      'server',
      `${label} had a problem (${typeof detail === 'string' ? detail : 'unknown'}). Try again.`
    );
  let yielded = false;
  let refusal = false;

  for await (const { data } of events) {
    if (data === '[DONE]') continue;
    const json = parseJson(data);
    if (!json) continue;

    if (provider === 'anthropic') {
      if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
        yielded = true;
        yield String(json.delta.text);
      } else if (json.type === 'error') {
        throw serverError(json.error?.message);
      } else if (json.type === 'message_delta' && json.delta?.stop_reason === 'refusal') {
        refusal = true;
      }
    } else if (provider === 'openai') {
      if (json.type === 'response.output_text.delta') {
        yielded = true;
        yield String(json.delta);
      } else if (json.type === 'response.failed' || json.type === 'error') {
        throw serverError(json.response?.error?.message ?? json.message);
      } else if (json.type === 'response.refusal.delta') {
        refusal = true;
      }
    } else {
      if (json.error) throw serverError(json.error.message);
      if (json.event_type === 'step.delta' && json.delta?.type === 'text') {
        yielded = true;
        yield String(json.delta.text);
      }
    }
  }

  if (refusal && !yielded) throw new AskError('blocked', `${label} declined to answer this one.`);
}

export function httpError(
  provider: Provider,
  status: number,
  body: string,
  model: string
): AskError {
  const label = PROVIDERS[provider].label;
  const message = parseJson(body)?.error?.message;
  const detail = typeof message === 'string' ? message.slice(0, 200) : '';

  if (
    status === 401 ||
    status === 403 ||
    (provider === 'gemini' && status === 400 && detail.includes('API key'))
  ) {
    return new AskError('auth', `${label} rejected the key. Check it and try again.`);
  }
  if (status === 404) {
    return new AskError(
      'model',
      `${label} doesn't have the model “${model}”. Clear the model field to use the default.`
    );
  }
  if (status === 429)
    return new AskError('rate', `${label} is rate limiting this key. Try again in a moment.`);
  if (status >= 500)
    return new AskError('server', `${label} had a problem (${status}). Try again.`);
  return new AskError('server', `${label} refused the request: ${detail || status}`);
}
