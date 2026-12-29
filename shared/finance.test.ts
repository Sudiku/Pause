import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import { toCoachHistory } from './coach.ts';
import { createEmptyState } from './emptyState.ts';
import { computeFinances, computeGoalSchedule, formatMoney, type ComputedFinances } from './finance.ts';
import type { BudgetPlan, SavingsGoal, Transaction } from './types.ts';

function tx(date: string, amount: number, extra: Partial<Transaction> = {}): Transaction {
  return {
    id: `${date}-${amount}-${extra.category ?? 'Food'}`,
    type: 'expense',
    category: 'Food',
    amount,
    description: 'test',
    date,
    paymentMethod: 'Card',
    createdAt: 0,
    ...extra,
  };
}

const salary = (date: string, amount: number): Transaction =>
  tx(date, amount, { type: 'income', category: 'Salary' });

const SPLIT = { savingsPct: 30, personalPct: 50, emergencyPct: 20 };

function finances(transactions: Transaction[], budget: Partial<BudgetPlan> = {}): ComputedFinances {
  const empty = createEmptyState();
  return computeFinances({
    ...empty,
    budget: {
      ...empty.budget,
      ...SPLIT,
      startingBalance: 1000,
      monthlyIncome: 10_000,
      splitMonthlyIncome: false,
      ...budget,
    },
    transactions,
  });
}

beforeEach(() => mock.timers.enable({ apis: ['Date'], now: new Date(2026, 2, 15) }));
afterEach(() => mock.timers.reset());

describe('balances and split allocation', () => {
  test('splits logged salary across accounts and respects starting balance', () => {
    const f = finances(
      ['2026-01', '2026-02', '2026-03'].flatMap((m) => [salary(`${m}-01`, 10_000), tx(`${m}-10`, 4000)])
    );
    assert.equal(f.personalBalance, 1000 + 3 * (5000 - 4000));
    assert.equal(f.savingsBalance, 9000);
    assert.equal(f.emergencyBalance, 6000);
  });

  test('splits planned monthly income only when splitMonthlyIncome is enabled', () => {
    const noSplit = finances([]);
    assert.deepEqual([noSplit.personalBalance, noSplit.savingsBalance, noSplit.emergencyBalance], [1000, 0, 0]);

    const withSplit = finances([], { splitMonthlyIncome: true });
    assert.deepEqual([withSplit.personalBalance, withSplit.savingsBalance, withSplit.emergencyBalance], [6000, 3000, 2000]);
  });

  test('debits expenses from their selected account', () => {
    const f = finances([
      salary('2026-03-01', 10_000),
      tx('2026-03-02', 100),
      tx('2026-03-02', 200, { debitAccount: 'savings' }),
      tx('2026-03-02', 300, { debitAccount: 'emergency' }),
    ]);
    assert.deepEqual([f.personalBalance, f.savingsBalance, f.emergencyBalance], [5900, 2800, 1700]);
  });

  test('includes startingEmergency in emergencyBalance independently of personal and savings', () => {
    const f = finances(
      [tx('2026-03-02', 500, { debitAccount: 'emergency' })],
      { startingEmergency: 5000, startingSavings: 3000, monthlyIncome: 0 }
    );
    assert.deepEqual([f.personalBalance, f.savingsBalance, f.emergencyBalance], [1000, 3000, 4500]);
  });

  test('computes auto daily allowance as personal / 4 / 7 and supports custom limits', () => {
    const f = finances([], { startingBalance: 4000, monthlyIncome: 0 });
    assert.equal(f.autoWeeklyAllowance, 1000);
    assert.equal(f.autoDailyAllowance, 143);

    const customDaily = finances([], {
      startingBalance: 4000,
      monthlyIncome: 0,
      allowanceMode: 'daily',
      customAllowanceAmount: 250,
    });
    assert.equal(customDaily.dailyAllowance, 250);
    assert.equal(customDaily.weeklyAllowance, 1750);
  });

  test('one-time income updates account balances without changing fixed monthlyIncome', () => {
    const f = finances(
      [
        tx('2026-03-05', 5000, {
          type: 'income',
          category: 'Freelance Income',
          incomeFrequency: 'one_time',
          skipAllocation: true,
          targetAccount: 'savings',
        }),
        tx('2026-03-10', 2000, {
          type: 'income',
          category: 'Salary',
          incomeFrequency: 'monthly',
        }),
      ],
      { monthlyIncome: 10_000, splitMonthlyIncome: false }
    );
    // Dashboard monthlyIncome = fixed 10,000 + monthly-frequency 2,000 (ignores 5,000 one-time)
    assert.equal(f.monthlyIncome, 12_000);
    assert.equal(f.txOneTimeIncome, 5000);
    assert.equal(f.txRecurringMonthlyIncome, 2000);
    // One-time 5,000 still credited to Total savings account + 30% of 2,000 = 5,600
    assert.equal(f.savingsBalance, 5600);
    // Personal = starting 1,000 + 50% of 2,000 = 2,000
    assert.equal(f.personalBalance, 2000);
  });
});

test('computeGoalSchedule works out weekly savings independently of savings balance', () => {
  const goal: SavingsGoal = {
    id: 'g',
    name: 'x',
    targetAmount: 1000,
    currentAmount: 500,
    targetDate: '2026-04-12',
    category: 'Tech',
    createdAt: 0,
  };
  const s = computeGoalSchedule(goal);
  assert.deepEqual([s.pct, s.daysLeft, s.requiredWeekly], [50, 28, 125]);
});

test('formatMoney uses Indian digit grouping for rupees', () => {
  assert.match(formatMoney(150000, 'INR'), /1,50,000/);
});

test('toCoachHistory leaves out the welcome message and old chats', () => {
  const now = Date.UTC(2027, 0, 1);
  const history = toCoachHistory([
    { id: 'old', role: 'user', text: 'names', timestamp: Date.UTC(2026, 11, 25) },
    { id: 'welcome', role: 'assistant', text: 'hi', timestamp: now },
    { id: 'new', role: 'user', text: 'question', timestamp: now },
  ]);
  assert.deepEqual(history, [{ role: 'user', text: 'question' }]);
});
