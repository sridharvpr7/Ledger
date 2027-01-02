export interface TransactionImportRow {
  date: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
  category: string;
  wallet: string;
}

export interface TransactionImportPreview {
  rows: TransactionImportRow[];
  errors: string[];
}

const REQUIRED_HEADERS = ['date', 'description', 'amount', 'type', 'category', 'wallet'] as const;

function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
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
    else if (char === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += char;
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  if (cell.length || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

function validateRow(value: unknown, index: number): { row?: TransactionImportRow; error?: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: `Row ${index}: invalid transaction object.` };
  const item = value as Record<string, unknown>;
  const date = typeof item.date === 'string' ? item.date.trim() : '';
  const description = typeof item.description === 'string' ? item.description : '';
  const category = typeof item.category === 'string' ? item.category.trim() : '';
  const wallet = typeof item.wallet === 'string' ? item.wallet.trim() : '';
  const amount = typeof item.amount === 'number' ? item.amount : Number(item.amount);
  const type = typeof item.type === 'string' ? item.type.trim().toLowerCase() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { error: `Row ${index}: date must be a valid YYYY-MM-DD date.` };
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99 || Math.round(amount * 100) !== amount * 100) {
    return { error: `Row ${index}: amount must be positive and have at most 2 decimal places.` };
  }
  if (type !== 'income' && type !== 'expense') return { error: `Row ${index}: type must be income or expense.` };
  if (!wallet) return { error: `Row ${index}: wallet is required.` };
  return { row: { date, description, amount, type, category, wallet } };
}

export function parseTransactionImportFile(raw: string, filename: string): TransactionImportPreview {
  const errors: string[] = [];
  let sourceRows: unknown[] = [];
  if (filename.toLowerCase().endsWith('.csv')) {
    let csv: string[][];
    try { csv = parseCsvRows(raw); } catch (error) {
      return { rows: [], errors: [error instanceof Error ? error.message : 'Invalid CSV file.'] };
    }
    if (!csv.length) return { rows: [], errors: ['The CSV file is empty.'] };
    const headers = csv[0].map((h) => h.trim().toLowerCase());
    const indexes = REQUIRED_HEADERS.map((header) => headers.indexOf(header));
    if (indexes.some((i) => i < 0)) return { rows: [], errors: [`CSV must contain these columns: ${REQUIRED_HEADERS.join(', ')}.`] };
    sourceRows = csv.slice(1).map((cells) => Object.fromEntries(REQUIRED_HEADERS.map((header, i) => [header, cells[indexes[i]] ?? ''])));
  } else if (filename.toLowerCase().endsWith('.json')) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as { format?: unknown; version?: unknown; transactions?: unknown };
        if (record.format !== 'expensa-transaction-import' || record.version !== 1 || !Array.isArray(record.transactions)) {
          return { rows: [], errors: ['Unsupported JSON. Expected an Expensa transaction import package (version 1).'] };
        }
        sourceRows = record.transactions;
      } else return { rows: [], errors: ['JSON must be an Expensa transaction import package.'] };
    } catch { return { rows: [], errors: ['The selected JSON file is not valid JSON.'] }; }
  } else return { rows: [], errors: ['Choose a .csv or .json transaction file.'] };

  const rows: TransactionImportRow[] = [];
  sourceRows.forEach((value, i) => {
    const result = validateRow(value, i + 2);
    if (result.row) rows.push(result.row);
    else if (result.error) errors.push(result.error);
  });
  if (!sourceRows.length) errors.push('No transactions were found in the selected file.');
  return { rows, errors };
}
