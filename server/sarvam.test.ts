import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCoworkCheckupBaseline,
  buildDemoCoachReply,
  buildDemoCoolerScript,
  buildDemoInsights,
  buildLanguageSystemInstruction,
  cleanTextForSpeech,
  extractDecisionProbabilities,
  normalizeDictateLanguage,
  normalizeReceiptDate,
  normalizeSaarasLanguage,
  normalizeScannedReceipt,
  normalizeTokenFactoryModel,
  normalizeTtsLanguage,
  normalizeTtsSpeaker,
  normalizeVoiceCloningLanguage,
  resolveSafeModelId,
} from './sarvam.ts';
import { APP_LANGUAGES, normalizeAppLanguage } from '../shared/languages.ts';
import { getUiCopy, UI_COPY } from '../shared/i18n.ts';
import { computePauseDecisionBaseline, normalizeProbabilities } from '../shared/purchase.ts';
import type { FinancialSnapshotPayload } from '../shared/types.ts';

const SAMPLE_SNAPSHOT: FinancialSnapshotPayload = {
  currency: 'MUR',
  totalBalance: 37000,
  personalBalance: 10000,
  savingsBalance: 15000,
  emergencyBalance: 12000,
  splitMonthlyIncome: true,
  budgetSplitPcts: { savingsPct: 50, personalPct: 35, emergencyPct: 15 },
  monthlyIncome: 30000,
  monthlyExpenses: 12000,
  monthlySavings: 18000,
  monthlySavingsRate: 60,
  plannedIncome: 30000,
  budget: { savings: 15000, essentials: 0, personal: 10500, emergency: 4500 },
  actualByBucket: { essentials: 0, personal: 4500 },
  dailyAllowance: 500,
  spentToday: 150,
  remainingDailyAllowance: 350,
  daysRemaining: 15,
  topCategories: [{ category: 'Food', amount: 4500 }],
  monthlyHistory: [{ label: '2026-12', income: 30000, expenses: 12000 }],
  recentTransactions: [],
  goals: [{ name: 'Headphones', targetAmount: 20000, currentAmount: 12000, targetDate: '2027-06-01' }],
  subscriptions: [],
  upcomingSubscriptionsTotal: 900,
  monthlySubscriptionsTotal: 900,
  skippedSavingsTotal: 2500,
};

test('cleanTextForSpeech strips markdown formatting and keeps readable prose', () => {
  const raw = '### Spending summary\n- **Food:** `Rs 250` spent today!\nCheck [your ledger](https://example.com).';
  const cleaned = cleanTextForSpeech(raw);
  assert.equal(cleaned.includes('**'), false);
  assert.equal(cleaned.includes('###'), false);
  assert.equal(cleaned.includes('`'), false);
  assert.match(cleaned, /Spending summary/);
  assert.match(cleaned, /Rs 250 spent today!/);
  assert.match(cleaned, /your ledger/);
});

test('Sarvam Bulbul, Saaras, and Dictate language normalization support all 11 languages', () => {
  assert.equal(APP_LANGUAGES.length, 11);
  assert.equal(normalizeAppLanguage('or-IN'), 'od-IN');
  assert.equal(normalizeAppLanguage('ta-IN'), 'ta-IN');
  assert.equal(normalizeAppLanguage('unknown'), 'en-IN');

  assert.equal(normalizeTtsLanguage('hi-IN'), 'hi-IN');
  assert.equal(normalizeTtsLanguage('od-IN'), 'od-IN');
  assert.equal(normalizeTtsLanguage('invalid-xx'), 'en-IN');

  assert.equal(normalizeSaarasLanguage('or-IN'), 'od-IN');
  assert.equal(normalizeSaarasLanguage('ml-IN'), 'ml-IN');
  assert.equal(normalizeSaarasLanguage('invalid-xx'), 'unknown');

  assert.equal(normalizeTtsSpeaker('SIMRAN'), 'simran');
  assert.equal(normalizeTtsSpeaker('unknown-voice'), 'shubh');

  // Dictate uses or-IN for Odia when TTS uses od-IN
  assert.equal(normalizeDictateLanguage('od-IN'), 'or-IN');
  assert.equal(normalizeDictateLanguage('ta-IN'), 'ta-IN');
  assert.equal(normalizeDictateLanguage('bogus'), 'auto');
});

