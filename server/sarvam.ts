import type { SarvamAI } from 'sarvamai';
import {
  APP_LANGUAGES,
  getLanguageMeta,
  normalizeAppLanguage,
  type AppLanguageCode,
} from '../shared/languages.ts';
import { formatMoney } from '../shared/finance.ts';
import {
  computePauseDecisionBaseline,
  normalizeProbabilities,
} from '../shared/purchase.ts';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  type AIInsight,
  type CurrencyCode,
  type FinancialSnapshotPayload,
  type PauseDecisionProbabilities,
  type PaymentMethod,
  type ScannedReceipt,
  type TransactionCategory,
} from '../shared/types.ts';

export const SARVAM_DICTATE_MODEL = 'dictate-v1';
export const SARVAM_TTS_MODEL = 'bulbul:v3' as const;
export const SARVAM_PRISM_MODEL = 'sarvam-prism';
export const SARVAM_TRANSLATE_MODEL = 'mayura:v1';
export const SARVAM_VOICE_AGENT_MODEL = 'sarvam-105b-conversations' as const;
export const SARVAM_TOKEN_FACTORY_MODELS = [
  'gemma4',
  'glm5.3-flash',
  'deepseekv4.1-flash-1017-interactive',
  'qwen38-27b',
] as const;
export const SARVAM_TOKEN_FACTORY_MODEL = 'gemma4' as const;

export type TokenFactoryModelId = (typeof SARVAM_TOKEN_FACTORY_MODELS)[number];

export function normalizeTokenFactoryModel(raw?: unknown): TokenFactoryModelId {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if ((SARVAM_TOKEN_FACTORY_MODELS as readonly string[]).includes(trimmed)) {
      return trimmed as TokenFactoryModelId;
    }
  }
  return SARVAM_TOKEN_FACTORY_MODEL;
}

export function normalizeVoiceCloningLanguage(raw?: unknown): SarvamAI.VoiceCloningLanguage {
  const normalized = normalizeAppLanguage(raw);
  return normalized as SarvamAI.VoiceCloningLanguage;
}

const SECRET_LIKE_PATTERN = /^(sk[-_]|pk[-_]|aiza|xox[baprs]-|gh[pousr]_|bearer\s)/i;
const VALID_MODEL_PATTERN = /^[a-z0-9][a-z0-9._:-]{1,47}$/i;

/** Ensures env model overrides are genuine model IDs and never leak API keys or secrets. */
export function resolveSafeModelId(
  raw: string | undefined,
  fallback: string,
  secrets: (string | undefined)[] = []
): string {
  const candidate = raw?.trim();
  if (!candidate) return fallback;
  if (SECRET_LIKE_PATTERN.test(candidate)) return fallback;
  if (!VALID_MODEL_PATTERN.test(candidate)) return fallback;
  // Block any long high-entropy token matching an env secret or looking like a key prefix_token
  for (const s of secrets) {
    const trimmed = s?.trim();
    if (trimmed && (candidate === trimmed || candidate.includes(trimmed) || trimmed.includes(candidate))) {
      return fallback;
    }
  }
  return candidate;
}

export const TTS_LANGUAGES: { code: SarvamAI.TextToSpeechLanguage; label: string }[] =
  APP_LANGUAGES.map((l) => ({
    code: l.code as SarvamAI.TextToSpeechLanguage,
    label: l.label,
  }));

export const TTS_LANGUAGE_CODES = new Set<string>(TTS_LANGUAGES.map((l) => l.code));

export const TTS_SPEAKERS: { id: SarvamAI.TextToSpeechSpeaker; label: string }[] = [
  { id: 'shubh', label: 'Shubh' },
  { id: 'simran', label: 'Simran' },
  { id: 'ritu', label: 'Ritu' },
  { id: 'aditya', label: 'Aditya' },
  { id: 'priya', label: 'Priya' },
  { id: 'kavya', label: 'Kavya' },
  { id: 'kabir', label: 'Kabir' },
  { id: 'rahul', label: 'Rahul' },
  { id: 'shreya', label: 'Shreya' },
  { id: 'rohan', label: 'Rohan' },
];

