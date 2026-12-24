import { useCallback, useState } from 'react';
import { Lock } from 'lucide-react';
import { LedgerProvider, useLedger } from './store/LedgerContext';
import { AuthFlow } from './components/auth/AuthFlow';
import { AppShell } from './components/layout/AppShell';
import { StartupSplash } from './components/ui/StartupSplash';
import { AddTransactionModal } from './components/modals/AddTransactionModal';
import { NotificationsModal } from './components/modals/NotificationsModal';
import { OverviewPage } from './pages/OverviewPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { CalendarPage } from './pages/CalendarPage';
import { StatisticsPage } from './pages/StatisticsPage';
import { WalletsPage } from './pages/WalletsPage';
import { BudgetsPage } from './pages/BudgetsPage';
import { GoalsPage } from './pages/GoalsPage';
import { NetWorthPage } from './pages/NetWorthPage';
import { InvestmentsPage } from './pages/InvestmentsPage';
import { SubscriptionsPage } from './pages/SubscriptionsPage';
import { BillsPage } from './pages/BillsPage';
import { RemindersPage } from './pages/RemindersPage';
import { LoansPage } from './pages/LoansPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { AIInsightsPage } from './pages/AIInsightsPage';
import { SettingsPage } from './pages/SettingsPage';
import { DesignSystemPage } from './pages/DesignSystemPage';
import { MorePage } from './pages/MorePage';
import type { Transaction, TransactionType } from './types/ledger';

function LockOverlay() {
  const { unlockWithPin, unlockWithBiometrics, data } = useLedger();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(false);

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{ background: 'var(--bg)' }}
    >
      <div className="ledger-card p-8 max-w-[380px] w-full text-center space-y-4">
        <div
          className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          <Lock size={22} />
        </div>
        <h1 className="text-[22px]">EXPENSA is locked</h1>
        <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
          Enter your PIN to unlock your workspace.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!unlockWithPin(pin)) setErr(true);
          }}
          className="space-y-3"
        >
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setErr(false);
            }}
            placeholder="Enter PIN"
            className="ledger-field text-center tracking-widest"
          />
          {err && (
            <p className="text-[12.5px]" style={{ color: 'var(--neg)' }}>
              Incorrect PIN
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Unlock
          </button>
        </form>

        {data.profile.biometricEnabled && (
          <button
            type="button"
            onClick={unlockWithBiometrics}
            className="ledger-btn-secondary w-full"
          >
            Unlock with biometrics / passkey
          </button>
        )}
      </div>
    </div>
  );
}