test('buildLanguageSystemInstruction handles English and Indian languages cleanly', () => {
  const enInst = buildLanguageSystemInstruction('en-IN');
  assert.match(enInst, /English/i);

  const hiInst = buildLanguageSystemInstruction('hi-IN');
  assert.match(hiInst, /Hindi/);
  assert.match(hiInst, /JSON keys/);
});

test('normalizeProbabilities & extractDecisionProbabilities always sum cleanly to 100', () => {
  const normalized = normalizeProbabilities(2, 3, 5);
  assert.equal(normalized.buy + normalized.pause + normalized.cooler24h, 100);
  assert.equal(normalized.buy, 20);
  assert.equal(normalized.pause, 30);
  assert.equal(normalized.cooler24h, 50);

  const extracted = extractDecisionProbabilities(
    { buy: 0.15, pause: 0.55, cooler24h: 0.3 },
    { buy: 25, pause: 50, cooler24h: 25 }
  );
  assert.equal(extracted.buy + extracted.pause + extracted.cooler24h, 100);
  assert.equal(extracted.pause, 55);

  const fallback = { buy: 20, pause: 40, cooler24h: 40 };
  assert.deepEqual(extractDecisionProbabilities(null, fallback), fallback);
});

test('computePauseDecisionBaseline yields goal delay impact & probabilities summing to 100', () => {
  const baseline = computePauseDecisionBaseline(SAMPLE_SNAPSHOT, 6000, false);
  assert.equal(
    baseline.probabilities.buy + baseline.probabilities.pause + baseline.probabilities.cooler24h,
    100
  );
  assert.ok((baseline.goalImpact.delayDaysEstimate ?? 0) > 0);
  assert.ok(baseline.nudge.length > 10);
});

test('buildDemoInsights and buildDemoCoachReply produce grounded sample preview outputs', () => {
  const insights = buildDemoInsights(SAMPLE_SNAPSHOT, 'hi-IN');
  assert.equal(insights.length, 3);
  assert.match(insights[0].body, /Rs 10,000/);

  const reply = buildDemoCoachReply('How much can I spend today?', SAMPLE_SNAPSHOT, 'bn-IN');
  assert.match(reply, /Account Snapshot/);
  assert.match(reply, /Sample preview note/);
});

test('normalizeReceiptDate handles DD/MM/YYYY and YYYY-MM-DD', () => {
  assert.equal(normalizeReceiptDate('2026-11-15', '2026-12-01'), '2026-11-15');
  assert.equal(normalizeReceiptDate('05/03/2026', '2026-12-01'), '2026-03-05');
  assert.equal(normalizeReceiptDate('not-a-date', '2026-12-01'), '2026-12-01');
});

test('normalizeScannedReceipt normalizes merchant, amount, category, and payment method', () => {
  const out = normalizeScannedReceipt(
    {
      merchant: 'Winners Supermarket',
      totalAmount: 'Rs 1,245.50',
      date: '18/12/2026',
      category: 'InvalidCat',
      paymentMethod: 'MCB Juice Bank Transfer',
      itemsSummary: 'Rice, milk, vegetables',
    },
    'sarvam',
    '2026-12-27',
    'MUR'
  );
  assert.ok(out);
  assert.equal(out.merchant, 'Winners Supermarket');
  assert.equal(out.amount, 1245.5);
  assert.equal(out.date, '2026-12-18');
  assert.equal(out.category, 'Food');
  assert.equal(out.paymentMethod, 'Bank transfer');
  assert.equal(out.source, 'sarvam');
});