export const TTS_SPEAKER_IDS = new Set<string>(TTS_SPEAKERS.map((s) => s.id));

const DICTATE_LANGUAGE_MAP: Record<string, SarvamAI.DictateLanguageCode> = {
  auto: 'auto',
  'en-IN': 'en-IN',
  'hi-IN': 'hi-IN',
  'bn-IN': 'bn-IN',
  'kn-IN': 'kn-IN',
  'ml-IN': 'ml-IN',
  'mr-IN': 'mr-IN',
  'od-IN': 'or-IN',
  'or-IN': 'or-IN',
  'pa-IN': 'pa-IN',
  'ta-IN': 'ta-IN',
  'te-IN': 'te-IN',
  'gu-IN': 'gu-IN',
};

export function normalizeDictateLanguage(raw?: unknown): SarvamAI.DictateLanguageCode {
  if (typeof raw !== 'string') return 'auto';
  return DICTATE_LANGUAGE_MAP[raw.trim()] ?? 'auto';
}

export function normalizeSaarasLanguage(raw?: unknown): SarvamAI.SpeechToTextLanguage {
  if (typeof raw !== 'string') return 'unknown';
  const trimmed = raw.trim();
  if (trimmed === 'or-IN') return 'od-IN';
  if (TTS_LANGUAGE_CODES.has(trimmed)) {
    return trimmed as SarvamAI.SpeechToTextLanguage;
  }
  return 'unknown';
}

export function normalizeTtsLanguage(raw?: unknown): SarvamAI.TextToSpeechLanguage {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === 'or-IN') return 'od-IN';
    if (TTS_LANGUAGE_CODES.has(trimmed)) {
      return trimmed as SarvamAI.TextToSpeechLanguage;
    }
  }
  return 'en-IN';
}

export function normalizeTtsSpeaker(raw?: unknown): SarvamAI.TextToSpeechSpeaker {
  if (typeof raw === 'string' && TTS_SPEAKER_IDS.has(raw.trim().toLowerCase())) {
    return raw.trim().toLowerCase() as SarvamAI.TextToSpeechSpeaker;
  }
  return 'shubh';
}

/** Returns a system-prompt instruction telling Sarvam / Gemini which language to respond in. */
export function buildLanguageSystemInstruction(languageCode?: unknown): string {
  const meta = getLanguageMeta(languageCode);
  if (meta.code === 'en-IN') {
    return 'Respond in clear, warm English.';
  }
  return `Respond naturally in ${meta.promptName} using its native script, while keeping currency codes/symbols (e.g. MUR/Rs, INR/₹), numbers, JSON keys, and PAUSE tool argument enums strictly valid.`;
}

/** Extracts or normalizes buy / pause / 24h cooler probabilities so they always sum to 100. */
export function extractDecisionProbabilities(
  raw: Record<string, unknown> | null | undefined,
  fallback: PauseDecisionProbabilities
): PauseDecisionProbabilities {
  if (!raw || typeof raw !== 'object') return fallback;
  const buy = Number(raw.buy);
  const pause = Number(raw.pause);
  const cooler24h = Number(raw.cooler24h ?? raw.cooler_24h ?? raw.wait24h);
  if ([buy, pause, cooler24h].every((n) => Number.isFinite(n) && n >= 0) && buy + pause + cooler24h > 0) {
    return normalizeProbabilities(buy, pause, cooler24h);
  }
  return fallback;
}

