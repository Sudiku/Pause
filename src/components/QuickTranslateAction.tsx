import { useEffect, useState } from 'react';
import { Languages, Loader2, X } from 'lucide-react';
import {
  APP_LANGUAGES,
  getLanguageMeta,
  type AppLanguageCode,
} from '../../shared/languages.ts';
import type { TranslateResult } from '../../shared/types.ts';
import { postApi, sanitizeModelLabel } from '../utils/api.ts';

interface QuickTranslateActionProps {
  text: string;
  language: AppLanguageCode;
  demoMode?: boolean;
  compact?: boolean;
}

export function QuickTranslateAction({
  text,
  language,
  demoMode = false,
  compact = false,
}: QuickTranslateActionProps) {
  const defaultTarget: AppLanguageCode = language === 'en-IN' ? 'hi-IN' : language;
  const [open, setOpen] = useState(false);
  const [targetLang, setTargetLang] = useState<AppLanguageCode>(defaultTarget);
  const [mode, setMode] = useState<'translate' | 'transliterate'>('translate');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TranslateResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTargetLang(language === 'en-IN' ? 'hi-IN' : language);
    setResult(null);
    setError(null);
  }, [language, text]);

  const trimmed = text.trim();
  if (!trimmed) return null;

  async function runTranslate(
    nextLang: AppLanguageCode = targetLang,
    nextMode: 'translate' | 'transliterate' = mode
  ) {
    setLoading(true);
    setError(null);
    try {
      const data = await postApi<TranslateResult>('/api/translate', {
        text: trimmed.slice(0, 1200),
        targetLanguage: nextLang,
        mode: nextMode,
        demoMode,
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to translate right now.');
    } finally {
      setLoading(false);
    }
  }

  function handleToggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (!result && !loading) {
      void runTranslate(targetLang, mode);
    }
  }

  const detectedLabel =
    result?.detectedLanguage && result.detectedLanguage !== 'auto'
      ? getLanguageMeta(result.detectedLanguage).label
      : 'Auto-detected';

  const providerBadge =
    result?.provider === 'gemini'
      ? `Gemini backup · ${sanitizeModelLabel(result.model, 'gemini-2.5-flash')}`
      : result?.provider === 'demo'
        ? 'Demo preview · Mayura'
        : `Mayura · ${sanitizeModelLabel(result?.model, 'mayura:v1')}`;

  return (
    <div className={compact ? 'inline-block max-w-full' : 'w-full'}>
      <button
        type="button"
        onClick={handleToggle}
        title="Translate or transliterate with Mayura / Sarvam Translate"
        aria-expanded={open}
        className={`inline-flex items-center gap-1 rounded-lg border border-line bg-surface hover:border-emerald-brand text-ink-secondary hover:text-ink font-medium transition-colors cursor-pointer ${
          compact ? 'min-h-[24px] px-1.5 text-[10px]' : 'min-h-[26px] px-2 text-[11px]'
        }`}
      >
        <Languages className={compact ? 'w-2.5 h-2.5 text-emerald-brand' : 'w-3 h-3 text-emerald-brand'} />
        <span>{open ? 'Hide' : 'Translate'}</span>
      </button>

      {open && (
        <div className="mt-2 rounded-xl border border-line bg-canvas p-2.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Target translation language"
                value={targetLang}
                onChange={(e) => {
                  const next = e.target.value as AppLanguageCode;
                  setTargetLang(next);
                  void runTranslate(next, mode);
                }}
                className="min-h-[28px] px-2 rounded-lg bg-surface border border-line text-[11px] text-ink"
              >
                {APP_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label} ({l.nativeLabel})
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-lg bg-surface-muted p-0.5 border border-line">
                {(['translate', 'transliterate'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMode(m);
                      void runTranslate(targetLang, m);
                    }}
                    className={`min-h-[22px] px-2 rounded-md text-[10px] font-medium capitalize transition-colors cursor-pointer ${
                      mode === m
                        ? 'bg-surface text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close translation"
              className="p-1 rounded-md text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="flex items-center gap-1.5 text-[11px] text-ink-muted py-1">
              <Loader2 className="w-3 h-3 animate-spin text-emerald-brand" />
              <span>Translating with Mayura...</span>
            </div>
          ) : error ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-crimson-text py-0.5">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void runTranslate(targetLang, mode)}
                className="underline font-medium cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : result ? (
            <div className="space-y-1">
              <p className="text-xs text-ink leading-relaxed whitespace-pre-line">
                {result.translatedText}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-ink-muted">
                <span>Detected: {detectedLabel}</span>
                <span className="font-medium text-emerald-text">
                  Powered by {providerBadge}
                </span>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
