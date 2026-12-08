// Where the user's provider, key and model live. Deliberately not part of shared/storage.ts: nothing
// here goes through WriteOp or toChange, so the key can't reach a backup, "Delete all" or another tab's
// store. Only the background script (and the dev page, which has no background) calls these; tabs
// ask the background instead (content/askService.ts).
import { STORAGE_KEYS } from '../constants';
import { extensionApi, isExtensionContext } from '../storage';
import type { AiConfig, AiStatus, Provider } from './providers';

const PROVIDER_IDS: Provider[] = ['anthropic', 'openai', 'gemini'];

function validate(value: unknown): AiConfig | null {
  if (typeof value !== 'object' || value === null) return null;
  const { provider, apiKey, model } = value as Record<string, unknown>;
  if (!PROVIDER_IDS.includes(provider as Provider)) return null;
  if (typeof apiKey !== 'string' || !apiKey) return null;
  return { provider: provider as Provider, apiKey, model: typeof model === 'string' ? model : '' };
}

export async function readAiConfig(): Promise<AiConfig | null> {
  if (isExtensionContext()) {
    const items = await (await extensionApi()).storage.local.get(STORAGE_KEYS.AI);
    return validate(items[STORAGE_KEYS.AI]);
  }
  try {
    return validate(JSON.parse(localStorage.getItem(STORAGE_KEYS.AI) ?? 'null'));
  } catch {
    return null;
  }
}

export async function saveAiConfig(config: AiConfig): Promise<void> {
  const clean: AiConfig = {
    provider: config.provider,
    apiKey: config.apiKey.trim(),
    model: config.model.trim(),
  };
  if (!validate(clean)) throw new Error('Paste your API key.');
  if (isExtensionContext()) {
    await (await extensionApi()).storage.local.set({ [STORAGE_KEYS.AI]: clean });
  } else {
    localStorage.setItem(STORAGE_KEYS.AI, JSON.stringify(clean));
  }
}

export async function clearAiConfig(): Promise<void> {
  if (isExtensionContext()) {
    await (await extensionApi()).storage.local.remove(STORAGE_KEYS.AI);
  } else {
    localStorage.removeItem(STORAGE_KEYS.AI);
  }
}

/** What a tab may know: never the key */
export const toStatus = (config: AiConfig | null): AiStatus => ({
  provider: config?.provider ?? null,
  model: config?.model ?? '',
  hasKey: !!config?.apiKey,
});
