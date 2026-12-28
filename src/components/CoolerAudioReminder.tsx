import { useEffect, useRef, useState } from 'react';
import { Loader2, Play, Square, Volume2 } from 'lucide-react';
import { getLanguageMeta, type AppLanguageCode } from '../../shared/languages.ts';
import type {
  ContentStudioVoiceSummary,
  CoolerAudioReminderResult,
  CurrencyCode,
} from '../../shared/types.ts';
import { getApi, postApi, sanitizeModelLabel } from '../utils/api.ts';
import { getSavedBulbulPrefs, isWebSpeechSynthesisSupported } from '../utils/tts.ts';

interface CoolerAudioReminderProps {
  item: string;
  price: number;
  currency: CurrencyCode;
  language: AppLanguageCode;
  demoMode?: boolean;
}

export function CoolerAudioReminder({
  item,
  price,
  currency,
  language,
  demoMode = false,
}: CoolerAudioReminderProps) {
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [result, setResult] = useState<CoolerAudioReminderResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playbackNote, setPlaybackNote] = useState<string | null>(null);
  const [clonedVoices, setClonedVoices] = useState<ContentStudioVoiceSummary[]>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (demoMode) return;
    let active = true;
    getApi<{ voices?: ContentStudioVoiceSummary[] }>('/api/content-studio/voices')
      .then((res) => {
        if (active && Array.isArray(res?.voices) && res.voices.length > 0) {
          setClonedVoices(res.voices);
        }
      })
      .catch(() => {
        // Optional enhancement; silently fall back to Bulbul v3
      });
    return () => {
      active = false;
    };
  }, [demoMode]);

  function stopPlayback() {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.src = '';
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    if (isWebSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setPlaying(false);
  }

  useEffect(() => {
    return () => stopPlayback();
  }, []);

  function playWithBrowserVoice(text: string) {
    if (!isWebSpeechSynthesisSupported()) {
      setPlaybackNote('Script ready — audio playback not supported in this browser.');
      setPlaying(false);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const meta = getLanguageMeta(language);
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = meta.speechLang;
      utt.onend = () => setPlaying(false);
      utt.onerror = () => setPlaying(false);
      setPlaybackNote(demoMode ? 'Demo Preview · browser voice' : 'Browser voice fallback');
      setPlaying(true);
      window.speechSynthesis.speak(utt);
    } catch {
      setPlaying(false);
    }
  }

  async function playClip(data: CoolerAudioReminderResult) {
    stopPlayback();
    if (data.audioBase64) {
      try {
        const mime = data.mimeType || 'audio/wav';
        const audio = new Audio(`data:${mime};base64,${data.audioBase64}`);
        audioRef.current = audio;
        setPlaying(true);
        setPlaybackNote(`Playing ${sanitizeModelLabel(data.model, 'Bulbul v3')} clip`);
        audio.onended = () => setPlaying(false);
        audio.onerror = () => {
          setPlaying(false);
          playWithBrowserVoice(data.script);
        };
        await audio.play();
        return;
      } catch {
        setPlaying(false);
      }
    }
    playWithBrowserVoice(data.script);
  }

  async function handleGenerateOrToggle() {
    if (playing) {
      stopPlayback();
      return;
    }
    if (result) {
      void playClip(result);
      return;
    }
    setLoading(true);
    setError(null);
    setPlaybackNote(null);
    try {
      const { speaker } = getSavedBulbulPrefs();
      const data = await postApi<CoolerAudioReminderResult>('/api/content-studio/cooler-nudge', {
        item,
        price,
        currency,
        language,
        speaker,
        clonedVoiceId: selectedVoiceId || undefined,
        demoMode,
      });
      setResult(data);
      void playClip(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate audio reminder.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleGenerateOrToggle()}
          disabled={loading}
          className="min-h-[30px] px-2.5 rounded-lg border border-line bg-canvas hover:border-emerald-brand text-[11px] font-medium text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="w-3 h-3 animate-spin text-emerald-brand" />
          ) : playing ? (
            <Square className="w-2.5 h-2.5 fill-current text-crimson-brand" />
          ) : result ? (
            <Play className="w-3 h-3 text-emerald-brand" />
          ) : (
            <Volume2 className="w-3 h-3 text-emerald-brand" />
          )}
          <span>
            {loading
              ? 'Generating clip...'
              : playing
                ? 'Stop Reminder'
                : result
                  ? 'Play Reminder'
                  : 'Generate Cooler Audio Reminder'}
          </span>
        </button>

        {clonedVoices.length > 0 && (
          <select
            aria-label="Content Studio voice"
            value={selectedVoiceId}
            onChange={(e) => {
              setSelectedVoiceId(e.target.value);
              setResult(null);
            }}
            className="min-h-[30px] px-2 rounded-lg border border-line bg-canvas text-[11px] text-ink"
          >
            <option value="">Bulbul v3 (Default)</option>
            {clonedVoices.map((v) => (
              <option key={v.id} value={v.id}>
                Cloned: {v.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && <p className="text-[11px] text-crimson-text">{error}</p>}

      {result && (
        <div className="rounded-xl border border-line bg-canvas p-2.5 space-y-1">
          <p className="text-xs text-ink leading-snug">{result.script}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-ink-muted">
            <span>{playbackNote || `Voice: ${result.speaker}`}</span>
            <span className="font-medium text-emerald-text">
              {result.voiceSource === 'voice-cloning'
                ? 'Powered by Content Studio · Voice Cloning'
                : 'Powered by Content Studio · Bulbul v3'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
