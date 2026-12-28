import { GoogleGenAI } from '@google/genai';
import type { CurrencyCode, DebitAccount, FinancialSnapshotPayload } from '../shared/types.ts';

export interface GeminiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type AiMessage = GeminiMessage;

export interface AiProvider {
  name: 'sarvam' | 'gemini';
  generate: (messages: AiMessage[]) => Promise<string>;
}

export class AiUnavailableError extends Error {
  status: number;

  constructor(status = 503, message = 'AI is not configured or unavailable.') {
    super(message);
    this.name = 'AiUnavailableError';
    this.status = status;
  }
}

const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const PROVIDER_TIMEOUT_MS = 28_000;
const SECRET_LIKE_MODEL_RE = /^(sk[-_]|pk[-_]|aiza|xox[baprs]-|gh[pousr]_|bearer\s)/i;
const VALID_MODEL_ID_RE = /^[a-z0-9][a-z0-9._:-]{1,47}$/i;

export function getGeminiModel(env: NodeJS.ProcessEnv = process.env): string {
  const candidate = env.GEMINI_MODEL?.trim();
  if (!candidate || SECRET_LIKE_MODEL_RE.test(candidate) || !VALID_MODEL_ID_RE.test(candidate)) {
    return DEFAULT_GEMINI_MODEL;
  }
  const key = env.GEMINI_API_KEY?.trim();
  if (key && (candidate === key || candidate.includes(key))) {
    return DEFAULT_GEMINI_MODEL;
  }
  return candidate;
}

export function isGeminiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim());
}