/** Sample preview insights grounded in the user's snapshot when Demo Preview mode is active. */
export function buildDemoInsights(
  snapshot: FinancialSnapshotPayload,
  languageCode?: unknown
): AIInsight[] {
  const lang = normalizeAppLanguage(languageCode);
  const langMeta = getLanguageMeta(lang);
  const money = (n: number) => formatMoney(n, snapshot.currency);
  const personalBal = snapshot.personalBalance ?? snapshot.totalBalance;
  const savingsBal = snapshot.savingsBalance ?? 0;
  const topCat = snapshot.topCategories[0];
  const langTag = lang === 'en-IN' ? '' : ` (${langMeta.nativeLabel} preview)`;

  return [
    {
      title: `Daily runway & balances${langTag}`,
      body: `You hold ${money(personalBal)} in Personal spending and ${money(savingsBal)} in Savings, giving you ${money(snapshot.remainingDailyAllowance)} left for today.`,
      tone: snapshot.remainingDailyAllowance > 0 ? 'positive' : 'caution',
    },
    {
      title: topCat ? `Top spend: ${topCat.category}` : 'Keep tracking categories',
      body: topCat
        ? `${topCat.category} leads this month at ${money(topCat.amount)} out of ${money(snapshot.monthlyExpenses)} total expenses.`
        : `Add expenses in Ledger or by voice dictation to unlock category-level coaching.`,
      tone: snapshot.monthlyExpenses > snapshot.monthlyIncome && snapshot.monthlyIncome > 0 ? 'caution' : 'tip',
    },
    {
      title: 'Pause before impulse buys',
      body: `You have saved ${money(snapshot.skippedSavingsTotal)} by skipping non-essential buys. Put any non-urgent wish in the 24h cooler first.`,
      tone: 'tip',
    },
  ];
}

/** Sample preview coach reply grounded in the user's snapshot when Demo Preview mode is active. */
export function buildDemoCoachReply(
  question: string,
  snapshot: FinancialSnapshotPayload,
  languageCode?: unknown
): string {
  const lang: AppLanguageCode = normalizeAppLanguage(languageCode);
  const langMeta = getLanguageMeta(lang);
  const money = (n: number) => formatMoney(n, snapshot.currency);
  const personalBal = snapshot.personalBalance ?? snapshot.totalBalance;
  const savingsBal = snapshot.savingsBalance ?? 0;
  const emergencyBal = snapshot.emergencyBalance ?? 0;
  const { probabilities, goalImpact } = computePauseDecisionBaseline(
    snapshot,
    Math.max(1, Math.round(snapshot.dailyAllowance * 2 || 500)),
    false
  );

  const headerNote =
    lang === 'en-IN'
      ? ''
      : `\n\n_Sample preview note (${langMeta.label} / ${langMeta.nativeLabel}): connect SARVAM_API_KEY on the server for live ${langMeta.promptName} generation and native Bulbul TTS._`;

  return [
    `Here is a sample preview analysis of your question (“${question.slice(0, 80)}”) using your live PAUSE figures:`,
    '',
    '### Account Snapshot',
    `- **Personal spending:** **${money(personalBal)}** (remaining today: **${money(snapshot.remainingDailyAllowance)}**)`,
    `- **Savings balance:** **${money(savingsBal)}** · **Emergency fund:** **${money(emergencyBal)}**`,
    `- **Goal check:** ${goalImpact.summary} (24h cooler recommendation weight: **${probabilities.cooler24h}%**)`,
    '',
    `**Next step:** Set aside **${money(Math.max(50, Math.round(snapshot.dailyAllowance * 0.25)))}** unused daily allowance into Savings tonight.${headerNote}`,
  ].join('\n');
}

