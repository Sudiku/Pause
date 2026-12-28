import { BookOpen, PiggyBank, ShieldAlert, Wallet } from 'lucide-react';
import { getUiCopy } from '../../shared/i18n.ts';
import type { AppLanguageCode } from '../../shared/languages.ts';
import { AppGuideContent } from './AppGuideContent.tsx';

export function HowToUseView({ language = 'en-IN' }: { language?: AppLanguageCode }) {
  const g = getUiCopy(language).guide;
  const CORE_TERMS = [
    {
      title: g.spendingTitle,
      description: g.spendingDesc,
      icon: Wallet,
      accentClass: 'bg-surface-muted text-ink',
    },
    {
      title: g.savingsTitle,
      description: g.savingsDesc,
      icon: PiggyBank,
      accentClass: 'bg-emerald-soft text-emerald-brand',
    },
    {
      title: g.emergencyTitle,
      description: g.emergencyDesc,
      icon: ShieldAlert,
      accentClass: 'bg-amber-soft text-amber-text',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-emerald-soft text-emerald-brand inline-flex items-center justify-center shrink-0 mt-0.5">
          <BookOpen className="w-5 h-5" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-bold text-ink tracking-tight">{g.title}</h1>
          <p className="text-sm text-ink-secondary mt-0.5">{g.subtitle}</p>
        </div>
      </div>

      <AppGuideContent
        language={language}
        beforeCards={
          <section className="rounded-2xl bg-surface border border-line p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-ink">{g.bucketsTitle}</h2>
              <p className="text-xs sm:text-sm text-ink-secondary mt-0.5">{g.bucketsSub}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {CORE_TERMS.map((term) => {
                const Icon = term.icon;
                return (
                  <div
                    key={term.title}
                    className="rounded-xl bg-canvas border border-line p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 ${term.accentClass}`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <h3 className="font-display text-sm font-bold text-ink">{term.title}</h3>
                    </div>
                    <p className="text-sm leading-relaxed text-ink-secondary">{term.description}</p>
                  </div>
                );
              })}
            </div>
          </section>
        }
      />
    </div>
  );
}
