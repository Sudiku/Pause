import { postApi } from './api.ts';

export const BULBUL_LANGUAGES = [
  { code: 'en-IN', label: 'English (IN)' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'ta-IN', label: 'Tamil' },
  { code: 'te-IN', label: 'Telugu' },
  { code: 'kn-IN', label: 'Kannada' },
  { code: 'ml-IN', label: 'Malayalam' },
  { code: 'bn-IN', label: 'Bengali' },
  { code: 'mr-IN', label: 'Marathi' },
  { code: 'gu-IN', label: 'Gujarati' },
  { code: 'pa-IN', label: 'Punjabi' },
  { code: 'od-IN', label: 'Odia' },
] as const;

export const BULBUL_SPEAKERS = [
  { id: 'shubh', label: 'Shubh' },
  { id: 'simran', label: 'Simran' },
  { id: 'ritu', label: 'Ritu' },
  { id: 'aditya', label: 'Aditya' },
  { id: 'priya', label: 'Priya' },
  { id: 'kavya', label: 'Kavya' },
  { id: 'kabir', label: 'Kabir' },
] as const;

export type BulbulLanguageCode = (typeof BULBUL_LANGUAGES)[number]['code'];
export type BulbulSpeakerId = (typeof BULBUL_SPEAKERS)[number]['id'];

const LANG_KEY = 'pause-bulbul-lang';
const SPEAKER_KEY = 'pause-bulbul-speaker';

export function getSavedBulbulPrefs(): { languageCode: BulbulLanguageCode; speaker: BulbulSpeakerId } {
  try {
    const savedLang = localStorage.getItem(LANG_KEY);
    const savedSpeaker = localStorage.getItem(SPEAKER_KEY);
    const languageCode = BULBUL_LANGUAGES.some((l) => l.code === savedLang)
      ? (savedLang as BulbulLanguageCode)
      : 'en-IN';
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
    localStorage.setItem(LANG_KEY, languageCode);
    localStorage.setItem(SPEAKER_KEY, speaker);
  } catch {
    // ignore storage quota errors
  }
}

let activeAudio: HTMLAudioElement | null = null;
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
  if (activeStopNotify) {
    const notify = activeStopNotify;
    activeStopNotify = null;
    notify();
  }
}

export async function speakWithBulbul(params: {
  text: string;
  languageCode: BulbulLanguageCode;
  speaker: BulbulSpeakerId;
  onStopOrEnd?: () => void;
}): Promise<void> {
  stopBulbulPlayback();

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
}