/** Localized motivational script fallback for Content Studio cooler audio reminders. */
export function buildDemoCoolerScript(
  item: string,
  price: number,
  currency: CurrencyCode,
  languageCode?: unknown
): string {
  const money = formatMoney(price, currency);
  const lang = normalizeAppLanguage(languageCode);
  const templates: Partial<Record<AppLanguageCode, string>> = {
    'hi-IN': `थोड़ा रुकिए! "${item}" (${money}) अभी आपकी 24 घंटे की कूलिंग-ऑफ़ सूची में है। कल शांत मन से तय कीजिए—जो आप आज बचाते हैं, वह सीधे आपके बचत लक्ष्य को मज़बूत करता है।`,
    'ta-IN': `சற்று நிறுத்துங்கள்! "${item}" (${money}) இப்போது 24 மணிநேர காத்திருப்பில் உள்ளது. நாளை அமைதியாக முடிவெடுங்கள்—இன்று சேமிப்பது உங்கள் இலக்குகளை வலுப்படுத்தும்.`,
    'te-IN': `ఒక్క క్షణం ఆగండి! "${item}" (${money}) 24 గంటల కూలింగ్-ఆఫ్‌లో ఉంది. రేపు ప్రశాంతంగా నిర్ణయించుకోండి—ఈరోజు ఆదా చేసే డబ్బు మీ లక్ష్యాలకు చేరువ చేస్తుంది.`,
    'kn-IN': `ಒಂದು ಕ್ಷಣ ನಿಲ್ಲಿ! "${item}" (${money}) 24 ಗಂಟೆಗಳ ಕಾಯುವ ಪಟ್ಟಿಯಲ್ಲಿದೆ. ನಾಳೆ ಶಾಂತವಾಗಿ ನಿರ್ಧರಿಸಿ—ಇಂದು ಉಳಿಸುವ ಹಣ ನಿಮ್ಮ ಗುರಿಯನ್ನು ಬಲಪಡಿಸುತ್ತದೆ.`,
    'ml-IN': `ഒന്ന് നിർത്തൂ! "${item}" (${money}) 24 മണിക്കൂർ കാത്തിരിപ്പ് പട്ടികയിലാണ്. നാളെ ശാന്തമായി തീരുമാനിക്കൂ—ഇന്ന് ലാഭിക്കുന്നത് നിങ്ങളുടെ ലക്ഷ്യങ്ങളിലേക്ക് അടുപ്പിക്കും.`,
    'mr-IN': `जरा थांबा! "${item}" (${money}) सध्या 24 तासांच्या प्रतीक्षा यादीत आहे. उद्या शांतपणे निर्णय घ्या—आजची बचत तुमच्या उद्दिष्टांना जवळ आणेल.`,
    'bn-IN': `একটু থামুন! "${item}" (${money}) ২৪ ঘণ্টার অপেক্ষার তালিকায় আছে। কাল ঠান্ডা মাথায় সিদ্ধান্ত নিন—আজকের সঞ্চয় আপনার লক্ষ্যকে আরও শক্ত করবে।`,
    'gu-IN': `જરા થોભો! "${item}" (${money}) 24 કલાકની રાહ યાદીમાં છે. કાલે શાંતિથી નિર્ણય લો—આજની બચત તમારા લક્ષ્યની નજીક લઈ જશે.`,
    'pa-IN': `ਥੋੜ੍ਹਾ ਰੁਕੋ! "${item}" (${money}) 24 ਘੰਟਿਆਂ ਦੀ ਉਡੀਕ ਸੂਚੀ ਵਿੱਚ ਹੈ। ਕੱਲ੍ਹ ਸ਼ਾਂਤ ਮਨ ਨਾਲ ਫੈਸਲਾ ਕਰੋ—ਅੱਜ ਦੀ ਬਚਤ ਤੁਹਾਡੇ ਟੀਚੇ ਨੂੰ ਮਜ਼ਬੂਤ ਕਰੇਗੀ।`,
    'od-IN': `ଟିକିଏ ଅଟକନ୍ତୁ! "${item}" (${money}) 24 ଘଣ୍ଟା ଅପେକ୍ଷା ତାଲିକାରେ ଅଛି। କାଲି ଶାନ୍ତ ଭାବରେ ନିଷ୍ପତ୍ତି ନିଅନ୍ତୁ—ଆଜିର ସଞ୍ଚୟ ଆପଣଙ୍କ ଲକ୍ଷ୍ୟକୁ ଶକ୍ତିଶାଳୀ କରିବ।`,
  };
  return (
    templates[lang] ??
    `Take a calm breath! "${item}" (${money}) is still cooling off for 24 hours. Sleep on it—skipping an impulse buy today puts real money straight toward the goals you care about most.`
  );
}

