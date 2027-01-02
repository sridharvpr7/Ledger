import { useMemo, useState } from 'react';
import { CalculatorInput } from '../components/ui/CalculatorInput';
import {
  AlarmClock,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  Repeat,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { formatDateShort, formatMoney } from '../lib/format';
import {
  COMMON_TIMEZONES,
  REMINDER_CATEGORY_LABELS,
  isReminderOverdue,
} from '../lib/reminders';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { Modal } from '../components/ui/Modal';
import type {
  ReminderCategory,
  ReminderRepeatFrequency,
  UserReminder,
} from '../types/ledger';

type ReminderTab = 'active' | 'overdue' | 'completed' | 'history';

export function RemindersPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const {
    data,
    addReminder,
    updateReminder,
    deleteReminder,
    completeReminder,
    snoozeReminder,
    dismissReminder,
    toggleReminderActive,
  } = useLedger();

  const [tab, setTab] = useState<ReminderTab>('active');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ReminderCategory>('all');
  const [editing, setEditing] = useState<UserReminder | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ReminderCategory>('electricity_bill');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reminderTime, setReminderTime] = useState('09:00');
  const [timezone, setTimezone] = useState(data.profile.timezone || 'Asia/Kolkata');
  const [repeatFrequency, setRepeatFrequency] = useState<ReminderRepeatFrequency>('none');
  const [notifyPush, setNotifyPush] = useState(true);
  const [notifyInApp, setNotifyInApp] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const currency = data.profile.currency;
  const masked = data.profile.maskAmounts;

  const openCreateModal = () => {
    setEditing(null);
    setTitle('');
    setDescription('');
    setCategory('electricity_bill');
    setAmount('');
    setDueDate(new Date().toISOString().slice(0, 10));
    setReminderTime('09:00');
    setTimezone(data.profile.timezone || 'Asia/Kolkata');
    setRepeatFrequency('none');
    setNotifyPush(true);
    setNotifyInApp(true);
    setError(null);
    onOpenAdd();
  };

  const openEditModal = (rem: UserReminder) => {
    setEditing(rem);
    setTitle(rem.title);
    setDescription(rem.description ?? '');
    setCategory(rem.category);
    setAmount(rem.amount !== undefined ? String(rem.amount) : '');
    setDueDate(rem.dueDate);
    setReminderTime(rem.reminderTime);
    setTimezone(rem.timezone);
    setRepeatFrequency(rem.repeatFrequency);
    setNotifyPush(rem.notifyPush);
    setNotifyInApp(rem.notifyInApp);
    setError(null);
    onOpenAdd();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Enter a reminder title.');
      return;
    }
    const parsedAmount = amount.trim() ? Number(amount) : undefined;
    if (parsedAmount !== undefined && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
      setError('Enter a valid non-negative amount.');
      return;
    }

    if (editing) {
      updateReminder({
        ...editing,
        title: title.trim(),
        description: description.trim() || undefined,
        category,
        amount: parsedAmount,
        dueDate,
        reminderTime,
        timezone,
        repeatFrequency,
        notifyPush,
        notifyInApp,
      });
    } else {
      addReminder({
        title: title.trim(),
        description: description.trim() || undefined,
        category,
        amount: parsedAmount,
        dueDate,
        reminderTime,
        timezone,
        repeatFrequency,
        notifyPush,
        notifyInApp,
        isActive: true,
      });
    }

    setEditing(null);
    setError(null);
    onCloseAdd();
  };

  const overdueCount = useMemo(
    () => data.reminders.filter((r) => isReminderOverdue(r)).length,
    [data.reminders],
  );
  const activeCount = useMemo(
    () =>
      data.reminders.filter((r) => r.status !== 'completed' && r.status !== 'dismissed').length,
    [data.reminders],
  );
  const completedCount = useMemo(
    () =>
      data.reminders.filter((r) => r.status === 'completed' || r.status === 'dismissed').length,
    [data.reminders],
  );

  const visibleReminders = useMemo(() => {
    return data.reminders.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (tab === 'active') return r.status !== 'completed' && r.status !== 'dismissed';
      if (tab === 'overdue') return isReminderOverdue(r);
      if (tab === 'completed') return r.status === 'completed' || r.status === 'dismissed';
      return true;
    });
  }, [categoryFilter, data.reminders, tab]);

  return (
    <div className="space-y-5">
      <div className="flex justify-end lg:hidden">
        <button type="button" onClick={openCreateModal} className="ledger-btn-primary">
          <Plus size={16} /> Add reminder
        </button>
      </div>

      {/* KPI Strip */}
      <section className="ledger-card p-5 grid grid-cols-3 gap-4">
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Active
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5">{activeCount}</div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Overdue
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5" style={{ color: 'var(--neg)' }}>
            {overdueCount}
          </div>
        </div>
        <div>
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            Completed
          </div>
          <div className="text-[22px] font-bold tabular-nums mt-0.5" style={{ color: 'var(--pos)' }}>
            {completedCount}
          </div>
        </div>
      </section>

      {/* Filter Tabs + Category Filter */}
      <section className="ledger-card p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div
            className="grid grid-cols-4 p-1 rounded-xl gap-1 flex-1"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            {(
              [
                { id: 'active', label: 'Active' },
                { id: 'overdue', label: 'Overdue' },
                { id: 'completed', label: 'Completed' },
                { id: 'history', label: 'History' },
              ] as { id: ReminderTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="rounded-lg min-h-[38px] text-[12.5px]"
                style={{
                  background: tab === t.id ? 'var(--accent-solid)' : 'transparent',
                  color: tab === t.id ? '#FFFFFF' : 'var(--muted)',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter reminders by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | ReminderCategory)}
            className="ledger-field md:w-[210px]"
          >
            <option value="all">All categories</option>
            {Object.entries(REMINDER_CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {tab === 'history' ? (
          data.reminderDeliveryLogs.length === 0 ? (
            <div className="py-10 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
              No reminder notifications delivered yet.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
              {data.reminderDeliveryLogs.map((log) => {
                const rem = data.reminders.find((r) => r.id === log.reminderId);
                return (
                  <div key={log.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[14px] font-medium">
                        {rem?.title ?? 'Reminder'} · {log.channel.toUpperCase()}
                      </div>
                      <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                        {formatDateShort(log.deliveredAt)} · Status: {log.status}
                      </div>
                    </div>
                    <span
                      className="text-[12px] px-2.5 py-1 rounded-full"
                      style={{
                        background: log.status === 'sent' ? 'var(--pos-soft)' : 'var(--neg-soft)',
                        color: log.status === 'sent' ? 'var(--pos)' : 'var(--neg)',
                      }}
                    >
                      {log.status}
                    </span>
                  </div>
                );
              })}
            </div>
          )
        ) : visibleReminders.length === 0 ? (
          <div className="py-10 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
            No reminders in this view.
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {visibleReminders.map((rem) => {
              const overdue = isReminderOverdue(rem);
              return (
                <div
                  key={rem.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <CategoryIcon
                      icon="bell"
                      color={overdue ? '#FF7E91' : rem.isActive ? '#A791FF' : '#9CA3B9'}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[14.5px] font-semibold truncate">{rem.title}</span>
                        <span
                          className="text-[11px] px-2 py-0.5 rounded-full"
                          style={{ background: 'var(--field)', color: 'var(--muted)' }}
                        >
                          {REMINDER_CATEGORY_LABELS[rem.category]}
                        </span>
                        {overdue && (
                          <span
                            className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                            style={{ background: 'var(--neg-soft)', color: 'var(--neg)' }}
                          >
                            Overdue
                          </span>
                        )}
                      </div>
                      {rem.description && (
                        <div className="text-[12.5px] mt-0.5" style={{ color: 'var(--muted)' }}>
                          {rem.description}
                        </div>
                      )}
                      <div
                        className="flex items-center gap-3 text-[12px] mt-1 flex-wrap"
                        style={{ color: 'var(--muted)' }}
                      >
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} /> {formatDateShort(rem.dueDate)} at {rem.reminderTime} ({rem.timezone})
                        </span>
                        {rem.repeatFrequency !== 'none' && (
                          <span className="inline-flex items-center gap-1 capitalize">
                            <Repeat size={12} /> {rem.repeatFrequency}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {rem.amount !== undefined && (
                      <span className="text-[14px] font-semibold tabular-nums mr-1">
                        {formatMoney(rem.amount, currency, { masked })}
                      </span>
                    )}

                    {rem.status !== 'completed' && rem.status !== 'dismissed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => completeReminder(rem.id)}
                          aria-label={`Complete ${rem.title}`}
                          title="Complete reminder"
                          className="w-8 h-8 min-h-0 rounded-lg"
                          style={{ color: 'var(--pos)' }}
                        >
                          <CheckCircle2 size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => snoozeReminder(rem.id, 60)}
                          aria-label={`Snooze ${rem.title}`}
                          title="Snooze 1 hour"
                          className="w-8 h-8 min-h-0 rounded-lg"
                          style={{ color: 'var(--warn)' }}
                        >
                          <AlarmClock size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissReminder(rem.id)}
                          aria-label={`Dismiss ${rem.title}`}
                          title="Dismiss reminder"
                          className="w-8 h-8 min-h-0 rounded-lg"
                          style={{ color: 'var(--muted)' }}
                        >
                          <XCircle size={16} />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleReminderActive(rem.id)}
                      aria-label={rem.isActive ? `Pause ${rem.title}` : `Resume ${rem.title}`}
                      title={rem.isActive ? 'Pause' : 'Resume'}
                      className="w-8 h-8 min-h-0 rounded-lg"
                      style={{ color: rem.isActive ? 'var(--accent)' : 'var(--muted)' }}
                    >
                      {rem.isActive ? <Bell size={15} /> : <BellOff size={15} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(rem)}
                      aria-label={`Edit ${rem.title}`}
                      className="w-8 h-8 min-h-0 rounded-lg"
                      style={{ color: 'var(--muted)' }}
                    >
                      <Pencil size={14} />
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteReminder(rem.id)}
                      aria-label={`Delete ${rem.title}`}
                      className="w-8 h-8 min-h-0 rounded-lg"
                      style={{ color: 'var(--neg)' }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        open={addOpen}
        onClose={() => {
          setEditing(null);
          onCloseAdd();
        }}
        title={editing ? 'Edit reminder' : 'Add reminder'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. BESCOM Electricity Bill"
              className="ledger-field"
            />
          </div>

          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Description (optional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes or consumer number"
              className="ledger-field"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ReminderCategory)}
                className="ledger-field"
              >
                {Object.entries(REMINDER_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Amount (optional, {currency})
              </label>
              <CalculatorInput
                step="0.01"
                min="0"
                value={amount}
                onChange={(value) => setAmount(value)}
                placeholder="0"
                className="ledger-field"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Due date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="ledger-field"
              />
            </div>
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Reminder time
              </label>
              <input
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="ledger-field"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Repeat frequency
              </label>
              <select
                value={repeatFrequency}
                onChange={(e) => setRepeatFrequency(e.target.value as ReminderRepeatFrequency)}
                className="ledger-field"
              >
                <option value="none">One-time</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Timezone
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="ledger-field"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-5 pt-1">
            <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
              <input
                type="checkbox"
                checked={notifyPush}
                onChange={(e) => setNotifyPush(e.target.checked)}
                className="w-4 h-4 accent-[#6447dc]"
              />
              <span>Push notification</span>
            </label>
            <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
              <input
                type="checkbox"
                checked={notifyInApp}
                onChange={(e) => setNotifyInApp(e.target.checked)}
                className="w-4 h-4 accent-[#6447dc]"
              />
              <span>In-app alert</span>
            </label>
          </div>

          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}

          <button type="submit" className="ledger-btn-primary w-full">
            {editing ? 'Save reminder' : 'Create reminder'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