export function cleanReply(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?\s*([\s\S]*?)\s*```/gi, '$1')
    .trim();
}

export function parseJsonReply(raw: string, expectedStart: '[' | '{'): unknown {
  const cleaned = cleanReply(raw);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf(expectedStart);
    const end = cleaned.lastIndexOf(expectedStart === '[' ? ']' : '}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function generateWithFallback<T>(
  providers: AiProvider[],
  messages: AiMessage[],
  parser: (raw: string) => T | null
): Promise<{ value: T; source: AiProvider['name'] }> {
  if (providers.length === 0) {
    throw new AiUnavailableError(503, 'AI is not configured on the server yet.');
  }

  let sawFailure = false;
  for (const provider of providers) {
    try {
      const raw = await provider.generate(messages);
      const parsed = parser(raw);
      if (parsed !== null && parsed !== undefined) {
        return { value: parsed, source: provider.name };
      }
      sawFailure = true;
    } catch {
      sawFailure = true;
    }
  }

  throw new AiUnavailableError(
    sawFailure ? 502 : 503,
    'Unable to reach AI right now. Please try again.'
  );
}

/**
 * Privacy-preserving snapshot sanitizer that strips merchant descriptions, goal names,
 * subscription names, and account numbers before sending financial context to AI.
 */
export function sanitizeSnapshot(raw: unknown): FinancialSnapshotPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, fallback = 0) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const validCur: CurrencyCode[] = ['MUR', 'USD', 'EUR', 'GBP', 'INR', 'ZAR'];
  const currency =
    typeof r.currency === 'string' && validCur.includes(r.currency as CurrencyCode)
      ? (r.currency as CurrencyCode)
      : 'MUR';

  const budgetObj = (r.budget as Record<string, unknown>) ?? {};
  const actualObj = (r.actualByBucket as Record<string, unknown>) ?? {};
  const pctsObj = (r.budgetSplitPcts as Record<string, unknown>) ?? {};
  const parseAccount = (v: unknown): DebitAccount | undefined =>
    v === 'personal' || v === 'savings' || v === 'emergency' ? v : undefined;

  const totalBalance = num(r.totalBalance);

  return {
    currency,
    totalBalance,
    personalBalance: r.personalBalance !== undefined ? num(r.personalBalance) : totalBalance,
    savingsBalance: num(r.savingsBalance),
    emergencyBalance: num(r.emergencyBalance),
    splitMonthlyIncome: Boolean(r.splitMonthlyIncome),
    budgetSplitPcts: {
      savingsPct: Math.min(100, Math.max(0, num(pctsObj.savingsPct, 30))),
      personalPct: Math.min(100, Math.max(0, num(pctsObj.personalPct, 50))),
      emergencyPct: Math.min(100, Math.max(0, num(pctsObj.emergencyPct, 20))),
    },
    monthlyIncome: num(r.monthlyIncome),
    monthlyExpenses: num(r.monthlyExpenses),
    monthlySavings: num(r.monthlySavings),
    monthlySavingsRate: num(r.monthlySavingsRate),
    plannedIncome: num(r.plannedIncome),
    budget: {
      savings: num(budgetObj.savings),
      essentials: num(budgetObj.essentials),
      personal: num(budgetObj.personal),
      emergency: num(budgetObj.emergency),
    },
    actualByBucket: {
      essentials: num(actualObj.essentials),
      personal: num(actualObj.personal),
    },
    dailyAllowance: num(r.dailyAllowance),
    spentToday: num(r.spentToday),
    remainingDailyAllowance: num(r.remainingDailyAllowance),
    daysRemaining: Math.max(1, num(r.daysRemaining, 1)),
    topCategories: Array.isArray(r.topCategories)
      ? r.topCategories.slice(0, 8).map((c) => ({
          category: String((c as { category?: unknown }).category ?? 'Other').slice(0, 40),
          amount: num((c as { amount?: unknown }).amount),
        }))
      : [],
    monthlyHistory: Array.isArray(r.monthlyHistory)
      ? r.monthlyHistory.slice(0, 6).map((m) => {
          const item = m as Record<string, unknown>;
          return {
            label: String(item.label ?? '').slice(0, 20),
            income: num(item.income),
            expenses: num(item.expenses),
          };
        })
      : [],
    recentTransactions: Array.isArray(r.recentTransactions)
      ? r.recentTransactions.slice(0, 25).map((t) => {
          const item = t as Record<string, unknown>;
          const debitAccount = parseAccount(item.debitAccount);
          const targetAccount = parseAccount(item.targetAccount);
          return {
            date: String(item.date ?? '').slice(0, 10),
            type: item.type === 'income' ? 'income' : 'expense',
            category: String(item.category ?? 'Other').slice(0, 40),
            description: '',
            amount: num(item.amount),
            ...(debitAccount ? { debitAccount } : {}),
            ...(item.skipAllocation === true ? { skipAllocation: true } : {}),
            ...(targetAccount ? { targetAccount } : {}),
          };
        })
      : [],
    goals: Array.isArray(r.goals)
      ? r.goals.slice(0, 10).map((g, idx) => {
          const item = g as Record<string, unknown>;
          return {
            name: `Goal ${idx + 1}`,
            currentAmount: num(item.currentAmount),
            targetAmount: num(item.targetAmount),
            targetDate: String(item.targetDate ?? '').slice(0, 10),
          };
        })
      : [],
    subscriptions: Array.isArray(r.subscriptions)
      ? r.subscriptions.slice(0, 15).map((s, idx) => {
          const item = s as Record<string, unknown>;
          return {
            name: `Plan ${idx + 1}`,
            monthlyCost: num(item.monthlyCost),
            active: Boolean(item.active),
            usageRating: String(item.usageRating ?? 'occasional').slice(0, 20),
          };
        })
      : [],
    upcomingSubscriptionsTotal: num(r.upcomingSubscriptionsTotal),
    monthlySubscriptionsTotal: num(r.monthlySubscriptionsTotal),
    skippedSavingsTotal: num(r.skippedSavingsTotal),
  };
}

export function summarizeSnapshot(s: FinancialSnapshotPayload): string {
  const topCats = s.topCategories.length
    ? s.topCategories.map((c) => `${c.category}: ${c.amount}`).join(', ')
    : 'None';
  const goalsLine = s.goals.length
    ? s.goals.map((g) => `${g.currentAmount}/${g.targetAmount} by ${g.targetDate}`).join('; ')
    : 'None';
  const activeSubs = s.subscriptions.filter((x) => x.active).length;

  return [
    `Currency: ${s.currency}`,
    `Total balance: ${s.totalBalance}`,
    `Monthly income: ${s.monthlyIncome}, Monthly expenses: ${s.monthlyExpenses}, Net savings: ${s.monthlySavings} (${s.monthlySavingsRate}%)`,
    `Daily allowance: ${s.dailyAllowance}, Remaining today: ${s.remainingDailyAllowance}, Days remaining: ${s.daysRemaining}`,
    `Personal budget: ${s.budget.personal}, Personal spent: ${s.actualByBucket.personal}`,
    `Top categories: ${topCats}`,
    `Goals: ${goalsLine}`,
    `Active subscriptions: ${activeSubs} (${s.monthlySubscriptionsTotal}/mo, ${s.upcomingSubscriptionsTotal} due soon)`,
  ].join('\n');
}

/**
 * Generates a text or JSON response via Google Gemini as a resilient backup
 * whenever Sarvam AI is unconfigured or unavailable.
 */
export async function generateWithGemini(
  messages: GeminiMessage[],
  options?: { maxOutputTokens?: number; jsonMode?: boolean }
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const systemInstruction = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const response = await ai.models.generateContent({
    model: getGeminiModel(),
    contents,
    config: {
      ...(systemInstruction ? { systemInstruction } : {}),
      ...(options?.jsonMode ? { responseMimeType: 'application/json' } : {}),
      maxOutputTokens: options?.maxOutputTokens ?? 2048,
      abortSignal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    },
  });

  return (response.text ?? '').trim();
}

/**
 * Multimodal Gemini Interactions API fallback for receipt scanning if Sarvam DocAI is unavailable.
 */
export async function extractReceiptWithGemini(
  imageBase64: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf',
  expenseCategories: readonly string[],
  paymentMethods: readonly string[]
): Promise<Record<string, unknown>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const mediaPart =
    mimeType === 'application/pdf'
      ? {
          type: 'document' as const,
          mime_type: mimeType,
          data: imageBase64,
        }
      : {
          type: 'image' as const,
          mime_type: mimeType,
          data: imageBase64,
        };

  const interaction = await ai.interactions.create(
    {
      model: getGeminiModel(),
      input: [
        mediaPart,
        {
          type: 'text',
          text: [
            'Extract receipt or statement payment details from this file as JSON.',
            `Allowed categories: ${expenseCategories.join(', ')}.`,
            `Allowed paymentMethod values: ${paymentMethods.join(', ')}.`,
            'Use YYYY-MM-DD for date when visible.',
          ].join(' '),
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            merchant: { type: 'string' },
            description: { type: 'string' },
            totalAmount: { type: 'number' },
            date: { type: 'string' },
            category: { type: 'string' },
            paymentMethod: { type: 'string' },
            itemsSummary: { type: 'string' },
          },
          required: ['merchant', 'totalAmount', 'category'],
        },
      },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    },
    { timeout: 35_000 }
  );

  const raw = (interaction.output_text ?? '{}').trim();
  return JSON.parse(raw) as Record<string, unknown>;
}