/** Deterministic multi-step savings checkup baseline for Cowork · Weekly Savings Agent. */
export function buildCoworkCheckupBaseline(input: {
  currency: CurrencyCode;
  streakDays: number;
  skippedSavingsTotal: number;
  skippedCount: number;
  remainingDailyAllowance: number;
  personalBalance: number;
  waitingCount: number;
  subscriptions: { id: string; name: string; monthlyCost: number; active: boolean; usageRating: string }[];
  goals: { id: string; name: string; currentAmount: number; targetAmount: number }[];
}) {
  const money = (n: number) => formatMoney(n, input.currency);
  const rarelyUsed = input.subscriptions.filter((s) => s.active && s.usageRating === 'rarely');
  const activeSubsTotal = input.subscriptions
    .filter((s) => s.active)
    .reduce((sum, s) => sum + s.monthlyCost, 0);
  const rarelyMonthly = rarelyUsed.reduce((sum, s) => sum + s.monthlyCost, 0);
  const topGoal = input.goals
    .filter((g) => g.targetAmount > g.currentAmount)
    .sort((a, b) => a.targetAmount - a.currentAmount - (b.targetAmount - b.currentAmount))[0];

  const actions: {
    id: string;
    kind: 'review_subscription' | 'pause_subscription' | 'move_to_goal' | 'sweep_allowance';
    title: string;
    description: string;
    estimatedImpact: number;
    subscriptionId?: string;
    goalId?: string;
    amount?: number;
    priority: 'high' | 'medium' | 'low';
  }[] = [];

  for (const sub of rarelyUsed.slice(0, 2)) {
    actions.push({
      id: `sub-${sub.id}`,
      kind: 'pause_subscription',
      title: `Pause “${sub.name}”`,
      description: `Marked as rarely used. Pausing frees ${money(sub.monthlyCost)}/month (${money(sub.monthlyCost * 12)}/yr).`,
      estimatedImpact: Math.round(sub.monthlyCost),
      subscriptionId: sub.id,
      priority: 'high',
    });
  }

  const sweepable = Math.max(0, Math.min(Math.round(input.personalBalance), Math.round(input.remainingDailyAllowance)));
  if (topGoal && input.skippedSavingsTotal > 0 && sweepable >= 50) {
    const goalBoost = Math.min(sweepable, Math.max(50, Math.round(sweepable * 0.5)));
    actions.push({
      id: `goal-${topGoal.id}`,
      kind: 'move_to_goal',
      title: `Boost “${topGoal.name}” by ${money(goalBoost)}`,
      description: `Lock in your ${input.skippedCount} cooler win(s) by transferring ${money(goalBoost)} toward your closest savings goal.`,
      estimatedImpact: goalBoost,
      goalId: topGoal.id,
      amount: goalBoost,
      priority: 'high',
    });
  }

  if (sweepable >= 25) {
    actions.push({
      id: 'sweep-daily',
      kind: 'sweep_allowance',
      title: `Sweep ${money(sweepable)} unused daily allowance`,
      description: `Move today's unspent personal spending allowance directly into your Savings balance.`,
      estimatedImpact: sweepable,
      amount: sweepable,
      priority: rarelyUsed.length > 0 ? 'medium' : 'high',
    });
  }

  if (actions.length === 0) {
    actions.push({
      id: 'review-subs',
      kind: 'review_subscription',
      title: 'Keep your 24-hour cooler habit active',
      description: `Everything looks lean (${input.streakDays}-day streak, ${money(activeSubsTotal)}/mo subscriptions). Pause any impulse purchase for 24 hours before buying.`,
      estimatedImpact: 0,
      priority: 'low',
    });
  }

  const steps = [
    {
      label: 'Subscriptions Audit',
      status: 'done' as const,
      detail: `${input.subscriptions.filter((s) => s.active).length} active (${money(activeSubsTotal)}/mo) · ${rarelyUsed.length} rarely used (${money(rarelyMonthly)}/mo recoverable).`,
    },
    {
      label: 'Streaks & 24h Cooler Saves',
      status: 'done' as const,
      detail: `${input.streakDays}-day pause streak · ${money(input.skippedSavingsTotal)} skipped across ${input.skippedCount} item(s) · ${input.waitingCount} cooling off now.`,
    },
    {
      label: 'Action Checklist',
      status: 'done' as const,
      detail: `Prepared ${actions.length} concrete one-click recommendation(s) ranked by monthly savings impact.`,
    },
  ];

  const potentialMonthlySavings = Math.round(rarelyMonthly + (sweepable >= 25 ? sweepable : 0));
  const priorityLabel: 'High savings opportunity' | 'Steady progress' | 'Keep momentum' =
    rarelyMonthly > 0 || potentialMonthlySavings >= 1000
      ? 'High savings opportunity'
      : input.skippedSavingsTotal > 0 || input.streakDays > 0
        ? 'Steady progress'
        : 'Keep momentum';

  return {
    steps,
    actions,
    potentialMonthlySavings,
    priorityLabel,
    summary:
      rarelyUsed.length > 0
        ? `Found ${rarelyUsed.length} rarely used subscription(s) totaling ${money(rarelyMonthly)}/mo plus ${money(sweepable)} you can sweep into Savings today.`
        : `You have a ${input.streakDays}-day pause streak and ${money(input.skippedSavingsTotal)} saved from skipped buys${sweepable >= 25 ? `, with ${money(sweepable)} ready to sweep today.` : '.'}`,
  };
}

