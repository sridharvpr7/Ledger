import { useMemo, useState } from 'react';
import { FileImage, Pencil, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatDateShort, formatMoney, formatTimeShort } from '../lib/format';
import {
  computeDeleteTransactionDeltas,
  evaluateNegativeBalanceImpact,
  type NegativeBalanceImpactItem,
} from '../lib/balancePolicy';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { NegativeBalanceConfirmModal } from '../components/modals/NegativeBalanceConfirmModal';
import type { Transaction, TransactionType } from '../types/ledger';
import { TransactionImportPanel } from '../components/transactions/TransactionImportPanel';

type FeedSource = 'transaction' | 'loan' | 'goal' | 'challenge' | 'investment' | 'bill' | 'subscription' | 'recurring-transfer';
type FeedType = TransactionType | 'other';

interface FeedItem {
  id: string;
  key: string;
  source: FeedSource;
  sourceLabel: string;
  description: string;
  occurredAt: string;
  amount: number;
  currency: string;
  type: FeedType;
  walletId?: string;
  walletLabel?: string;
  detail?: string;
  categoryId?: string;
  transaction?: Transaction;
  reversed?: boolean;
}

export function TransactionsPage({
  onEditTransaction,
}: {
  onEditTransaction: (tx: Transaction) => void;
}) {
  const { data, deleteTransaction } = useLedger();
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'all' | FeedType>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | FeedSource>('all');
  const [walletFilter, setWalletFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'highest' | 'lowest'>('newest');
  const [negConfirm, setNegConfirm] = useState<{
    items: NegativeBalanceImpactItem[];
    txId: string;
  } | null>(null);

  const handleRequestDelete = (tx: Transaction) => {
    const impact = evaluateNegativeBalanceImpact(
      data.wallets,
      computeDeleteTransactionDeltas(tx),
    );
    if (impact.requiresConfirmation) {
      setNegConfirm({ items: impact.affectedWallets, txId: tx.id });
      return;
    }
    deleteTransaction(tx.id);
  };

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const catMap = new Map(data.categories.map((c) => [c.id, c]));
  const walletMap = new Map(data.wallets.map((w) => [w.id, w]));

  // Build a read-only, cross-feature history. Canonical wallet transactions win
  // whenever another feature stores a linked history row with the same ID.
  const feed = useMemo<FeedItem[]>(() => {
    const rows: FeedItem[] = [];
    const transactionIds = new Set(data.transactions.map((tx) => tx.id));
    const financialRecordKeys = new Set(
      data.transactions
        .filter((tx) => tx.financialRecordId && tx.financialRecordKind)
        .map((tx) => `${tx.financialRecordKind}:${tx.financialRecordId}`),
    );

    for (const tx of data.transactions) {
      const wallet = walletMap.get(tx.walletId);
      const destination = tx.toWalletId ? walletMap.get(tx.toWalletId) : undefined;
      const linkedSource: FeedSource = tx.isRecurring ? 'recurring-transfer' : tx.financialRecordKind ?? 'transaction';
      const linkedSourceLabel = tx.isRecurring ? 'Recurring transfer'
        : tx.financialRecordKind === 'loan' ? 'Loan payment'
          : tx.financialRecordKind === 'bill' ? 'Bill payment'
            : tx.financialRecordKind === 'challenge' ? 'Savings challenge'
              : tx.financialRecordKind === 'subscription' ? 'Subscription payment' : 'Wallet';
      rows.push({
        id: tx.id,
        key: `transaction:${tx.id}`,
        source: linkedSource,
        sourceLabel: linkedSourceLabel,
        description: tx.description,
        occurredAt: tx.occurredAt,
        amount: tx.type === 'expense' ? -tx.amount : tx.type === 'income' ? tx.amount : tx.amount,
        currency,
        type: tx.type,
        walletId: tx.walletId,
        walletLabel: destination ? `${wallet?.name ?? 'Wallet'} → ${destination.name}` : wallet?.name,
        detail: tx.memo || (tx.type === 'transfer' ? 'Transfer' : undefined),
        categoryId: tx.categoryId,
        transaction: tx,
      });
    }

    for (const entry of data.loanTransactions ?? []) {
      if (transactionIds.has(entry.id)) continue;
      const loan = data.loans.find((item) => item.id === entry.loanId);
      const direction = loan?.direction;
      const amount = entry.txType === 'interest' && direction === 'owed_by_me'
        ? -entry.amount
        : entry.txType === 'interest' && direction === 'owed_to_me'
          ? entry.amount
          : entry.txType === 'adjustment' ? entry.principalAmount : 0;
      rows.push({
        id: entry.id,
        key: `loan:${entry.id}`,
        source: 'loan',
        sourceLabel: 'Loan',
        description: loan?.name ?? 'Loan entry',
        occurredAt: entry.occurredAt,
        amount,
        currency,
        type: entry.txType === 'interest' ? (amount < 0 ? 'expense' : 'income') : 'other',
        walletId: entry.walletId,
        walletLabel: entry.walletId ? walletMap.get(entry.walletId)?.name : undefined,
        detail: entry.description || entry.txType,
      });
    }

    for (const entry of data.goalTransactions ?? []) {
      const goal = data.goals.find((item) => item.id === entry.goalId);
      rows.push({
        id: entry.id,
        key: `goal:${entry.id}`,
        source: 'goal',
        sourceLabel: 'Goal',
        description: goal?.name ?? 'Goal history',
        occurredAt: entry.occurredAt,
        amount: entry.type === 'contribution' ? -entry.amount : entry.amount,
        currency,
        type: entry.type === 'contribution' ? 'expense' : 'other',
        walletId: entry.walletId,
        walletLabel: entry.walletId ? walletMap.get(entry.walletId)?.name : undefined,
        detail: entry.note || (entry.type === 'contribution' ? 'Goal contribution' : 'Goal adjustment'),
      });
    }

    for (const challenge of data.savingChallenges ?? []) {
      for (const contribution of challenge.contributions ?? []) {
        if (transactionIds.has(contribution.transactionId)) continue;
        const amount = contribution.cents / 100;
        rows.push({
          id: contribution.id,
          key: `challenge:${challenge.id}:${contribution.id}`,
          source: 'challenge',
          sourceLabel: 'Savings challenge',
          description: challenge.name,
          occurredAt: contribution.createdAt,
          amount: contribution.reversalTransactionId ? amount : -amount,
          currency: challenge.currency,
          type: contribution.reversalTransactionId ? 'income' : 'expense',
          walletId: contribution.sourceWalletId,
          walletLabel: walletMap.get(contribution.sourceWalletId)?.name,
          detail: contribution.reversalTransactionId ? 'Contribution reversed' : 'Challenge contribution',
          reversed: Boolean(contribution.reversalTransactionId),
        });
      }
    }

    for (const entry of data.investmentTransactions ?? []) {
      const isSell = entry.kind === 'sell' || entry.kind === 'redemption';
      rows.push({
        id: entry.id,
        key: `investment:${entry.id}`,
        source: 'investment',
        sourceLabel: 'Investment',
        description: entry.name,
        occurredAt: entry.txDate,
        amount: isSell ? entry.totalAmount : -entry.totalAmount,
        currency,
        type: isSell ? 'income' : 'expense',
        detail: `${entry.assetClass === 'stock' ? 'Stock' : 'Mutual fund'} · ${entry.kind} · ${entry.units} units`,
      });
    }

    for (const payment of data.subscriptionPayments ?? []) {
      if (payment.status !== 'paid') continue;
      const subscription = data.subscriptions.find(item => item.id === payment.subscriptionId);
      if (payment.transactionId && transactionIds.has(payment.transactionId)) continue;
      rows.push({
        id: payment.id,
        key: `subscription:${payment.id}`,
        source: 'subscription',
        sourceLabel: 'Subscription',
        description: subscription?.name ?? 'Subscription payment',
        occurredAt: payment.paidAt,
        amount: -payment.amount,
        currency: payment.currency,
        type: 'expense',
        walletId: payment.walletId,
        walletLabel: payment.walletId ? walletMap.get(payment.walletId)?.name : undefined,
        detail: 'Subscription payment',
      });
    }

    // Paid bills without a corresponding wallet transaction still appear in
    // history. Linked payments are already represented by the canonical row.
    for (const bill of data.bills) {
      if (bill.status !== 'paid' || !bill.paidAt || financialRecordKeys.has(`bill:${bill.id}`)) continue;
      rows.push({
        id: bill.id,
        key: `bill:${bill.id}`,
        source: 'bill',
        sourceLabel: 'Bill',
        description: bill.name,
        occurredAt: bill.paidAt,
        amount: -bill.amount,
        currency,
        type: 'expense',
        walletId: bill.walletId,
        walletLabel: bill.walletId ? walletMap.get(bill.walletId)?.name : undefined,
        detail: 'Bill marked paid',
      });
    }

    return rows;
  }, [
    data.transactions, data.loanTransactions, data.loans, data.goalTransactions, data.goals,
    data.savingChallenges, data.investmentTransactions, data.bills, data.subscriptionPayments, data.subscriptions, currency, walletMap,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return feed
      .filter((item) => {
        if (typeFilter !== 'all' && item.type !== typeFilter) return false;
        if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
        if (walletFilter !== 'all' && item.walletId !== walletFilter) return false;
        if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
        if (q) {
          const categoryName = item.categoryId ? catMap.get(item.categoryId)?.name.toLowerCase() ?? '' : '';
          const walletName = item.walletLabel?.toLowerCase() ?? '';
          if (
            !item.description.toLowerCase().includes(q) &&
            !item.sourceLabel.toLowerCase().includes(q) &&
            !categoryName.includes(q) &&
            !walletName.includes(q) &&
            !(item.detail ?? '').toLowerCase().includes(q)
          ) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'oldest') return new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime();
        if (sortBy === 'highest') return Math.abs(b.amount) - Math.abs(a.amount);
        if (sortBy === 'lowest') return Math.abs(a.amount) - Math.abs(b.amount);
        return new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
      });
  }, [feed, query, typeFilter, sourceFilter, walletFilter, categoryFilter, sortBy, catMap, walletMap]);

  const grouped = useMemo(() => {
    const map = new Map<string, FeedItem[]>();
    for (const item of filtered) {
      const dateKey = formatDateShort(item.occurredAt);
      const list = map.get(dateKey) ?? [];
      list.push(item);
      map.set(dateKey, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="space-y-4">
      <TransactionImportPanel />
      <section className="ledger-card p-4 md:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search all activity"
              aria-label="Search all activity"
              className="ledger-field pl-10"
            />
          </div>
          <button type="button" onClick={() => setShowFilters((v) => !v)} className="ledger-btn-secondary shrink-0" aria-expanded={showFilters}>
            <SlidersHorizontal size={16} />
            <span>Filters</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: 'var(--muted)' }}>
          <span className="font-medium" style={{ color: 'var(--text)' }}>{filtered.length} entries</span>
          <span>across wallets, goals, loans, savings, investments, bills and subscriptions</span>
        </div>

        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t" style={{ borderColor: 'var(--edge)' }}>
            <select aria-label="Filter by type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'all' | FeedType)} className="ledger-field">
              <option value="all">All activity types</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
              <option value="transfer">Transfer</option>
              <option value="other">Adjustments</option>
            </select>
            <select aria-label="Filter by feature" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as 'all' | FeedSource)} className="ledger-field">
              <option value="all">All features</option>
              <option value="transaction">Wallet transactions</option>
              <option value="loan">Loans</option>
              <option value="goal">Goals</option>
              <option value="challenge">Savings challenges</option>
              <option value="investment">Investments</option>
              <option value="bill">Bills</option>
              <option value="subscription">Subscriptions</option>
              <option value="recurring-transfer">Recurring transfers</option>
            </select>
            <select aria-label="Filter by wallet" value={walletFilter} onChange={(e) => setWalletFilter(e.target.value)} className="ledger-field">
              <option value="all">All wallets</option>
              {data.wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <select aria-label="Filter by category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="ledger-field">
              <option value="all">All categories</option>
              {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label="Sort activity" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="ledger-field">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="highest">Highest amount</option>
              <option value="lowest">Lowest amount</option>
            </select>
          </div>
        )}

        {grouped.length === 0 ? (
          <div className="py-12 text-center text-[13px]" style={{ color: 'var(--muted)' }}>No matching activity found.</div>
        ) : (
          <div className="space-y-6 pt-2">
            {grouped.map(([dateLabel, items]) => (
              <div key={dateLabel}>
                <div className="text-[12px] font-medium mb-2" style={{ color: 'var(--muted)' }}>{dateLabel}</div>
                <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
                  {items.map((item) => {
                    const cat = item.categoryId ? catMap.get(item.categoryId) : undefined;
                    const isIncome = item.amount > 0;
                    const isExpense = item.amount < 0;
                    return (
                      <div key={item.key} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <CategoryIcon icon={cat?.icon ?? (item.source === 'loan' ? 'landmark' : item.source === 'goal' || item.source === 'challenge' ? 'target' : item.source === 'investment' ? 'chart-no-axes-combined' : item.source === 'bill' ? 'receipt' : item.type === 'transfer' ? 'repeat' : 'tag')} color={cat?.color ?? '#A791FF'} />
                          <div className="min-w-0">
                            <div className="text-[14px] font-medium truncate">{item.description}</div>
                            <div className="text-[12px] truncate" style={{ color: 'var(--muted)' }}>
                              {formatTimeShort(item.occurredAt)} · {item.type === 'income' ? 'Income' : item.type === 'expense' ? 'Expense' : item.type === 'transfer' ? 'Transfer' : 'Adjustment'} · {item.walletLabel ?? item.sourceLabel}
                              {item.detail ? ` · ${item.detail}` : ''}
                              {item.reversed ? ' · Reversed' : ''}
                            </div>
                          </div>
                        </div>
                        <div className="hidden md:block text-[12px] w-[130px] truncate" style={{ color: 'var(--muted)' }}>{item.sourceLabel}</div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[14px] font-semibold tabular-nums" style={{ color: isIncome ? 'var(--pos)' : isExpense ? 'var(--neg)' : 'var(--text)' }}>
                            {item.amount > 0 ? '+' : item.amount < 0 ? '−' : ''}{formatMoney(Math.abs(item.amount), item.currency as typeof currency, { masked })}
                          </span>
                          {item.transaction && (
                            <>
                              <button type="button" onClick={() => onEditTransaction(item.transaction!)} disabled={Boolean(item.transaction.financialRecordId)} title={item.transaction.financialRecordId ? 'Linked payment requires a reversal' : 'Edit transaction'} aria-label={`Edit ${item.description}`} className="w-8 h-8 min-h-0 rounded-lg opacity-70 hover:opacity-100" style={{ color: 'var(--muted)' }}>
                                <Pencil size={14} />
                              </button>
                              <button type="button" onClick={() => handleRequestDelete(item.transaction!)} disabled={Boolean(item.transaction.financialRecordId)} title={item.transaction.financialRecordId ? 'Linked payment requires a reversal' : 'Delete transaction'} aria-label={`Delete ${item.description}`} className="w-8 h-8 min-h-0 rounded-lg opacity-70 hover:opacity-100" style={{ color: 'var(--neg)' }}>
                                <Trash2 size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {(data.receiptScans?.length ?? 0) > 0 && (
        <section className="ledger-card p-4 md:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">Receipt History</h2>
            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{data.receiptScans.length} scan(s)</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {data.receiptScans.map((scan) => (
              <div key={scan.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {scan.thumbnailDataUrl ? (
                    <img src={scan.thumbnailDataUrl} alt={scan.extracted.merchant ?? 'Receipt'} className="w-10 h-10 rounded-xl object-cover border shrink-0" style={{ borderColor: 'var(--edge)' }} />
                  ) : (
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}><FileImage size={18} /></div>
                  )}
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium truncate">{scan.extracted.merchant ?? 'Scanned Receipt'}</div>
                    <div className="text-[12px]" style={{ color: 'var(--muted)' }}>{formatDateShort(scan.extracted.date ?? scan.createdAt)} · {scan.source} · <span className="capitalize">{scan.status.replace('_', ' ')}</span></div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[14px] font-semibold tabular-nums">{scan.extracted.amount !== null ? formatMoney(scan.extracted.amount, currency, { masked }) : 'Unclear'}</div>
                  {scan.transactionId && <div className="text-[11px]" style={{ color: 'var(--pos)' }}>Linked</div>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <NegativeBalanceConfirmModal
        open={Boolean(negConfirm)}
        items={negConfirm?.items ?? []}
        masked={masked}
        actionLabel="transaction deletion"
        onCancel={() => setNegConfirm(null)}
        onConfirm={() => {
          if (!negConfirm) return;
          const id = negConfirm.txId;
          setNegConfirm(null);
          deleteTransaction(id, { allowNegative: true });
        }}
      />
    </div>
  );
}
