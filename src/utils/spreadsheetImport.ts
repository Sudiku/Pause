import * as XLSX from 'xlsx';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_METHODS,
  type CurrencyCode,
  type DebitAccount,
  type PaymentMethod,
  type TransactionCategory,
  type TransactionType,
} from '../types.ts';
import { getTodayISO } from './finance.ts';
import { postApi } from './api.ts';

export const MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 60;
const MAX_COLUMNS = 12;
const MAX_CELL_LEN = 80;

export interface ParsedImportItem {
  date: string;
  type: TransactionType;
  category: TransactionCategory;
  amount: number;
  description: string;
  paymentMethod: PaymentMethod;
  debitAccount?: DebitAccount;
  skipAllocation?: boolean;
  targetAccount?: DebitAccount;
}

export interface SpreadsheetParseResult {
  fileName: string;
  items: ParsedImportItem[];
  source: 'sarvam' | 'local';
  truncated: boolean;
}

function normalizeCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).replace(/\s+/g, ' ').trim().slice(0, MAX_CELL_LEN);
}

function parseDateSafe(raw: string, fallback: string): string {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // Handle DD/MM/YYYY or DD-MM-YYYY (common in Mauritius/India/UK)
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    let y = Number(dmy[3]);
    if (y < 100) y += 2000;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1990 && y <= 2100) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Handle Excel serial date numbers
  if (/^\d{5}$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 80000) {
      const ms = Math.round((serial - 25569) * 86400 * 1000);
      const dt = new Date(ms);
      if (!Number.isNaN(dt.getTime())) {
        return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
          dt.getUTCDate()
        ).padStart(2, '0')}`;
      }
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 1990 && parsed.getFullYear() <= 2100) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(
      parsed.getDate()
    ).padStart(2, '0')}`;
  }
  return fallback;
}

function parseNumberSafe(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/(?:rs\.?|mur|usd|eur|gbp|inr|zar|₹|€|£|\$)/gi, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned) return null;
  const isParenNeg = /^\(.+\)$/.test(cleaned);
  const numStr = isParenNeg ? cleaned.slice(1, -1) : cleaned;
  const n = Number(numStr);
  if (!Number.isFinite(n)) return null;
  return isParenNeg ? -Math.abs(n) : n;
}

function inferCategory(desc: string, type: TransactionType): TransactionCategory {
  const lower = desc.toLowerCase();
  if (type === 'income') {
    if (/\b(salary|payroll|wage|stipend|paycheck)\b/.test(lower)) return 'Salary';
    if (/\b(freelance|client|invoice|gig|contract|consulting|tutor)\b/.test(lower)) {
      return 'Freelance Income';
    }
    return 'Other';
  }
  if (/\b(lunch|dinner|breakfast|food|cafe|coffee|pizza|burger|grocery|groceries|supermarket|winners|super\s?u|intermart|restaurant|snack|kfc|mcdonald)\b/.test(lower)) {
    return 'Food';
  }
  if (/\b(fuel|petrol|diesel|gas|shell|total|engen|indian oil)\b/.test(lower)) return 'Fuel';
  if (/\b(bus|metro|taxi|uber|yugo|transport|train|parking|toll|fare)\b/.test(lower)) return 'Transport';
  if (/\b(netflix|spotify|youtube|icloud|apple|prime|disney|subscription|gym|membership)\b/.test(lower)) {
    return 'Subscriptions';
  }
  if (/\b(electricity|ceb|water|cwa|internet|wifi|myt|emtel|bill|rent|utility|phone|mobile)\b/.test(lower)) {
    return 'Bills';
  }
  if (/\b(pharmacy|doctor|clinic|hospital|medicine|health|dentist|lab)\b/.test(lower)) return 'Health';
  if (/\b(school|uni|university|tuition|course|book|books|exam|education|class)\b/.test(lower)) {
    return 'Education';
  }
  if (/\b(movie|cinema|concert|game|party|entertainment|bar|club)\b/.test(lower)) return 'Entertainment';
  if (/\b(clothes|shoes|amazon|shop|store|mall|shirt|jeans|phone|laptop|shopping)\b/.test(lower)) {
    return 'Shopping';
  }
  return 'Other';
}