/** Strips markdown formatting and decorative symbols so Bulbul reads cleanly and naturally. */
export function cleanTextForSpeech(raw: string, maxChars = 2400): string {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\r?\n+/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\.\s*\./g, '.')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  const slice = cleaned.slice(0, maxChars);
  const lastStop = Math.max(slice.lastIndexOf('.'), slice.lastIndexOf('!'), slice.lastIndexOf('?'));
  return (lastStop > maxChars * 0.5 ? slice.slice(0, lastStop + 1) : slice).trim();
}

export const RECEIPT_DOCAI_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    merchant: {
      type: 'string',
      description: 'Store, restaurant, vendor, or merchant name at the top of the receipt.',
    },
    description: {
      type: 'string',
      description: 'Concise 2-6 word expense title for a personal ledger (e.g. "Winners Supermarket groceries").',
    },
    totalAmount: {
      type: 'number',
      description: 'Final grand total amount paid on the receipt (numeric, positive).',
    },
    date: {
      type: 'string',
      description: 'Receipt date formatted strictly as YYYY-MM-DD, or null if not visible.',
    },
    category: {
      type: 'string',
      enum: EXPENSE_CATEGORIES,
      description: 'Best matching expense category from the allowed list.',
    },
    paymentMethod: {
      type: 'string',
      enum: PAYMENT_METHODS,
      description: 'Card, Cash, or Bank transfer depending on payment details on receipt.',
    },
    itemsSummary: {
      type: 'string',
      description: 'Brief comma-separated summary of main items purchased (max 120 characters).',
    },
  },
  required: ['merchant', 'totalAmount', 'category'],
});

