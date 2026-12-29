import type { AiProviderSource } from '../../shared/types.ts';
import { auth } from '../firebase.ts';
import { getJudgeToken } from './judgeSession.ts';

const REQUEST_TIMEOUT_MS = 45_000;

export interface ServerHealth {
  ok: boolean;
  aiProvider: 'sarvam' | 'gemini' | 'none';
  aiProviders: string[];
  bankEnabled: boolean;
  sarvamConfigured: boolean;
  geminiConfigured: boolean;
  demoModeAvailable?: boolean;
  models?: {
    chat?: string;
    prism?: string;
    backupChat?: string | null;
    speechToText?: string;
    dictate?: string;
    tts?: string;
    translate?: string;
    docAi?: string;
    voiceAgent?: string;
    tokenFactory?: string;
    tokenFactoryModels?: string[];
    contentStudio?: string;
  };
  supportedLanguages?: {
    code: string;
    label: string;
    nativeLabel: string;
  }[];
}

export async function fetchServerHealth(): Promise<ServerHealth | null> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return null;
    return (await res.json()) as ServerHealth;
  } catch {
    return null;
  }
}

const SECRET_LIKE_MODEL_RE = /^(sk[-_]|pk[-_]|aiza|xox[baprs]-|gh[pousr]_|bearer\s)/i;
const VALID_MODEL_DISPLAY_RE = /^[a-z0-9][a-z0-9._:+\s-]{1,47}$/i;

/** Defense-in-depth: never render API-key-like strings as a model label in the UI. */
export function sanitizeModelLabel(model: string | null | undefined, fallback: string): string {
  const candidate = model?.trim();
  if (!candidate) return fallback;
  if (SECRET_LIKE_MODEL_RE.test(candidate) || !VALID_MODEL_DISPLAY_RE.test(candidate)) {
    return fallback;
  }
  return candidate;
}

export function formatProviderAttribution(
  source?: AiProviderSource,
  model?: string
): string | null {
  if (!source) return null;
  if (source === 'sarvam') {
    return `Sarvam · ${sanitizeModelLabel(model, 'sarvam-105b')}`;
  }
  if (source === 'gemini') {
    return `Gemini backup · ${sanitizeModelLabel(model, 'gemini-2.5-flash')}`;
  }
  if (source === 'demo') {
    return 'Demo preview';
  }
  return 'PAUSE local math';
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const judgeToken = getJudgeToken();
  if (judgeToken) {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${judgeToken}`,
    };
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to use this feature.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

/** Calls a signed-in API endpoint and throws an Error with a user-friendly message on failure. */
export async function postApi<T>(
  path: string,
  body: unknown,
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<T> {
  const headers = await getAuthHeaders();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify(body),
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const message = (data as { error?: unknown } | null)?.error;
      throw new Error(
        typeof message === 'string'
          ? message
          : `The server returned an error (${res.status}). Please try again.`
      );
    }
    if (!data || typeof data !== 'object') {
      throw new Error('Received an unexpected reply from the server. Please try again.');
    }
    return data as T;
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error('This is taking longer than expected. Please try again.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Calls a signed-in GET API endpoint and returns parsed JSON. */
export async function getApi<T>(path: string, timeoutMs: number = 15_000): Promise<T> {
  const headers = await getAuthHeaders();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(`The server returned an error (${res.status}).`);
    }
    return data as T;
  } finally {
    clearTimeout(timeoutId);
  }
}