test('UI_COPY provides complete translations for all 11 languages', () => {
  for (const lang of APP_LANGUAGES) {
    const copy = UI_COPY[lang.code];
    assert.ok(copy, `missing UI_COPY for ${lang.code}`);
    assert.ok(copy.nav.dashboard.label.length > 0);
    assert.ok(copy.settings.title.length > 0);
    assert.ok(copy.buy.title.length > 0);
    if (lang.code !== 'en-IN') {
      assert.notEqual(copy.settings.title, UI_COPY['en-IN'].settings.title);
    }
  }
  assert.equal(getUiCopy('or-IN').settings.title, UI_COPY['od-IN'].settings.title);
});

test('resolveSafeModelId rejects API keys and falls back to real model IDs', () => {
  assert.equal(resolveSafeModelId('sk_example_secret_123456', 'sarvam-105b'), 'sarvam-105b');
  assert.equal(resolveSafeModelId('AIzaFakeGoogleKeyValue12345', 'gemini-2.5-flash'), 'gemini-2.5-flash');
  assert.equal(resolveSafeModelId('custom-token-value', 'sarvam-105b', ['custom-token-value']), 'sarvam-105b');
  assert.equal(resolveSafeModelId('sarvam-105b', 'sarvam-105b'), 'sarvam-105b');
  assert.equal(resolveSafeModelId('bulbul:v3', 'bulbul:v3'), 'bulbul:v3');
});

test('buildDemoCoolerScript generates localized scripts for all 11 languages', () => {
  for (const lang of APP_LANGUAGES) {
    const script = buildDemoCoolerScript('Wireless Earbuds', 2500, 'INR', lang.code);
    assert.ok(script.length > 20, `missing cooler script for ${lang.code}`);
    assert.ok(script.includes('Wireless Earbuds'));
  }
});

test('buildCoworkCheckupBaseline audits subscriptions, streaks, and cooler wins into actions', () => {
  const result = buildCoworkCheckupBaseline({
    currency: 'MUR',
    streakDays: 6,
    skippedSavingsTotal: 1500,
    skippedCount: 3,
    remainingDailyAllowance: 400,
    personalBalance: 3000,
    waitingCount: 2,
    subscriptions: [
      { id: 'sub-1', name: 'Unused Streaming', monthlyCost: 450, active: true, usageRating: 'rarely' },
      { id: 'sub-2', name: 'Music', monthlyCost: 200, active: true, usageRating: 'frequent' },
    ],
    goals: [
      { id: 'goal-1', name: 'Laptop', currentAmount: 5000, targetAmount: 25000 },
    ],
  });
  assert.equal(result.steps.length, 3);
  assert.ok(result.potentialMonthlySavings >= 450);
  assert.ok(result.actions.some((a) => a.subscriptionId === 'sub-1'));
  assert.ok(result.actions.some((a) => a.kind === 'move_to_goal' && a.goalId === 'goal-1'));
  assert.ok(result.actions.some((a) => a.kind === 'sweep_allowance'));
});

test('normalizeTokenFactoryModel and normalizeVoiceCloningLanguage enforce valid IDs', () => {
  assert.equal(normalizeTokenFactoryModel('glm5.3-flash'), 'glm5.3-flash');
  assert.equal(normalizeTokenFactoryModel('deepseekv4.1-flash-1017-interactive'), 'deepseekv4.1-flash-1017-interactive');
  assert.equal(normalizeTokenFactoryModel('sk_secret_key'), 'gemma4');
  assert.equal(normalizeVoiceCloningLanguage('hi-IN'), 'hi-IN');
  assert.equal(normalizeVoiceCloningLanguage('or-IN'), 'od-IN');
  assert.equal(normalizeVoiceCloningLanguage('invalid'), 'en-IN');
});