function inferPaymentMethod(raw: string): PaymentMethod {
  const lower = raw.toLowerCase();
  if (/\b(cash|coins|notes)\b/.test(lower)) return 'Cash';
  if (/\b(bank|transfer|juice|blink|myt money|neft|upi|wire|ib)\b/.test(lower)) return 'Bank transfer';
  return 'Card';
}

function parseLocally(headers: string[], rows: string[][]): ParsedImportItem[] {
  const today = getTodayISO();
  const h = headers.map((c) => c.toLowerCase());
  const findCol = (re: RegExp) => h.findIndex((col) => re.test(col));

  const dateIdx = findCol(/date|day|when|time/);
  const descIdx = findCol(/desc|narration|particular|merchant|item|note|title|detail|name/);
  const typeIdx = findCol(/type|kind|direction|dr\/cr/);
  const catIdx = findCol(/cat/);
  const methodIdx = findCol(/method|payment|mode|channel/);
  const debitIdx = findCol(/debit|withdrawal|expense|outflow|spent|paid/);
  const creditIdx = findCol(/credit|deposit|income|inflow|received|earned/);
  const amountIdx = findCol(/amount|value|total|price|sum|rs|mur/);

  const items: ParsedImportItem[] = [];

  for (const row of rows) {
    if (items.length >= MAX_IMPORT_ROWS) break;
    if (!row.some((c) => c.trim().length > 0)) continue;

    let amount = 0;
    let type: TransactionType = 'expense';

    const debitVal = debitIdx >= 0 ? parseNumberSafe(row[debitIdx] ?? '') : null;
    const creditVal = creditIdx >= 0 ? parseNumberSafe(row[creditIdx] ?? '') : null;

    if (debitIdx >= 0 || creditIdx >= 0) {
      if (creditVal !== null && Math.abs(creditVal) > 0) {
        amount = Math.abs(creditVal);
        type = 'income';
      } else if (debitVal !== null && Math.abs(debitVal) > 0) {
        amount = Math.abs(debitVal);
        type = 'expense';
      }
    }

    if (amount <= 0) {
      const amtRaw = amountIdx >= 0 ? parseNumberSafe(row[amountIdx] ?? '') : null;
      if (amtRaw !== null && amtRaw !== 0) {
        amount = Math.abs(amtRaw);
        const typeStr = typeIdx >= 0 ? (row[typeIdx] ?? '').toLowerCase() : '';
        if (/\b(income|credit|cr|deposit|in|salary|received)\b/.test(typeStr)) {
          type = 'income';
        } else if (/\b(expense|debit|dr|withdrawal|out|spent|paid)\b/.test(typeStr)) {
          type = 'expense';
        } else if (amtRaw > 0 && typeIdx < 0 && /\b(salary|income|refund|deposit|bonus|freelance)\b/i.test(row.join(' '))) {
          type = 'income';
        } else {
          type = amtRaw < 0 ? 'expense' : amtRaw > 0 && amountIdx >= 0 && /amount/.test(h[amountIdx] ?? '') && row[amountIdx].trim().startsWith('+') ? 'income' : 'expense';
        }
      } else {
        // Fallback: grab first non-date numeric cell
        for (let ci = 0; ci < row.length; ci++) {
          if (ci === dateIdx) continue;
          const n = parseNumberSafe(row[ci]);
          if (n !== null && Math.abs(n) > 0 && Math.abs(n) < 100_000_000) {
            amount = Math.abs(n);
            type = n < 0 ? 'expense' : 'expense';
            break;
          }
        }
      }
    }

    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) continue;

    const rawDesc =
      descIdx >= 0 && row[descIdx]?.trim()
        ? row[descIdx].trim()
        : row.find((c, i) => i !== dateIdx && i !== amountIdx && i !== debitIdx && i !== creditIdx && c.trim().length > 1) ?? 'Imported transaction';

    const date = dateIdx >= 0 && row[dateIdx]?.trim() ? parseDateSafe(row[dateIdx], today) : today;
    const rawCat = catIdx >= 0 ? row[catIdx]?.trim() ?? '' : '';
    const validCats = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    const matchedCat = validCats.find((c) => c.toLowerCase() === rawCat.toLowerCase());
    const category = matchedCat ?? inferCategory(rawDesc, type);
    const paymentMethod = methodIdx >= 0 ? inferPaymentMethod(row[methodIdx] ?? '') : 'Card';

    items.push({
      date,
      type,
      category,
      amount: Math.round(amount * 100) / 100,
      description: rawDesc.slice(0, 120),
      paymentMethod,
      ...(type === 'expense' ? { debitAccount: 'personal' } : { skipAllocation: false }),
    });
  }

  return items;
}

