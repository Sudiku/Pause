import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanTextForSpeech,
  normalizeDictateLanguage,
  normalizeReceiptDate,
  normalizeScannedReceipt,
  normalizeTtsLanguage,
  normalizeTtsSpeaker,
} from './sarvam.ts';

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

test('Sarvam Bulbul language and speaker normalization validate allowlists', () => {
  assert.equal(normalizeTtsLanguage('hi-IN'), 'hi-IN');
  assert.equal(normalizeTtsLanguage('od-IN'), 'od-IN');
  assert.equal(normalizeTtsLanguage('invalid-xx'), 'en-IN');

  assert.equal(normalizeTtsSpeaker('SIMRAN'), 'simran');
  assert.equal(normalizeTtsSpeaker('unknown-voice'), 'shubh');

  // Dictate uses or-IN for Odia when TTS uses od-IN
  assert.equal(normalizeDictateLanguage('od-IN'), 'or-IN');
  assert.equal(normalizeDictateLanguage('ta-IN'), 'ta-IN');
  assert.equal(normalizeDictateLanguage('bogus'), 'auto');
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
