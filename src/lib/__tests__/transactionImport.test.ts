import { describe, expect, it } from 'vitest';
import { findMissingTransactionImportEntities, parseTransactionImport, transactionImportKey } from '../transactionImport';

describe('parseTransactionImport', () => {
  it('parses CSV rows, quoted commas and blank descriptions', () => {
    const csv = 'date,description,amount,type,category,wallet\n2025-02-22,"Cafe, lunch",216.00,income,Interest,"Central Bank of India"\n2025-02-23,,45,expense,Food & Dining,Cash';
    const result = parseTransactionImport(csv);
    expect(result.issues).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ date: '2025-02-22', description: 'Cafe, lunch', amount: 216, type: 'income', wallet: 'Central Bank of India' });
    expect(result.rows[1].description).toBe('');
  });

  it('accepts versioned Expensa transaction JSON', () => {
    const json = JSON.stringify({ format: 'expensa-transaction-import', version: 1, transactions: [
      { date: '01/03/2025', description: 'Salary', amount: 1200, type: 'income', category: 'Salary', wallet: 'Cash' },
    ] });
    expect(parseTransactionImport(json, 'import.json').rows[0].date).toBe('2025-03-01');
  });

  it('reports invalid rows without discarding valid rows', () => {
    const csv = 'date,description,amount,type,category,wallet\n2025-02-30,Bad,10,expense,Food,Cash\n2025-02-22,Good,10,expense,Food,Cash';
    const result = parseTransactionImport(csv);
    expect(result.rows).toHaveLength(1);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].row).toBe(2);
  });

  it('rejects backup JSON and unsupported transaction types', () => {
    expect(() => parseTransactionImport('{"data":{}}', 'backup.json')).toThrow(/Unsupported JSON/);
    const result = parseTransactionImport('date,description,amount,type,category,wallet\n2025-02-22,X,10,transfer,Transfers,Cash');
    expect(result.rows).toHaveLength(0);
    expect(result.issues[0].message).toMatch(/transfers are not supported/);
  });

  it('accepts cent values affected by binary floating-point representation', () => {
    const result = parseTransactionImport('date,description,amount,type,category,wallet\n2025-02-22,Coffee,0.29,expense,Food,Cash');
    expect(result.rows[0].amount).toBe(0.29);
    expect(result.issues).toEqual([]);
  });

  it('rejects files over the configured size limit', () => {
    expect(() => parseTransactionImport('x'.repeat(10 * 1024 * 1024 + 1))).toThrow(/too large/);
  });

  it('creates stable duplicate keys independent of case and surrounding whitespace', () => {
    const a = { date: '2025-02-22', description: ' Lunch ', amount: 10, type: 'expense' as const, category: 'Food', wallet: 'Cash' };
    const b = { ...a, description: 'lunch', category: 'food', wallet: 'cash' };
    expect(transactionImportKey(a)).toBe(transactionImportKey(b));
  });
});

describe('findMissingTransactionImportEntities', () => {
  it('deduplicates missing wallets case-insensitively and matches existing wallets', () => {
    const rows = [
      { date: '2025-02-22', description: 'A', amount: 10, type: 'expense' as const, category: 'Food', wallet: 'Cash' },
      { date: '2025-02-23', description: 'B', amount: 20, type: 'expense' as const, category: 'Food', wallet: ' cash ' },
      { date: '2025-02-24', description: 'C', amount: 30, type: 'income' as const, category: 'Salary', wallet: 'Bank' },
    ];
    const result = findMissingTransactionImportEntities(rows, [{ name: 'BANK' }], []);
    expect(result.wallets).toEqual(['Cash']);
    expect(result.categories).toEqual([
      { name: 'Food', type: 'expense' },
      { name: 'Salary', type: 'income' },
    ]);
  });

  it('treats income and expense categories with the same name as distinct', () => {
    const rows = [
      { date: '2025-02-22', description: '', amount: 10, type: 'income' as const, category: 'Other', wallet: 'Cash' },
      { date: '2025-02-23', description: '', amount: 10, type: 'expense' as const, category: 'Other', wallet: 'Cash' },
    ];
    const result = findMissingTransactionImportEntities(rows, [], [{ name: 'Other', type: 'income' }]);
    expect(result.wallets).toEqual(['Cash']);
    expect(result.categories).toEqual([{ name: 'Other', type: 'expense' }]);
  });

  it('does not create an empty category', () => {
    const rows = [
      { date: '2025-02-22', description: '', amount: 10, type: 'expense' as const, category: ' ', wallet: 'Cash' },
    ];
    expect(findMissingTransactionImportEntities(rows, [], []).categories).toEqual([]);
  });
});
