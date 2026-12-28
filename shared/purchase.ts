import { evaluatePurchaseMath, formatMoney } from './finance.ts';
import type {
  BeforeYouBuyResult,
  FinancialSnapshotPayload,
  PauseDecisionGoalImpact,
  PauseDecisionProbabilities,
} from './types.ts';

/** A purchase check without the item name, which stays on the device. */
export type PurchaseReply = Omit<BeforeYouBuyResult, 'item'>;

/** Normalizes three non-negative numbers so buy + pause + cooler24h always equal 100. */
export function normalizeProbabilities(
  rawBuy: number,
  rawPause: number,
  rawCooler: number
): PauseDecisionProbabilities {
  const b = Math.max(0, Number.isFinite(rawBuy) ? rawBuy : 0);
  const p = Math.max(0, Number.isFinite(rawPause) ? rawPause : 0);
  const c = Math.max(0, Number.isFinite(rawCooler) ? rawCooler : 0);
  const total = b + p + c;
  if (total <= 0) {
    return { buy: 20, pause: 35, cooler24h: 45 };
  }
  const buy = Math.round((b / total) * 100);
  const pause = Math.round((p / total) * 100);
  const cooler24h = Math.max(0, 100 - buy - pause);
  const overflow = buy + pause + cooler24h - 100;
  return {
    buy: Math.max(0, buy - Math.max(0, overflow)),
    pause,
    cooler24h,
  };
}

/** Deterministic baseline probability breakdown + savings-goal impact for /api/pause-decision. */
export function computePauseDecisionBaseline(
  snapshot: FinancialSnapshotPayload,
  price: number,
  essential: boolean
): {
  probabilities: PauseDecisionProbabilities;
  goalImpact: PauseDecisionGoalImpact;
  nudge: string;
} {
  const math = evaluatePurchaseMath(snapshot, price, essential);
  const money = (n: number) => formatMoney(n, snapshot.currency);

  let rawBuy = 50;
  let rawPause = 25;
  let rawCooler = 25;

  if (math.verdict === 'affordable') {
    rawBuy = essential ? 78 : 62;
    rawPause = essential ? 12 : 18;
    rawCooler = essential ? 10 : 20;
  } else if (math.verdict === 'wait') {
    rawBuy = essential ? 38 : 18;
    rawPause = essential ? 28 : 34;
    rawCooler = essential ? 34 : 48;
  } else {
    rawBuy = essential ? 22 : 8;
    rawPause = essential ? 38 : 42;
    rawCooler = essential ? 40 : 50;
  }

  const probabilities = normalizeProbabilities(rawBuy, rawPause, rawCooler);

  // Pick nearest unfinished goal to compute concrete goal impact
  const activeGoal = snapshot.goals
    .map((g) => ({
      ...g,
      remaining: Math.max(0, g.targetAmount - g.currentAmount),
    }))
    .filter((g) => g.remaining > 0)
    .sort((a, b) => a.targetDate.localeCompare(b.targetDate))[0];

  const weeklySavingPace = Math.max(
    1,
    math.suggestedWeeklySave,
    snapshot.monthlySavings > 0 ? Math.round(snapshot.monthlySavings / 4) : 0
  );

  let goalImpact: PauseDecisionGoalImpact;
  if (activeGoal) {
    const delayDays = Math.max(1, Math.round((price / weeklySavingPace) * 7));
    const pctOfRemaining = Math.min(100, Math.round((price / activeGoal.remaining) * 100));
    goalImpact = {
      impactedGoal: activeGoal.name || 'Primary savings goal',
      delayDaysEstimate: delayDays,
      monthlySavingsPctOfGoal: pctOfRemaining,
      summary: `Equals ${pctOfRemaining}% of the remaining ${money(activeGoal.remaining)} needed for your goal (about ${delayDays} extra days of saving).`,
    };
  } else {
    const pctSavings =
      snapshot.budget.savings > 0
        ? Math.min(100, Math.round((price / snapshot.budget.savings) * 100))
        : 0;
    goalImpact = {
      monthlySavingsPctOfGoal: pctSavings,
      summary:
        snapshot.budget.savings > 0
          ? `Spending ${money(price)} uses the equivalent of ${pctSavings}% of your ${money(snapshot.budget.savings)} monthly savings target.`
          : `Skipping or pausing adds ${money(price)} directly toward your future savings balance.`,
    };
  }

  const nudge =
    math.verdict === 'affordable'
      ? `This fits your personal budget, leaving ${money(math.remainingPersonalAfter)}. Pause briefly and ask if you will still value it next month.`
      : math.verdict === 'wait'
        ? `This costs ${math.daysOfAllowance} days of your daily spending allowance. Try the 24-hour cooler before deciding.`
        : `This stretches past your personal spending room and leaves ${money(math.remainingBalanceAfter)}. Putting it in the 24-hour cooler protects your savings goals.`;

  return { probabilities, goalImpact, nudge };
}

/** Pause's own answer to a purchase check. The verdict and numbers never come from AI. */
export function buildPurchaseReply(
  snapshot: FinancialSnapshotPayload,
  price: number,
  essential: boolean
): PurchaseReply {
  const math = evaluatePurchaseMath(snapshot, price, essential);
  const money = (n: number) => formatMoney(n, snapshot.currency);
  const weeks = `${math.weeksToSave} week${math.weeksToSave === 1 ? '' : 's'}`;
  const verdictLabel = {
    affordable: 'Affordable right now',
    wait: 'Consider waiting',
    not_recommended: 'Not recommended right now',
  }[math.verdict];
  const decision = computePauseDecisionBaseline(snapshot, price, essential);

  return {
    price,
    essential,
    ...math,
    headline: verdictLabel,
    explanation: {
      not_recommended: `Spending ${money(price)} leaves ${money(math.remainingPersonalAfter)} in your personal budget and ${money(math.remainingBalanceAfter)} in available balance while ${money(snapshot.upcomingSubscriptionsTotal)} in subscriptions renew soon.`,
      wait: `This equals ${math.daysOfAllowance} days of your daily allowance (${money(snapshot.dailyAllowance)}/day). A 24-hour pause helps confirm it beats your existing goals.`,
      affordable: `This fits inside your remaining personal budget (${money(snapshot.budget.personal - snapshot.actualByBucket.personal)}) without disrupting your savings goals.`,
    }[math.verdict],
    savingsPlan: `Set aside ${money(math.suggestedWeeklySave)} per week to afford this in about ${weeks} without touching your emergency fund or monthly savings target.`,
    impactNote:
      math.remainingPersonalAfter < 0
        ? `Exceeds remaining personal budget by ${money(Math.abs(math.remainingPersonalAfter))}.`
        : `Leaves ${money(math.remainingPersonalAfter)} in personal budget this month.`,
    probabilities: decision.probabilities,
    goalImpact: decision.goalImpact,
    nudge: decision.nudge,
    source: 'local',
  };
}
