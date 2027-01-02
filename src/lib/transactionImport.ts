import type { Category, TransactionType, Wallet } from '../types/ledger';

export interface ImportedTransactionRow {
  date: string;
  description: string;
  amount: number;
  type: Exclude<TransactionType, 'transfer'>;
  category: string;
  wallet: string;
}

export interface TransactionImportIssue {
  row: number;
  message: string;
}

export interface TransactionImportPreview {
  rows: ImportedTransactionRow[];
  issues: TransactionImportIssue[];
}

const REQUIRED_FIELDS = ['date', 'description', 'amount', 'type', 'category', 'wallet'] as const;
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_ROWS = 10_000;

function parseCsvRecords(input: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.length === 0) quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n') { row.push(cell); records.push(row); row = []; cell = ''; }
    else if (char !== '\r') cell += char;
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  if (cell.length || row.length) { row.push(cell); records.push(row); }
  return records.filter((record) => record.some((value) => value.trim() !== ''));
}

function normalizeDate(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const raw = String(value).trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
  if (iso) {
    const date = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
    return date.toISOString().slice(0, 10) === iso[0] ? iso[0] : null;
  }
  const local = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (local) {
    const day = Number(local[1]); const month = Number(local[2]); const year = Number(local[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
  }
  return null;
}

function normalizeRow(value: Record<string, unknown>, rowNumber: number): { row?: ImportedTransactionRow; issue?: TransactionImportIssue } {
  const fields = Object.fromEntries(Object.entries(value).map(([key, item]) => [key.trim().toLowerCase(), item]));
  const date = normalizeDate(fields.date);
  const amountRaw = typeof fields.amount === 'number' ? fields.amount : Number(String(fields.amount ?? '').replace(/[,₹\s]/g, ''));
  const typeRaw = String(fields.type ?? '').trim().toLowerCase();
  if (!date) return { issue: { row: rowNumber, message: 'Date must be a valid YYYY-MM-DD or DD/MM/YYYY date.' } };
  if (!Number.isFinite(amountRaw) || amountRaw <= 0 || amountRaw > 999999999999.99
    || Math.abs(amountRaw * 100 - Math.round(amountRaw * 100)) > 1e-7) {
    return { issue: { row: rowNumber, message: 'Amount must be a positive number with at most two decimal places.' } };
  }
  if (typeRaw !== 'income' && typeRaw !== 'expense') return { issue: { row: rowNumber, message: 'Type must be income or expense; transfers are not supported by this importer.' } };
  const wallet = String(fields.wallet ?? '').trim();
  if (!wallet) return { issue: { row: rowNumber, message: 'Wallet is required.' } };
  return { row: {
    date, description: String(fields.description ?? ''), amount: Math.round(amountRaw * 100) / 100,
    type: typeRaw, category: String(fields.category ?? '').trim(), wallet,
  } };
}

export function parseTransactionImport(input: string, fileName = 'transactions.csv'): TransactionImportPreview {
  if (new TextEncoder().encode(input).byteLength > MAX_IMPORT_BYTES) throw new Error('Import file is too large (maximum 10 MB).');
  const isJson = fileName.toLowerCase().endsWith('.json') || input.trimStart().startsWith('{');
  let sourceRows: unknown[];
  if (isJson) {
    let parsed: unknown;
    try { parsed = JSON.parse(input); } catch { throw new Error('The JSON file is not valid.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid transaction import JSON.');
    const record = parsed as { format?: unknown; version?: unknown; transactions?: unknown };
    if (record.format !== 'expensa-transaction-import' || record.version !== 1 || !Array.isArray(record.transactions)) {
      throw new Error('Unsupported JSON. Expected an Expensa transaction-import package (version 1).');
    }
    sourceRows = record.transactions;
  } else {
    const records = parseCsvRecords(input);
    if (records.length < 2) throw new Error('CSV must contain a header and at least one transaction.');
    const headers = records[0].map((header) => header.trim().toLowerCase());
    const missing = REQUIRED_FIELDS.filter((field) => !headers.includes(field));
    if (missing.length) throw new Error(`CSV is missing required columns: ${missing.join(', ')}.`);
    sourceRows = records.slice(1).map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ''])));
  }
  if (sourceRows.length > MAX_IMPORT_ROWS) throw new Error('Import file exceeds the 10,000 transaction limit.');
  const rows: ImportedTransactionRow[] = [];
  const issues: TransactionImportIssue[] = [];
  sourceRows.forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      issues.push({ row: index + 2, message: 'Transaction row must be an object.' });
      return;
    }
    const result = normalizeRow(item as Record<string, unknown>, index + 2);
    if (result.row) rows.push(result.row);
    else if (result.issue) issues.push(result.issue);
  });
  if (!rows.length && !issues.length) throw new Error('No transactions were found in the file.');
  return { rows, issues };
}

export function transactionImportKey(row: ImportedTransactionRow): string {
  return [row.date, row.type, row.amount.toFixed(2), row.description.trim().toLowerCase(),
    row.category.trim().toLowerCase(), row.wallet.trim().toLowerCase()].join('|');
}

export interface MissingTransactionImportEntities {
  wallets: string[];
  categories: Array<{ name: string; type: 'income' | 'expense' }>;
}

export function findMissingTransactionImportEntities(
  rows: ImportedTransactionRow[],
  wallets: Pick<Wallet, 'name'>[],
  categories: Pick<Category, 'name' | 'type'>[],
): MissingTransactionImportEntities {
  const walletNames = new Set(wallets.map(wallet => wallet.name.trim().toLowerCase()));
  const categoryKeys = new Set(categories.map(category => `${category.type}|${category.name.trim().toLowerCase()}`));
  const missingWallets = new Map<string, string>();
  const missingCategories = new Map<string, { name: string; type: 'income' | 'expense' }>();

  for (const row of rows) {
    const walletName = row.wallet.trim();
    const walletKey = walletName.toLowerCase();
    if (!walletNames.has(walletKey) && !missingWallets.has(walletKey)) missingWallets.set(walletKey, walletName);

    const categoryName = row.category.trim();
    const categoryKey = `${row.type}|${categoryName.toLowerCase()}`;
    if (categoryName && !categoryKeys.has(categoryKey) && !missingCategories.has(categoryKey)) {
      missingCategories.set(categoryKey, { name: categoryName, type: row.type });
    }
  }

  return { wallets: [...missingWallets.values()], categories: [...missingCategories.values()] };
}