export function sanitizeImportedItems(raw: unknown): ParsedImportItem[] {
  if (!Array.isArray(raw)) return [];
  const today = getTodayISO();
  const out: ParsedImportItem[] = [];
  for (const entry of raw.slice(0, MAX_IMPORT_ROWS)) {
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const type: TransactionType = r.type === 'income' ? 'income' : 'expense';
    const amount = Number(r.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) continue;
    const description = String(r.description ?? '').trim().slice(0, 120);
    if (!description) continue;
    const validCats = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    const category = validCats.includes(r.category as TransactionCategory)
      ? (r.category as TransactionCategory)
      : inferCategory(description, type);
    const paymentMethod = PAYMENT_METHODS.includes(r.paymentMethod as PaymentMethod)
      ? (r.paymentMethod as PaymentMethod)
      : 'Card';
    const date = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : today;
    const parseAcc = (v: unknown): DebitAccount | undefined =>
      v === 'personal' || v === 'savings' || v === 'emergency' ? v : undefined;

    if (type === 'expense') {
      out.push({
        date,
        type: 'expense',
        category,
        amount: Math.round(amount * 100) / 100,
        description,
        paymentMethod,
        debitAccount: parseAcc(r.debitAccount) ?? 'personal',
      });
    } else {
      const skipAllocation = r.skipAllocation === true;
      const targetAccount = skipAllocation ? parseAcc(r.targetAccount) ?? 'personal' : undefined;
      out.push({
        date,
        type: 'income',
        category,
        amount: Math.round(amount * 100) / 100,
        description,
        paymentMethod,
        skipAllocation,
        ...(targetAccount ? { targetAccount } : {}),
      });
    }
  }
  return out;
}

export async function parseSpreadsheetFile(
  file: File,
  currency: CurrencyCode
): Promise<SpreadsheetParseResult> {
  if (file.size === 0) {
    throw new Error('The selected file is empty.');
  }
  if (file.size > MAX_SPREADSHEET_BYTES) {
    throw new Error('Spreadsheet must be under 5 MB.');
  }

  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.xls') && !lowerName.endsWith('.csv')) {
    throw new Error('Please upload an Excel (.xlsx, .xls) or CSV (.csv) file.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true, raw: false });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('No worksheets found inside this file.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length < 2) {
    throw new Error('This spreadsheet needs a header row and at least one transaction row.');
  }

  // Locate the most likely header row (first row with >= 2 non-empty text cells)
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(5, matrix.length); i++) {
    const nonEmpty = matrix[i].filter((c) => normalizeCell(c).length > 0).length;
    if (nonEmpty >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = matrix[headerRowIdx].slice(0, MAX_COLUMNS).map(normalizeCell);
  const allDataRows = matrix
    .slice(headerRowIdx + 1)
    .map((r) => r.slice(0, MAX_COLUMNS).map(normalizeCell))
    .filter((r) => r.some((c) => c.length > 0));

  if (allDataRows.length === 0) {
    throw new Error('No transaction rows were found in this file.');
  }

  const truncated = allDataRows.length > MAX_IMPORT_ROWS;
  const rows = allDataRows.slice(0, MAX_IMPORT_ROWS);

  // Ask the AI Coach backend to accurately classify rows, columns, and categories
  try {
    const data = await postApi<{ transactions?: unknown }>('/api/coach/parse-spreadsheet', {
      fileName: file.name.slice(0, 80),
      currency,
      headers,
      rows,
    });
    const aiItems = sanitizeImportedItems(data.transactions);
    if (aiItems.length > 0) {
      return {
        fileName: file.name.slice(0, 80),
        items: aiItems,
        source: 'sarvam',
        truncated,
      };
    }
  } catch {
    // Fall back to local parser below
  }

  const localItems = parseLocally(headers, rows);
  if (localItems.length === 0) {
    throw new Error(
      'Could not detect valid transactions. Include columns like Date, Description, and Amount (or Debit / Credit).'
    );
  }

  return {
    fileName: file.name.slice(0, 80),
    items: localItems,
    source: 'local',
    truncated,
  };
}
