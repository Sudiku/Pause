import {
  APP_LANGUAGES,
  getLanguageMeta,
  normalizeAppLanguage,
  type AppLanguageCode,
} from '../../shared/languages.ts';
import { postApi } from './api.ts';

export const BULBUL_LANGUAGES = APP_LANGUAGES.map((l) => ({
  code: l.code,
  label: l.label,
  nativeLabel: l.nativeLabel,
}));

export const BULBUL_SPEAKERS = [
  { id: 'shubh', label: 'Shubh' },
  { id: 'simran', label: 'Simran' },
  { id: 'ritu', label: 'Ritu' },
  { id: 'aditya', label: 'Aditya' },
  { id: 'priya', label: 'Priya' },
  { id: 'kavya', label: 'Kavya' },
  { id: 'kabir', label: 'Kabir' },
] as const;

export type BulbulLanguageCode = AppLanguageCode;
export type BulbulSpeakerId = (typeof BULBUL_SPEAKERS)[number]['id'];

const LANG_KEY = 'pause-bulbul-lang';
const SPEAKER_KEY = 'pause-bulbul-speaker';
const DEMO_PREVIEW_KEY = 'pause-demo-preview';

export function getSavedBulbulPrefs(): { languageCode: BulbulLanguageCode; speaker: BulbulSpeakerId } {
  try {
    const savedLang = localStorage.getItem(LANG_KEY);
    const savedSpeaker = localStorage.getItem(SPEAKER_KEY);
    const languageCode = normalizeAppLanguage(savedLang);
    const speaker = BULBUL_SPEAKERS.some((s) => s.id === savedSpeaker)
      ? (savedSpeaker as BulbulSpeakerId)
      : 'shubh';
    return { languageCode, speaker };
  } catch {
    return { languageCode: 'en-IN', speaker: 'shubh' };
  }
}

export function saveBulbulPrefs(languageCode: BulbulLanguageCode, speaker: BulbulSpeakerId) {
  try {
    localStorage.setItem(LANG_KEY, normalizeAppLanguage(languageCode));
    localStorage.setItem(SPEAKER_KEY, speaker);
  } catch {
    // ignore storage quota errors
  }
}

export function getSavedDemoMode(): boolean {
  try {
    return localStorage.getItem(DEMO_PREVIEW_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveDemoMode(enabled: boolean) {
  try {
    localStorage.setItem(DEMO_PREVIEW_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

export function isWebSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined';
}

function cleanTextClientSide(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/\r?\n+/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 1800);
}

let activeAudio: HTMLAudioElement | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeStopNotify: (() => void) | null = null;

export function stopBulbulPlayback() {
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.src = '';
    } catch {
      // ignore
    }
    activeAudio = null;
  }
  if (activeUtterance && isWebSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    activeUtterance = null;
  }
  if (activeStopNotify) {
    const notify = activeStopNotify;
    activeStopNotify = null;
    notify();
  }
}

function playWithWebSpeech(
  text: string,
  languageCode: BulbulLanguageCode,
  onStopOrEnd?: () => void
): void {
  if (!isWebSpeechSynthesisSupported()) {
    throw new Error('Speech playback is not supported in this browser.');
  }
  const clean = cleanTextClientSide(text);
  if (!clean) {
    throw new Error('Nothing to read aloud.');
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  const meta = getLanguageMeta(languageCode);
  utterance.lang = meta.speechLang;

  const voices = window.speechSynthesis.getVoices();
  const prefix = meta.speechLang.split('-')[0].toLowerCase();
  const match =
    voices.find((v) => v.lang.toLowerCase() === meta.speechLang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (match) {
    utterance.voice = match;
  }

  activeUtterance = utterance;
  activeStopNotify = onStopOrEnd ?? null;

  const finish = () => {
    if (activeUtterance === utterance) {
      activeUtterance = null;
      const notify = activeStopNotify;
      activeStopNotify = null;
      notify?.();
    }
  };
  utterance.onend = finish;
  utterance.onerror = finish;

  window.speechSynthesis.speak(utterance);
}

export interface SpeakResult {
  source: 'sarvam-bulbul' | 'web-speech';
  warning?: string;
}

export async function speakWithBulbul(params: {
  text: string;
  languageCode: BulbulLanguageCode;
  speaker: BulbulSpeakerId;
  demoMode?: boolean;
  allowWebSpeechFallback?: boolean;
  onStopOrEnd?: () => void;
}): Promise<SpeakResult> {
  stopBulbulPlayback();

  const allowFallback = params.allowWebSpeechFallback !== false;

  if (params.demoMode && allowFallback && isWebSpeechSynthesisSupported()) {
    playWithWebSpeech(params.text, params.languageCode, params.onStopOrEnd);
    return {
      source: 'web-speech',
      warning: 'Demo Preview active — speaking using your browser voice.',
    };
  }

  try {
    const data = await postApi<{ audioBase64?: unknown; mimeType?: unknown }>('/api/tts', {
      text: params.text,
      languageCode: params.languageCode,
      speaker: params.speaker,
    });

    const base64 = typeof data.audioBase64 === 'string' ? data.audioBase64 : '';
    const mime = typeof data.mimeType === 'string' ? data.mimeType : 'audio/mpeg';
    if (!base64) {
      throw new Error('Could not generate speech audio.');
    }

    const audio = new Audio(`data:${mime};base64,${base64}`);
    activeAudio = audio;
    activeStopNotify = params.onStopOrEnd ?? null;

    audio.onended = () => {
      if (activeAudio === audio) {
        activeAudio = null;
        const notify = activeStopNotify;
        activeStopNotify = null;
        notify?.();
      }
    };
    audio.onerror = () => {
      if (activeAudio === audio) {
        activeAudio = null;
        const notify = activeStopNotify;
        activeStopNotify = null;
        notify?.();
      }
    };

    await audio.play();
    return { source: 'sarvam-bulbul' };
  } catch (err) {
    if (allowFallback && isWebSpeechSynthesisSupported()) {
      playWithWebSpeech(params.text, params.languageCode, params.onStopOrEnd);
      const reason = err instanceof Error ? err.message : 'Sarvam Bulbul unavailable';
      return {
        source: 'web-speech',
        warning: `${reason} Switched to browser voice playback.`,
      };
    }
    throw err;
  }
}
