import type { ReactNode } from 'react';
import {
  ArrowLeftRight,
  LayoutDashboard,
  PieChart,
  PlusCircle,
  Repeat,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { getUiCopy } from '../../shared/i18n.ts';
import type { AppLanguageCode } from '../../shared/languages.ts';

interface GuideItem {
  title: string;
  description: string;
  icon: LucideIcon;
  accentClass: string;
}

const GUIDE_ITEMS: GuideItem[] = [
  {
    title: 'Dashboard',
    description:
      'Your main financial overview showing your current balances, income vs. spending, and overall progress at a glance.',
    icon: LayoutDashboard,
    accentClass: 'bg-emerald-soft text-emerald-brand',
  },
  {
    title: 'Ledger',
    description:
      'A complete history log of all your recorded transactions, deposits, and expenses.',
    icon: ArrowLeftRight,
    accentClass: 'bg-surface-muted text-ink',
  },
  {
    title: 'Income & Spending',
    description:
      'Where you add new money coming in or log what you spend so your numbers stay up to date.',
    icon: PlusCircle,
    accentClass: 'bg-emerald-soft text-emerald-brand',
  },
  {
    title: 'AI Coach',
    description:
      'Your smart financial assistant that analyzes your habits, answers questions, and gives personalized money advice.',
    icon: Sparkles,
    accentClass: 'bg-emerald-soft text-emerald-brand',
  },
  {
    title: 'Savings Goal',
    description:
      'Lets you set specific targets (like a trip, gadget, or milestone) and track how close you are to reaching them.',
    icon: Target,
    accentClass: 'bg-amber-soft text-amber-text',
  },
  {
    title: 'Budget Planner',
    description:
      "Helps you plan out your monthly limits by category so you don't accidentally overspend.",
    icon: PieChart,
    accentClass: 'bg-surface-muted text-ink',
  },
  {
    title: 'Subscriptions',
    description:
      'Tracks all your recurring monthly bills and memberships in one place so nothing catches you by surprise.',
    icon: Repeat,
    accentClass: 'bg-amber-soft text-amber-text',
  },
  {
    title: 'Before Buying',
    description:
      'Helps you pause and check whether an impulse purchase fits your budget and goals before you spend the money.',
    icon: ShieldCheck,
    accentClass: 'bg-emerald-soft text-emerald-brand',
  },
  {
    title: 'Settings',
    description:
      'Where you can manage your account preferences, currency, and app setup.',
    icon: Settings,
    accentClass: 'bg-surface-muted text-ink',
  },
];

export function AppGuideContent({
  beforeCards,
  language = 'en-IN',
}: {
  beforeCards?: ReactNode;
  language?: AppLanguageCode;
} = {}) {
  const ui = getUiCopy(language);
  const localizedTitles: Record<string, string> = {
    Dashboard: ui.nav.dashboard.label,
    Ledger: ui.nav.transactions.label,
    'AI Coach': ui.nav.coach.label,
    'Savings Goal': ui.nav.goals.label,
    'Budget Planner': ui.nav.budget.label,
    Subscriptions: ui.nav.subscriptions.label,
    'Before Buying': ui.nav.buy.label,
    Settings: ui.nav.settings.label,
  };
  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-surface border border-line p-5 sm:p-6">
        <p className="text-sm sm:text-[15px] leading-relaxed text-ink-secondary">
          {ui.guide.intro}
        </p>
      </div>

      {beforeCards}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {GUIDE_ITEMS.map((item) => {
          const Icon = item.icon;
          const displayTitle = localizedTitles[item.title] ?? item.title;
          return (
            <article
              key={item.title}
              className="rounded-2xl bg-surface border border-line p-5 flex flex-col gap-3 transition-colors hover:border-emerald-brand/40"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 ${item.accentClass}`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <h2 className="font-display text-base font-bold text-ink">{displayTitle}</h2>
              </div>
              <p className="text-sm leading-relaxed text-ink-secondary">{item.description}</p>
            </article>
          );
        })}
      </div>
    </div>
  );
}
