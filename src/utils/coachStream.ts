import type { AppLanguageCode } from '../../shared/languages.ts';
import type { AiProviderSource, ChatMessage, CoachAction, FinancialSnapshotPayload } from '../types.ts';
import { getAuthHeaders } from './api.ts';

export interface StreamCoachParams {
  snapshot: FinancialSnapshotPayload;
  message: string;
  history: Pick<ChatMessage, 'role' | 'text'>[];
  language?: AppLanguageCode;
  demoMode?: boolean;
  signal: AbortSignal;
  onStatus?: (phase: 'thinking' | 'writing') => void;
  onDelta?: (accumulatedText: string) => void;
  onActions?: (actions: CoachAction[]) => void;
}

export interface StreamCoachResult {
  reply: string;
  actions: CoachAction[];
  provider?: AiProviderSource;
  model?: string;
}

export async function streamCoachReply({
  snapshot,
  message,
  history,
  language = 'en-IN',
  demoMode = false,
  signal,
  onStatus,
  onDelta,
  onActions,
}: StreamCoachParams): Promise<StreamCoachResult> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/coach', {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      snapshot,
      message,
      language,
      demoMode,
      stream: true,
      history: history.map((m) => ({
        role: m.role,
        text: m.text,
      })),
    }),
  });

  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok && !contentType.includes('text/event-stream')) {
    const rawText = await res.text();
    let errMsg = `AI Coach returned an error (${res.status}). Please try again.`;
    try {
      const parsed = JSON.parse(rawText) as { error?: unknown };
      if (typeof parsed.error === 'string') errMsg = parsed.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }

  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = (await res.json()) as {
      reply?: unknown;
      actions?: CoachAction[];
      provider?: AiProviderSource;
      model?: string;
      error?: unknown;
    };
    const reply = String(data.reply ?? '').trim();
    const actions = Array.isArray(data.actions) ? data.actions : [];
    if (!reply && actions.length === 0) {
      throw new Error('No reply received from the AI Coach. Please try again.');
    }
    return {
      reply,
      actions,
      provider: data.provider,
      model: data.model,
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulatedText = '';
  let collectedActions: CoachAction[] = [];
  let doneReply: string | null = null;
  let doneProvider: AiProviderSource | undefined;
  let doneModel: string | undefined;
  let streamError: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const lines = frame.split('\n');
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) continue;
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      } catch {
        continue;
      }

      if (eventName === 'status') {
        if (payload.phase === 'thinking' || payload.phase === 'writing') {
          onStatus?.(payload.phase);
        }
      } else if (eventName === 'delta' && typeof payload.text === 'string') {
        accumulatedText += payload.text;
        onDelta?.(accumulatedText);
      } else if (eventName === 'actions' && Array.isArray(payload.actions)) {
        collectedActions = payload.actions as CoachAction[];
        onActions?.(collectedActions);
      } else if (eventName === 'done') {
        if (typeof payload.reply === 'string') {
          doneReply = payload.reply.trim();
        }
        if (Array.isArray(payload.actions)) {
          collectedActions = payload.actions as CoachAction[];
        }
        if (
          payload.provider === 'sarvam' ||
          payload.provider === 'gemini' ||
          payload.provider === 'local' ||
          payload.provider === 'demo'
        ) {
          doneProvider = payload.provider;
        }
        if (typeof payload.model === 'string') {
          doneModel = payload.model;
        }
      } else if (eventName === 'error' && typeof payload.error === 'string') {
        streamError = payload.error;
      }
    }
  }

  if (streamError) {
    throw new Error(streamError);
  }

  const finalReply = (doneReply ?? accumulatedText).trim();
  if (!finalReply && collectedActions.length === 0) {
    throw new Error('No reply received from the AI Coach. Please try again.');
  }

  return {
    reply: finalReply,
    actions: collectedActions,
    provider: doneProvider,
    model: doneModel,
  };
}

export function shouldAutoApplyCoachAction(action: CoachAction): boolean {
  return action.kind === 'add_transaction' || action.kind === 'update_transaction';
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read audio recording.'));
    reader.readAsDataURL(blob);
  });
}

export function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c));
}
