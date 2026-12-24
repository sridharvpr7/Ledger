import { useState } from 'react';
import { ArrowRight, Send, Sparkles } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatMoney, formatMonthLabel } from '../lib/format';
import { computeMonthlySummary, computeSpendingBreakdown } from '../lib/finance';
import { answerLedgerQuestion, generateInsights } from '../lib/aiInsights';
import { Modal } from '../components/ui/Modal';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

const SUGGESTED_PROMPTS = [
  'Where did I spend most?',
  'What bills are due?',
  'How can I save?',
];

export function AIInsightsPage() {
  const { data, selectedMonth } = useLedger();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [reportOpen, setReportOpen] = useState(false);

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;
  const summary = computeMonthlySummary(data.transactions, selectedMonth);
  const insights = generateInsights(data, selectedMonth);
  const breakdown = computeSpendingBreakdown(data.transactions, data.categories, selectedMonth);

  const askQuestion = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const reply = answerLedgerQuestion(trimmed, data, selectedMonth);
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: trimmed },
      { id: `a-${Date.now() + 1}`, role: 'assistant', text: reply },
    ]);
    setInput('');
  };

  return (
    <div className="space-y-5">
      {/* Top Insights Banner */}
      <section
        className="ledger-card p-6 space-y-4"
        style={{
          background: 'linear-gradient(135deg, rgba(167,145,255,0.16) 0%, var(--panel) 60%)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2" style={{ color: 'var(--accent)' }}>
            <Sparkles size={17} />
            <span className="text-[14px] font-semibold">Ledger insights</span>
          </div>
          <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
            {formatMonthLabel(selectedMonth)}
          </span>
        </div>

        <div className="text-[20px] md:text-[22px] font-semibold">
          {formatMoney(summary.income, currency, { masked })} came in and{' '}
          {formatMoney(summary.expenses, currency, { masked })} went out. Net cash flow is{' '}
          {formatMoney(summary.netCashFlow, currency, { masked })}.
        </div>
        <p className="text-[12.5px]" style={{ color: 'var(--muted)' }}>
          Calculated directly from your recorded entries, budgets, and scheduled bills.
        </p>

        <button
          type="button"
          onClick={() => setReportOpen(true)}
          className="ledger-btn-primary"
        >
          <span>View financial report</span>
          <ArrowRight size={15} />
        </button>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Ask Ledger Interactive Chat */}
        <section className="lg:col-span-6 ledger-card p-5 md:p-6 flex flex-col justify-between min-h-[380px]">
          <div>
            <h2 className="mb-4">Ask Ledger</h2>
            <div className="flex flex-wrap gap-2 mb-4">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => askQuestion(prompt)}
                  className="px-3.5 py-2 rounded-full text-[12.5px] min-h-[36px]"
                  style={{
                    background: 'var(--field)',
                    border: '1px solid var(--edge)',
                    color: 'var(--accent)',
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-2xl text-[13.5px] leading-relaxed ${
                    m.role === 'user' ? 'ml-8' : 'mr-4'
                  }`}
                  style={{
                    background: m.role === 'user' ? 'var(--accent-soft)' : 'var(--field)',
                    border: '1px solid var(--edge)',
                  }}
                >
                  {m.text}
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              askQuestion(input);
            }}
            className="flex items-center gap-2 mt-4"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your finances..."
              className="ledger-field flex-1"
            />
            <button
              type="submit"
              aria-label="Send question"
              className="ledger-btn-primary w-11 px-0 shrink-0"
            >
              <Send size={16} />
            </button>
          </form>
        </section>

        {/* Computed Insights Cards */}
        <div className="lg:col-span-6 space-y-4">
          {insights.map((card) => (
            <section key={card.id} className="ledger-card p-5">
              <h2 className="text-[15.5px] mb-1.5">{card.title}</h2>
              <p className="text-[13.5px] leading-relaxed" style={{ color: 'var(--muted)' }}>
                {card.body}
              </p>
            </section>
          ))}
        </div>
      </div>

      {/* Financial Report Modal */}
      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title={`Financial Report · ${formatMonthLabel(selectedMonth)}`}
        maxWidth={560}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl" style={{ background: 'var(--field)' }}>
            <div>
              <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                Income
              </div>
              <div className="text-[16px] font-bold tabular-nums">
                {formatMoney(summary.income, currency, { masked })}
              </div>
            </div>
            <div>
              <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                Expenses
              </div>
              <div className="text-[16px] font-bold tabular-nums">
                {formatMoney(summary.expenses, currency, { masked })}
              </div>
            </div>
            <div>
              <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                Savings rate
              </div>
              <div className="text-[16px] font-bold tabular-nums" style={{ color: 'var(--pos)' }}>
                {summary.savingsRate}%
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold mb-2">Category breakdown</h3>
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {breakdown.map((b) => (
                <div key={b.categoryId} className="py-2 flex items-center justify-between text-[13.5px]">
                  <span>{b.name}</span>
                  <span className="tabular-nums font-medium">
                    {formatMoney(b.amount, currency, { masked })} ({b.percentage}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
