import type { SarvamAI } from 'sarvamai';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  type CurrencyCode,
  type PaymentMethod,
  type ScannedReceipt,
  type TransactionCategory,
} from '../shared/types.ts';

export const SARVAM_DICTATE_MODEL = 'dictate-v1';
export const SARVAM_TTS_MODEL = 'bulbul:v3' as const;

export const TTS_LANGUAGES: { code: SarvamAI.TextToSpeechLanguage; label: string }[] = [
  { code: 'en-IN', label: 'English (India)' },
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
];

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

export function normalizeTtsLanguage(raw?: unknown): SarvamAI.TextToSpeechLanguage {
  if (typeof raw === 'string' && TTS_LANGUAGE_CODES.has(raw.trim())) {
    return raw.trim() as SarvamAI.TextToSpeechLanguage;
  }
  return 'en-IN';
}

export function normalizeTtsSpeaker(raw?: unknown): SarvamAI.TextToSpeechSpeaker {
  if (typeof raw === 'string' && TTS_SPEAKER_IDS.has(raw.trim().toLowerCase())) {
    return raw.trim().toLowerCase() as SarvamAI.TextToSpeechSpeaker;
  }
  return 'shubh';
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
