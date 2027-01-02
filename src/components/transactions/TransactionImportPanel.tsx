import { useMemo, useRef, useState } from 'react';
import { FileUp, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useLedger } from '../../store/LedgerContext';
import { parseTransactionImport, transactionImportKey, type ImportedTransactionRow } from '../../lib/transactionImport';
import type { Transaction } from '../../types/ledger';

function localDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function existingKey(tx: Transaction, walletName: string, categoryName: string): string {
  const row: ImportedTransactionRow = {
    date: localDate(tx.occurredAt),
    description: tx.description ?? '',
    amount: tx.amount,
    type: tx.type === 'income' ? 'income' : 'expense',
    category: categoryName,
    wallet: walletName,
  };
  return transactionImportKey(row);
}

export function TransactionImportPanel() {
  const { data, addTransactionsBatch, addWallet, addCategory } = useLedger();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ImportedTransactionRow[]>([]);
  const [issues, setIssues] = useState<Array<{ row: number; message: string }>>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [entitiesCreated, setEntitiesCreated] = useState(false);

  const prepared = useMemo(() => {
    const existing = new Set(data.transactions.filter(tx => tx.type === 'income' || tx.type === 'expense').map(tx => existingKey(
      tx,
      data.wallets.find(wallet => wallet.id === tx.walletId)?.name ?? '',
      data.categories.find(category => category.id === tx.categoryId)?.name ?? '',
    )));
    const seen = new Set<string>();
    return rows.map((row, index) => {
      const wallet = data.wallets.find(item => item.name.trim().toLowerCase() === row.wallet.trim().toLowerCase());
      const category = row.category
        ? data.categories.find(item => item.name.trim().toLowerCase() === row.category.trim().toLowerCase() && item.type === row.type)
        : undefined;
      const key = transactionImportKey(row);
      const duplicate = existing.has(key) || seen.has(key);
      seen.add(key);
      return { row, sourceRow: index + 2, wallet, category, duplicate };
    });
  }, [rows, data.transactions, data.wallets, data.categories]);

  const duplicateCount = prepared.filter(item => item.duplicate).length;
  const unresolvedCount = prepared.filter(item => !item.wallet || (item.row.category && !item.category)).length;
  const readyCount = prepared.filter(item => !item.duplicate && item.wallet && (!item.row.category || item.category)).length;

  const handleFile = async (file?: File) => {
    if (!file) return;
    setError('');
    setEntitiesCreated(false);
    setIssues([]);
    setRows([]);
    setFileName(file.name);
    if (!/\.(csv|json)$/i.test(file.name)) {
      setError('Choose a CSV or JSON transaction file.');
      return;
    }
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Import file is too large (maximum 10 MB).');
      const parsed = parseTransactionImport(await file.text(), file.name);
      setRows(parsed.rows);
      setIssues(parsed.issues);
      if (!parsed.rows.length) setError('No valid transaction rows were found.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read this file.');
    }
  };

  const confirmImport = () => {
    if (busy || rows.length === 0) return;
    if (unresolvedCount > 0) {
      const missingWallets = [...new Map(prepared
        .filter(item => !item.wallet)
        .map(item => [item.row.wallet.trim().toLowerCase(), item.row.wallet.trim()])).values()];
      const missingCategories = [...new Map<string, { name: string; type: 'income' | 'expense' }>(prepared
        .filter(item => item.row.category && !item.category)
        .map(item => [`${item.row.type}|${item.row.category.trim().toLowerCase()}`, {
          name: item.row.category.trim(), type: item.row.type,
        }] as const)).values()];

      missingWallets.forEach(name => addWallet({
        name,
        type: 'other',
        currency: data.profile.currency,
        balance: 0,
        color: '#64748b',
        icon: 'wallet',
      }));
      missingCategories.forEach(category => addCategory({
        name: category.name,
        type: category.type,
        icon: 'tag',
        color: '#8b5cf6',
      }));
      setEntitiesCreated(true);
      setError('');
      return;
    }
    if (readyCount === 0) return;
    setBusy(true);
    try {
      const items = prepared.filter(item => !item.duplicate && item.wallet).map(({ row, wallet, category }) => ({
        type: row.type,
        amount: row.amount,
        description: row.description,
        categoryId: category?.id,
        walletId: wallet!.id,
        occurredAt: new Date(row.date + 'T12:00:00').toISOString(),
      }));
      const result = addTransactionsBatch(items);
      if (result.error) {
        setError(result.error);
        return;
      }
      setRows([]);
      setIssues([]);
      setFileName('');
      setEntitiesCreated(false);
      setError('');
      if (inputRef.current) inputRef.current.value = '';
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ledger-card p-4 md:p-5 space-y-3" aria-label="Import transactions">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Import transactions</h2>
          <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>Upload a CSV or Expensa transaction JSON file. Your existing data stays intact.</p>
        </div>
        <button type="button" className="ledger-btn-secondary shrink-0" onClick={() => inputRef.current?.click()}>
          <FileUp size={16} /> Choose file
        </button>
        <input ref={inputRef} type="file" accept=".csv,.json,text/csv,application/json" className="hidden" onChange={event => void handleFile(event.target.files?.[0])} />
      </div>
      {fileName && <p className="text-xs" style={{ color: 'var(--muted)' }}>Selected: {fileName}</p>}
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--neg)' }}>{error}</p>}
      {issues.length > 0 && <div className="rounded-xl p-3 text-xs space-y-1" style={{ background: 'var(--field)', color: 'var(--muted)' }}>
        <p className="font-semibold" style={{ color: 'var(--text)' }}>{issues.length} invalid row(s) skipped</p>
        {issues.slice(0, 5).map(issue => <p key={issue.row}>Row {issue.row}: {issue.message}</p>)}
        {issues.length > 5 && <p>And {issues.length - 5} more…</p>}
      </div>}
      {rows.length > 0 && <>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg p-2" style={{ background: 'var(--field)' }}><strong>{rows.length}</strong><p style={{ color: 'var(--muted)' }}>Valid rows</p></div>
          <div className="rounded-lg p-2" style={{ background: 'var(--field)' }}><strong>{readyCount}</strong><p style={{ color: 'var(--muted)' }}>Ready to import</p></div>
          <div className="rounded-lg p-2" style={{ background: 'var(--field)' }}><strong>{duplicateCount}</strong><p style={{ color: 'var(--muted)' }}>Duplicates skipped</p></div>
          <div className="rounded-lg p-2" style={{ background: 'var(--field)' }}><strong>{unresolvedCount}</strong><p style={{ color: 'var(--muted)' }}>Unmatched wallet/category</p></div>
        </div>
        {unresolvedCount > 0 && <p className="text-xs flex gap-2 items-start" style={{ color: 'var(--neg)' }}><AlertTriangle size={15} /> Missing wallets and categories will be created when you confirm. New wallets start with zero balance and type Other; new categories use the transaction type in the file.</p>}
        {unresolvedCount === 0 && <p className="text-xs flex gap-2 items-start" style={{ color: 'var(--accent)' }}><CheckCircle2 size={15} /> All wallet and category names match your setup.</p>}
        {entitiesCreated && unresolvedCount === 0 && <p className="text-xs" style={{ color: 'var(--accent)' }}>Missing wallets and categories created. New wallets have zero opening balance; review their balances before importing expenses.</p>}
        <div className="max-h-56 overflow-auto rounded-xl" style={{ border: '1px solid var(--edge)' }}>
          <table className="w-full text-xs">
            <thead style={{ background: 'var(--field)' }}><tr><th className="p-2 text-left">Date / Description</th><th className="p-2 text-left">Category / Wallet</th><th className="p-2 text-right">Amount</th><th className="p-2 text-right">Status</th></tr></thead>
            <tbody>{prepared.slice(0, 100).map((item, index) => <tr key={index} style={{ borderTop: '1px solid var(--edge)' }}>
              <td className="p-2"><p>{item.row.date}</p><p style={{ color: 'var(--muted)' }}>{item.row.description || '(No description)'}</p></td>
              <td className="p-2"><p>{item.row.category || 'No category'}</p><p style={{ color: 'var(--muted)' }}>{item.row.wallet}</p></td>
              <td className="p-2 text-right whitespace-nowrap">{item.row.amount.toFixed(2)}</td>
              <td className="p-2 text-right">{item.duplicate ? 'Duplicate' : !item.wallet || (item.row.category && !item.category) ? 'Unmatched' : 'Ready'}</td>
            </tr>)}</tbody>
          </table>
          {prepared.length > 100 && <p className="p-2 text-xs" style={{ color: 'var(--muted)' }}>Showing first 100 of {prepared.length} rows.</p>}
        </div>
        <button type="button" disabled={busy || (unresolvedCount === 0 && readyCount === 0)} onClick={confirmImport} className="ledger-btn-primary w-full disabled:opacity-50">
          {busy ? 'Importing…' : unresolvedCount > 0 ? 'Create missing wallets/categories' : entitiesCreated ? `Confirm import ${readyCount} transaction(s)` : `Import ${readyCount} transaction(s)`}
        </button>
      </>}
    </section>
  );
}