const CATEGORY_HINTS: { pattern: RegExp; category: TransactionCategory }[] = [
  { pattern: /\b(uber|bolt|taxi|bus|metro|train|flight|airline|parking|toll|ride)\b/i, category: 'Transport' },
  { pattern: /\b(petrol|diesel|fuel|gas\s*station|shell|totalenergies|engen|indian\s*oil|hpcl|bpcl)\b/i, category: 'Fuel' },
  { pattern: /\b(pharmacy|clinic|hospital|doctor|medical|meds|medicine|dental|apollo|health)\b/i, category: 'Health' },
  { pattern: /\b(electricity|water|internet|broadband|wifi|mobile|telecom|ceb|cwa|emtel|myt|bill|utility)\b/i, category: 'Bills' },
  { pattern: /\b(cinema|movie|netflix|spotify|concert|bowling|ticket|game|bar|pub)\b/i, category: 'Entertainment' },
  { pattern: /\b(book|tuition|course|school|university|college|stationery|exam)\b/i, category: 'Education' },
  { pattern: /\b(subscription|membership|saas|monthly\s*plan)\b/i, category: 'Subscriptions' },
  { pattern: /\b(supermarket|grocer|mart|restaurant|cafe|coffee|bakery|pizza|burger|lunch|dinner|food|kfc|mcdonald|winners|intermart|super\s*u|jumbo)\b/i, category: 'Food' },
  { pattern: /\b(store|shop|mall|clothing|apparel|shoe|electronics|amazon|flipkart|decathlon)\b/i, category: 'Shopping' },
];

export function inferExpenseCategory(text: string): TransactionCategory {
  for (const hint of CATEGORY_HINTS) {
    if (hint.pattern.test(text)) return hint.category;
  }
  return 'Other';
}

export function normalizeReceiptDate(raw: unknown, fallbackISO: string): string {
  if (typeof raw !== 'string') return fallbackISO;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  // Handle DD/MM/YYYY or DD-MM-YYYY common in Mauritius/India receipts
  const dmy = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const yearRaw = Number(dmy[3]);
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2100) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return fallbackISO;
}

export function parseNumericAmount(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw * 100) / 100;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^0-9.,]/g, '').replace(/,/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed * 100) / 100;
    }
  }
  return null;
}

export function normalizeScannedReceipt(
  rawObj: unknown,
  source: 'sarvam' | 'gemini',
  fallbackDateISO: string,
  _currency: CurrencyCode = 'MUR'
): ScannedReceipt | null {
  if (!rawObj || typeof rawObj !== 'object') return null;
  const rec = rawObj as Record<string, unknown>;

  const merchantRaw = typeof rec.merchant === 'string' ? rec.merchant.trim() : '';
  const descRaw = typeof rec.description === 'string' ? rec.description.trim() : '';
  const itemsRaw = typeof rec.itemsSummary === 'string' ? rec.itemsSummary.trim().slice(0, 140) : '';
  const amount = parseNumericAmount(rec.totalAmount ?? rec.total ?? rec.amount);

  if (!merchantRaw && !descRaw && amount === null) {
    return null;
  }

  const merchant = (merchantRaw || descRaw || 'Receipt expense').slice(0, 80);
  const description = (descRaw || merchant).slice(0, 120);
  const category = EXPENSE_CATEGORIES.includes(rec.category as TransactionCategory)
    ? (rec.category as TransactionCategory)
    : inferExpenseCategory(`${merchant} ${description} ${itemsRaw}`);

  const rawPm = typeof rec.paymentMethod === 'string' ? rec.paymentMethod.trim().toLowerCase() : '';
  let paymentMethod: PaymentMethod = 'Card';
  if (PAYMENT_METHODS.includes(rec.paymentMethod as PaymentMethod)) {
    paymentMethod = rec.paymentMethod as PaymentMethod;
  } else if (/cash/.test(rawPm)) {
    paymentMethod = 'Cash';
  } else if (/bank|transfer|upi|neft|imps|juice/.test(rawPm)) {
    paymentMethod = 'Bank transfer';
  }

  return {
    merchant,
    description,
    amount: amount ?? 0,
    date: normalizeReceiptDate(rec.date, fallbackDateISO),
    category,
    paymentMethod,
    ...(itemsRaw ? { itemsSummary: itemsRaw } : {}),
    source,
  };
}
