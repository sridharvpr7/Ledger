import { describe, expect, it } from 'vitest';
import { parseTransactionImportFile } from './transactionImport';

describe('parseTransactionImportFile', () => {
  it('parses valid CSV rows and preserves quoted commas and blank descriptions', () => {
    const csv = [
      'date,description,amount,type,category,wallet',
      '2026-08-01,"Cafe, lunch",125.50,expense,Food & Dining,Cash',
      '2026-07-31,,500,income,Salary,Central Bank of India',
    ].join('\n');
    const result = parseTransactionImportFile(csv, 'transactions.csv');
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].description).toBe('Cafe, lunch');
    expect(result.rows[1].description).toBe('');
    expect(result.rows[1].wallet).toBe('Central Bank of India');
  });

  it('accepts only the versioned Expensa JSON import package', () => {
    const json = JSON.stringify({
      format: 'expensa-transaction-import',
      version: 1,
      transactions: [{ date: '2026-08-01', description: 'Interest', amount: 12, type: 'income', category: 'Interest', wallet: 'Cash' }],
    });
    const result = parseTransactionImportFile(json, 'transactions.json');
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].type).toBe('income');
  });

  it('rejects invalid amounts, dates, and transaction types', () => {
    const json = JSON.stringify({
      format: 'expensa-transaction-import',
      version: 1,
      transactions: [
        { date: '2026-02-30', description: '', amount: 10, type: 'expense', category: '', wallet: 'Cash' },
        { date: '2026-02-01', description: '', amount: -2, type: 'expense', category: '', wallet: 'Cash' },
        { date: '2026-02-01', description: '', amount: 2, type: 'transfer', category: '', wallet: 'Cash' },
      ],
    });
    const result = parseTransactionImportFile(json, 'transactions.json');
    expect(result.rows).toEqual([]);
    expect(result.errors).toHaveLength(3);
  });

  it('rejects JSON backups and unsupported file types', () => {
    expect(parseTransactionImportFile('{}', 'backup.json').errors[0]).toMatch(/Unsupported JSON/);
    expect(parseTransactionImportFile('', 'transactions.txt').errors[0]).toMatch(/Choose a .csv or .json/);
  });
});