function LedgerWorkspace({ skipSplash = false }: { skipSplash?: boolean }) {
  const { sessionMode, route, setRoute, isLocked, authRestoring } = useLedger();
  const [splashDone, setSplashDone] = useState(skipSplash);
  const handleSplashComplete = useCallback(() => setSplashDone(true), []);

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txInitialType, setTxInitialType] = useState<TransactionType>('expense');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);

  // Page-specific "Add" modal triggers
  const [addWalletOpen, setAddWalletOpen] = useState(false);
  const [addBudgetOpen, setAddBudgetOpen] = useState(false);
  const [addGoalOpen, setAddGoalOpen] = useState(false);
  const [addAssetOpen, setAddAssetOpen] = useState(false);
  const [addInvestmentOpen, setAddInvestmentOpen] = useState(false);
  const [addSubscriptionOpen, setAddSubscriptionOpen] = useState(false);
  const [addBillOpen, setAddBillOpen] = useState(false);
  const [addReminderOpen, setAddReminderOpen] = useState(false);
  const [addLoanOpen, setAddLoanOpen] = useState(false);
  const [addCategoryOpen, setAddCategoryOpen] = useState(false);

  if (!splashDone) {
    return <StartupSplash authRestoring={authRestoring} onComplete={handleSplashComplete} />;
  }

  if (authRestoring) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-4"
        style={{ background: 'var(--bg)', color: 'var(--muted)' }}
      >
        Restoring your workspace…
      </div>
    );
  }

  if (sessionMode === 'unauthenticated') {
    return <AuthFlow />;
  }

  if (isLocked) {
    return <LockOverlay />;
  }

  const openQuickTx = (type: TransactionType) => {
    setEditingTx(null);
    setTxInitialType(type);
    setTxModalOpen(true);
  };

  const getPrimaryAction = (): { label: string; onClick: () => void } | null | undefined => {
    switch (route) {
      case 'wallets':
        return { label: 'Add wallet', onClick: () => setAddWalletOpen(true) };
      case 'budgets':
        return { label: 'Add budget', onClick: () => setAddBudgetOpen(true) };
      case 'goals':
        return { label: 'Add goal', onClick: () => setAddGoalOpen(true) };
      case 'net-worth':
        return { label: 'Add asset', onClick: () => setAddAssetOpen(true) };
      case 'investments':
        return { label: 'Add investment', onClick: () => setAddInvestmentOpen(true) };
      case 'subscriptions':
        return { label: 'Add subscription', onClick: () => setAddSubscriptionOpen(true) };
      case 'bills':
        return { label: 'Add bill', onClick: () => setAddBillOpen(true) };
      case 'reminders':
        return { label: 'Add reminder', onClick: () => setAddReminderOpen(true) };
      case 'loans':
        return { label: 'Add debt', onClick: () => setAddLoanOpen(true) };
      case 'categories':
        return { label: 'Add category', onClick: () => setAddCategoryOpen(true) };
      case 'insights':
      case 'settings':
      case 'design-system':
      case 'more':
        return null;
      default:
        return undefined; // defaults to "+ Add transaction"
    }
  };

  return (
    <AppShell
      onOpenNotifications={() => setNotifOpen(true)}
      onOpenAddTransaction={() => openQuickTx('expense')}
      primaryAction={getPrimaryAction()}
    >
      {route === 'overview' && (
        <OverviewPage
          onQuickTransaction={openQuickTx}
          onOpenAddWallet={() => {
            setRoute('wallets');
            setAddWalletOpen(true);
          }}
        />
      )}
      {route === 'transactions' && (
        <TransactionsPage
          onEditTransaction={(tx) => {
            setEditingTx(tx);
            setTxModalOpen(true);
          }}
        />
      )}
      {route === 'calendar' && <CalendarPage />}
      {route === 'statistics' && <StatisticsPage />}
      {route === 'wallets' && (
        <WalletsPage
          addWalletOpen={addWalletOpen}
          onOpenAddWallet={() => setAddWalletOpen(true)}
          onCloseAddWallet={() => setAddWalletOpen(false)}
        />
      )}
      {route === 'budgets' && (
        <BudgetsPage
          addOpen={addBudgetOpen}
          onOpenAdd={() => setAddBudgetOpen(true)}
          onCloseAdd={() => setAddBudgetOpen(false)}
        />
      )}
      {route === 'goals' && (
        <GoalsPage
          addOpen={addGoalOpen}
          onOpenAdd={() => setAddGoalOpen(true)}
          onCloseAdd={() => setAddGoalOpen(false)}
        />
      )}
      {route === 'net-worth' && (
        <NetWorthPage
          addOpen={addAssetOpen}
          onOpenAdd={() => setAddAssetOpen(true)}
          onCloseAdd={() => setAddAssetOpen(false)}
        />
      )}
      {route === 'investments' && (
        <InvestmentsPage
          addOpen={addInvestmentOpen}
          onOpenAdd={() => setAddInvestmentOpen(true)}
          onCloseAdd={() => setAddInvestmentOpen(false)}
        />
      )}
      {route === 'subscriptions' && (
        <SubscriptionsPage
          addOpen={addSubscriptionOpen}
          onOpenAdd={() => setAddSubscriptionOpen(true)}
          onCloseAdd={() => setAddSubscriptionOpen(false)}
        />
      )}
      {route === 'bills' && (
        <BillsPage
          addOpen={addBillOpen}
          onOpenAdd={() => setAddBillOpen(true)}
          onCloseAdd={() => setAddBillOpen(false)}
        />
      )}
      {route === 'reminders' && (
        <RemindersPage
          addOpen={addReminderOpen}
          onOpenAdd={() => setAddReminderOpen(true)}
          onCloseAdd={() => setAddReminderOpen(false)}
        />
      )}
      {route === 'loans' && (
        <LoansPage
          addOpen={addLoanOpen}
          onOpenAdd={() => setAddLoanOpen(true)}
          onCloseAdd={() => setAddLoanOpen(false)}
        />
      )}
      {route === 'categories' && (
        <CategoriesPage
          addOpen={addCategoryOpen}
          onOpenAdd={() => setAddCategoryOpen(true)}
          onCloseAdd={() => setAddCategoryOpen(false)}
        />
      )}
      {route === 'insights' && <AIInsightsPage />}
      {route === 'settings' && <SettingsPage />}
      {route === 'design-system' && <DesignSystemPage />}
      {route === 'more' && <MorePage />}

      <AddTransactionModal
        open={txModalOpen}
        onClose={() => {
          setTxModalOpen(false);
          setEditingTx(null);
        }}
        initialType={txInitialType}
        editing={editingTx}
      />

      <NotificationsModal open={notifOpen} onClose={() => setNotifOpen(false)} />
    </AppShell>
  );
}

export default function App({ skipSplash }: { skipSplash?: boolean } = {}) {
  return (
    <LedgerProvider>
      <LedgerWorkspace skipSplash={skipSplash} />
    </LedgerProvider>
  );
}
