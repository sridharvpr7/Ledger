import { useRef, useState } from 'react';
import { PrivateMediaImage } from '../components/ui/PrivateMediaImage';
import {
  Bell,
  Camera,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Instagram,
  Linkedin,
  MessageCircle,
  Loader2,
  LogOut,
  RotateCcw,
  Send,
  Shield,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { downloadTextFile, exportLedgerJSON, exportTransactionsCSV } from '../lib/backup';
import { getPushCapabilityStatus } from '../lib/pushNotifications';
import { parseTransactionImportFile, type TransactionImportPreview } from '../lib/transactionImport';
import { COMMON_TIMEZONES } from '../lib/reminders';
import { formatDateShort } from '../lib/format';
import {
  deleteUserMedia,
  fileToDataUrl,
  uploadUserMedia,
  validateMediaFile,
} from '../lib/mediaStorage';
import { SecurityModal } from '../components/modals/SecurityModal';
import { SyncRecoveryPanel } from '../components/settings/SyncRecoveryPanel';
import { getConfiguredMarketDataMode, getMarketDataProvider } from '../features/investments/services/marketProvider';
import type { AppRoute, CurrencyCode, Profile, ThemeMode, Transaction } from '../types/ledger';
import { Modal } from '../components/ui/Modal';
import { supabase } from '../lib/supabase';
import { clearUserLocalData } from '../lib/syncEngine';
import { syncProfilePatch } from '../lib/supabaseRepo';
import { removeAvatarForCurrentUser } from '../lib/avatarRemoval';

export function SettingsPage() {
  const {
    data,
    sessionMode,
    updateProfile,
    setRoute,
    importBackupJSON,
    importTransactions,
    addWallet,
    addCategory,
    resetDemoData,
    signOut,
    enablePushOnDevice,
    disablePushOnDevice,
    removePushSubscription,
    createTelegramLinkToken,
    testTelegramConnection,
    disconnectTelegram,
    updateTelegramPreferences,
    updateInvestmentTrackingSettings,
    showToast,
  } = useLedger();
  const invTracking = data.investmentTracking ?? {
    mutualFundsEnabled: true,
    nseEnabled: false,
    bseEnabled: false,
  };
  const marketMode = getConfiguredMarketDataMode();
  const marketProvider = getMarketDataProvider();
  const [securityOpen, setSecurityOpen] = useState(false);
  const [transactionImport, setTransactionImport] = useState<{ name: string; preview: TransactionImportPreview } | null>(null);
  const [transactionImportError, setTransactionImportError] = useState<string | null>(null);
  const [transactionImportEntitiesCreated, setTransactionImportEntitiesCreated] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<{ file: File; previewUrl: string } | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteAccountText, setDeleteAccountText] = useState('');
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgError, setTgError] = useState<string | null>(null);
  const [tgLinkInfo, setTgLinkInfo] = useState<{
    command: string;
    deepLink?: string;
    expiresAt: string;
  } | null>(null);
  const pushStatus = getPushCapabilityStatus();
  const botUsername = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined) || '';
  const tgConn = data.telegramConnection;
  const tgPrefs = data.telegramPreferences ?? {
    receiptEnabled: true,
    dailyReportEnabled: true,
    monthlyReportEnabled: true,
    budgetAlertsEnabled: true,
    transactionEditingEnabled: true,
  };

  const handleConnectTelegram = async () => {
    setTgBusy(true);
    setTgError(null);
    const res = await createTelegramLinkToken();
    setTgBusy(false);
    if (res.error) {
      setTgError(res.error);
      return;
    }
    if (res.command && res.expiresAt) {
      setTgLinkInfo({
        command: res.command,
        deepLink: res.deepLink,
        expiresAt: res.expiresAt,
      });
    }
  };

  const handleDisconnectTelegram = async () => {
    setTgBusy(true);
    setTgError(null);
    const res = await disconnectTelegram();
    setTgBusy(false);
    if (res.error) setTgError(res.error);
    setTgLinkInfo(null);
  };

  const handleTestTelegram = async () => {
    setTgBusy(true);
    setTgError(null);
    const res = await testTelegramConnection();
    setTgBusy(false);
    if (res.error) setTgError(res.error);
  };

  const handleSelectAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateMediaFile(file);
    if (err) {
      setAvatarError(err);
      return;
    }
    try {
      const previewUrl = await fileToDataUrl(file);
      setAvatarError(null);
      setAvatarPreview({ file, previewUrl });
    } catch {
      setAvatarError('Could not read the selected image.');
    }
  };

  const handleSaveAvatar = async () => {
    if (!avatarPreview || avatarBusy) return;
    if (sessionMode !== 'supabase' || !supabase) {
      setAvatarError('Sign in to a cloud account before uploading a profile picture.');
      return;
    }

    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const { data: authState, error: authError } = await supabase.auth.getUser();
      const authenticatedUserId = authState.user?.id;
      if (authError || !authenticatedUserId || authenticatedUserId !== data.profile.id) {
        setAvatarError('Your account is still switching. Please wait for your profile to finish loading, then try again.');
        return;
      }

      const oldUrl = data.profile.avatarUrl;
      const res = await uploadUserMedia({
        userId: authenticatedUserId,
        folder: 'avatars',
        entityId: authenticatedUserId,
        file: avatarPreview.file,
      });
      if (res.error || !res.url) {
        setAvatarError(
          res.cleanupError
            ? `${res.error || 'Could not upload profile picture.'} The uploaded file may remain in private Storage and needs cleanup.`
            : res.error || 'Could not upload profile picture.',
        );
        return;
      }

      const { data: confirmedAuthState, error: confirmError } = await supabase.auth.getUser();
      if (confirmError || confirmedAuthState.user?.id !== authenticatedUserId) {
        await deleteUserMedia(res.url);
        setAvatarError('Your account changed during upload. The photo was not attached to the current profile. Please retry after sign-in finishes.');
        return;
      }

      const profileSaved = await syncProfilePatch(
        authenticatedUserId,
        { avatarUrl: res.url },
        (message) => setAvatarError(`Could not save profile picture: ${message}`),
      );
      if (!profileSaved) {
        const cleanupSucceeded = await deleteUserMedia(res.url);
        setAvatarError(
          cleanupSucceeded
            ? 'Could not save the profile picture. The new upload was cleaned up; your previous picture is unchanged.'
            : 'Could not save the profile picture, and the new upload could not be cleaned up. Please contact support.',
        );
        return;
      }

      updateProfile({ avatarUrl: res.url }, { persist: false });
      if (oldUrl && oldUrl !== res.url) {
        const oldMediaDeleted = await deleteUserMedia(oldUrl);
        if (!oldMediaDeleted) {
          setAvatarPreview(null);
          showToast('Profile picture updated, but the previous image could not be cleaned up.', 'error');
          return;
        }
      }
      setAvatarPreview(null);
      showToast('Profile picture updated', 'success');
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Could not upload profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (avatarBusy) return;
    if (sessionMode !== 'supabase' || !supabase) {
      setAvatarError('Sign in to the same cloud account before removing its profile picture.');
      return;
    }

    const supabaseClient = supabase;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const result = await removeAvatarForCurrentUser({
        getAuthenticatedUser: () => supabaseClient.auth.getUser(),
        profileUserId: data.profile.id,
        avatarUrl: data.profile.avatarUrl,
        persistProfile: (patch) => syncProfilePatch(
          data.profile.id,
          patch,
          (message) => setAvatarError(`Could not update profile picture: ${message}`),
        ),
        updateProfile: (patch) => updateProfile(patch, { persist: false }),
        deleteMedia: deleteUserMedia,
      });
      if (result === 'account-mismatch') {
        setAvatarError('Your account is still switching. The profile picture was not changed. Please wait for your profile to finish loading, then retry.');
        return;
      }
      if (result === 'no-avatar') return;
      if (result === 'profile-error') {
        setAvatarError('Could not save the profile change. Your existing profile picture was kept; please retry.');
        return;
      }
      if (result === 'storage-error') {
        setAvatarPreview(null);
        showToast('Profile picture removed, but its old Storage object could not be cleaned up.', 'error');
        return;
      }
      setAvatarPreview(null);
      showToast('Profile picture removed', 'info');
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Could not remove profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteAccountBusy || deleteAccountText !== 'DELETE' || sessionMode !== 'supabase' || !supabase) return;
    setDeleteAccountBusy(true);
    setDeleteAccountError(null);
    try {
      const { data: result, error } = await supabase.functions.invoke('delete-account', { body: {} });
      if (error || result?.deleted !== true) {
        setDeleteAccountError(error?.message ?? result?.error ?? 'Account deletion could not be confirmed.');
        return;
      }

      let localCleanupFailed = false;
      try {
        clearUserLocalData(data.profile.id);
      } catch {
        localCleanupFailed = true;
      }
      setDeleteAccountOpen(false);
      await signOut();

      if (result.storageCleanupPending) {
        showToast(
          'Account deleted. Some private image files could not be removed yet and require administrator cleanup.',
          'error',
        );
      } else if (localCleanupFailed) {
        showToast('Account deleted. Clear this browser’s site data to remove its remaining local cache.', 'error');
      } else {
        showToast('Account and cloud data deleted.', 'success');
      }
    } catch (err) {
      setDeleteAccountError(err instanceof Error ? err.message : 'Account deletion could not be completed. Please retry.');
    } finally {
      setDeleteAccountBusy(false);
    }
  };

  const handleTransactionImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setTransactionImport(null);
    setTransactionImportEntitiesCreated(false);
    setTransactionImportError(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setTransactionImportError('Choose a transaction file smaller than 5 MB.');
      return;
    }
    try {
      const preview = parseTransactionImportFile(await file.text(), file.name);
      setTransactionImport({ name: file.name, preview });
    } catch (error) {
      setTransactionImportError(error instanceof Error ? error.message : 'Could not read the selected file.');
    }
  };

  const confirmTransactionImport = () => {
    if (!transactionImport) return;
    const missingWallets = [...new Map(transactionImport.preview.rows
      .filter(row => !data.wallets.some(wallet => wallet.name.trim().toLowerCase() === row.wallet.trim().toLowerCase()))
      .map(row => [row.wallet.trim().toLowerCase(), row.wallet.trim()])).values()];
    const missingCategories = [...new Map<string, { name: string; type: 'income' | 'expense' }>(transactionImport.preview.rows
      .filter(row => row.category.trim() && !data.categories.some(category =>
        category.name.trim().toLowerCase() === row.category.trim().toLowerCase() && category.type === row.type))
      .map(row => [`${row.type}|${row.category.trim().toLowerCase()}`, { name: row.category.trim(), type: row.type }] as const)).values()];

    // Entity creation is a separate confirmed step so the next render can resolve the
    // generated IDs before the transaction batch is validated and committed.
    if (missingWallets.length || missingCategories.length) {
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
      setTransactionImportEntitiesCreated(true);
      setTransactionImportError(null);
      return;
    }

    const items: Array<Omit<Transaction, 'id'>> = transactionImport.preview.rows.map(row => {
      const wallet = data.wallets.find(item => item.name.trim().toLowerCase() === row.wallet.trim().toLowerCase())!;
      const category = data.categories.find(item => item.name.trim().toLowerCase() === row.category.trim().toLowerCase()
        && item.type === row.type);
      return {
        type: row.type,
        amount: row.amount,
        description: row.description,
        walletId: wallet.id,
        categoryId: category?.id,
        occurredAt: new Date(`${row.date}T12:00:00.000Z`).toISOString(),
      };
    });
    const result = importTransactions(items);
    if (result.error) {
      setTransactionImportError(result.error);
      return;
    }
    setTransactionImport(null);
    setTransactionImportEntitiesCreated(false);
    setTransactionImportError(null);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    importBackupJSON(text);
    e.target.value = '';
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Column */}
      <div className="lg:col-span-6 space-y-5">
        <SyncRecoveryPanel />
        <section className="ledger-card p-5 space-y-4">
          <input
            id="avatar-upload-input"
            ref={avatarInputRef}
            type="file"
            accept="image/jpeg,image/jpg,image/png,image/webp"
            className="sr-only"
            aria-label="Upload profile picture"
            tabIndex={-1}
            onChange={(e) => void handleSelectAvatar(e)}
          />
          <div className="flex items-center gap-3.5 pb-3 border-b" style={{ borderColor: 'var(--edge)' }}>
            <div
              className="w-14 h-14 rounded-full flex items-center justify-center text-white font-semibold overflow-hidden shrink-0"
              style={{ background: 'var(--accent-solid)' }}
            >
              {avatarPreview?.previewUrl || data.profile.avatarUrl ? (
                <PrivateMediaImage
                  src={avatarPreview?.previewUrl ?? data.profile.avatarUrl ?? undefined}
                  alt={data.profile.fullName}
                  className="w-full h-full object-cover"
                  fallback={<span>{data.profile.fullName.charAt(0).toUpperCase()}</span>}
                />
              ) : (
                data.profile.fullName.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold truncate">{data.profile.fullName}</div>
              <div className="text-[12.5px] truncate" style={{ color: 'var(--muted)' }}>
                {data.profile.accountLabel} · {data.profile.email}
              </div>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <span
                  className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                  style={{
                    background:
                      data.profile.authProvider === 'google'
                        ? 'var(--pos-soft)'
                        : 'var(--field)',
                    color:
                      data.profile.authProvider === 'google'
                        ? 'var(--pos)'
                        : 'var(--muted)',
                  }}
                >
                  {data.profile.authProvider === 'google'
                    ? 'Google account connected'
                    : sessionMode === 'supabase'
                      ? 'Email account (cloud sync)'
                      : 'Local / Demo workspace'}
                </span>
                <button
                  type="button"
                  aria-controls="avatar-upload-input"
                  disabled={avatarBusy}
                  onClick={() => avatarInputRef.current?.click()}
                  className="ledger-btn-secondary min-h-[30px] text-[11.5px] px-2.5 gap-1"
                >
                  <Camera size={12} />
                  <span>{data.profile.avatarUrl ? 'Change photo' : 'Upload photo'}</span>
                </button>
                {data.profile.avatarUrl && !avatarPreview && (
                  <button
                    type="button"
                    disabled={avatarBusy}
                    onClick={() => void handleRemoveAvatar()}
                    className="ledger-btn-secondary min-h-[30px] text-[11.5px] px-2.5 gap-1"
                    style={{ color: 'var(--neg)' }}
                  >
                    <X size={12} /> Remove
                  </button>
                )}
              </div>
              {avatarPreview && (
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={avatarBusy}
                    onClick={() => void handleSaveAvatar()}
                    className="ledger-btn-primary min-h-[30px] text-[12px] px-3 gap-1.5"
                  >
                    {avatarBusy && <Loader2 size={12} className="animate-spin" />}
                    <span>{avatarBusy ? 'Saving...' : 'Save photo'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={avatarBusy}
                    onClick={() => setAvatarPreview(null)}
                    className="ledger-btn-secondary min-h-[30px] text-[12px] px-3"
                  >
                    Cancel
                  </button>
                </div>
              )}
              {avatarError && (
                <p role="alert" className="text-[12px] mt-1.5" style={{ color: 'var(--neg)' }}>
                  {avatarError}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRoute('design-system')}
            className="w-full justify-between py-2 text-[14px]"
            style={{ color: 'var(--text)' }}
          >
            <span>Design system</span>
            <ChevronRight size={16} style={{ color: 'var(--muted)' }} />
          </button>

          <button
            type="button"
            onClick={signOut}
            className="w-full justify-between py-2 text-[14px]"
            style={{ color: 'var(--neg)' }}
          >
            <span className="inline-flex items-center gap-2">
              <LogOut size={15} /> Sign out / Switch account
            </span>
            <ChevronRight size={16} />
          </button>
        </section>

        <section className="ledger-card p-5 space-y-3.5">
          <h2>Notifications &amp; Reminders</h2>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={data.profile.remindersEnabled}
              onChange={(e) => updateProfile({ remindersEnabled: e.target.checked })}
              className="w-4 h-4 accent-[#6447dc]"
            />
            <span className="text-[14px]">Enable scheduled reminders</span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={data.profile.budgetWarnings}
              onChange={(e) => updateProfile({ budgetWarnings: e.target.checked })}
              className="w-4 h-4 accent-[#6447dc]"
            />
            <span className="text-[14px]">Budget warnings</span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={data.profile.billReminders}
              onChange={(e) => updateProfile({ billReminders: e.target.checked })}
              className="w-4 h-4 accent-[#6447dc]"
            />
            <span className="text-[14px]">Bill reminders</span>
          </label>

          <div className="flex items-center justify-between gap-4 pt-1">
            <span className="text-[14px]">Notification sound</span>
            <select
              aria-label="Notification sound"
              value={data.profile.reminderSound}
              onChange={(e) =>
                updateProfile({ reminderSound: e.target.value as Profile['reminderSound'] })
              }
              className="ledger-field w-[180px]"
            >
              <option value="default">Default</option>
              <option value="chime">Chime</option>
              <option value="silent">Silent</option>
            </select>
          </div>

          <div className="pt-2 border-t space-y-2.5" style={{ borderColor: 'var(--edge)' }}>
            <div className="flex items-center justify-between gap-2">
              <div className="text-[13px] font-medium inline-flex items-center gap-2">
                <Bell size={15} style={{ color: 'var(--accent)' }} />
                <span>Push permission:</span>
              </div>
              <span className="text-[12px] capitalize" style={{ color: 'var(--muted)' }}>
                {pushStatus.replace('_', ' ')}
              </span>
            </div>

            {data.profile.pushNotificationsEnabled ? (
              <button
                type="button"
                onClick={() => void disablePushOnDevice()}
                className="ledger-btn-secondary w-full text-[13px]"
              >
                Disable push on this device
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void enablePushOnDevice()}
                className="ledger-btn-secondary w-full text-[13px]"
              >
                Enable push notifications on this device
              </button>
            )}

            {data.pushSubscriptions.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                  Registered devices ({data.pushSubscriptions.length})
                </div>
                {data.pushSubscriptions.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[12.5px]"
                    style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Smartphone size={14} style={{ color: 'var(--accent)' }} />
                      <span className="truncate">{sub.deviceLabel}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removePushSubscription(sub.id)}
                      aria-label={`Remove ${sub.deviceLabel}`}
                      className="w-7 h-7 min-h-0 rounded-lg"
                      style={{ color: 'var(--neg)' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setRoute('reminders')}
              className="w-full justify-between py-2 text-[13.5px]"
              style={{ color: 'var(--accent)' }}
            >
              <span>Manage reminders &amp; history</span>
              <ChevronRight size={15} />
            </button>
          </div>
        </section>

        {/* Telegram Assistant */}
        <section className="ledger-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Send size={17} style={{ color: 'var(--accent)' }} />
              <h2>Telegram Assistant</h2>
            </div>
            <span
              className="text-[11.5px] px-2.5 py-0.5 rounded-full font-medium"
              style={{
                background: tgConn?.isActive ? 'var(--pos-soft)' : 'var(--field)',
                color: tgConn?.isActive ? 'var(--pos)' : 'var(--muted)',
              }}
            >
              {tgConn?.isActive ? 'Connected' : 'Not connected'}
            </span>
          </div>

          {tgConn?.isActive ? (
            <div
              className="p-3.5 rounded-xl space-y-1 text-[13px]"
              style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
            >
              <div className="font-medium">
                {tgConn.telegramUsername
                  ? `@${tgConn.telegramUsername}`
                  : tgConn.telegramFirstName || `Telegram ID ${tgConn.telegramUserId}`}
              </div>
              <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                Connected {formatDateShort(tgConn.connectedAt)}
                {tgConn.lastInteractionAt
                  ? ` · Last interaction ${formatDateShort(tgConn.lastInteractionAt)}`
                  : ''}
              </div>
            </div>
          ) : (
            <p className="text-[12.5px]" style={{ color: 'var(--muted)' }}>
              Link your Telegram account to scan receipt photos with AI, get daily/monthly reports, and manage expenses from chat.
            </p>
          )}

          {tgLinkInfo && !tgConn?.isActive && (
            <div
              className="p-3.5 rounded-xl space-y-2.5 text-[12.5px]"
              style={{ background: 'var(--accent-soft)', border: '1px solid rgba(167,145,255,0.3)' }}
            >
              <div className="font-medium">Single-use linking code (expires in 10 minutes)</div>
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg font-mono text-[12px]" style={{ background: 'var(--field)' }}>
                <span className="truncate">{tgLinkInfo.command}</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(tgLinkInfo.command);
                    showToast('Linking command copied', 'info');
                  }}
                  aria-label="Copy linking command"
                  className="w-7 h-7 min-h-0 rounded-md shrink-0"
                >
                  <Copy size={13} />
                </button>
              </div>
              {tgLinkInfo.deepLink && (
                <a
                  href={tgLinkInfo.deepLink}
                  target="_blank"
                  rel="noreferrer"
                  className="ledger-btn-primary w-full text-[13px] min-h-[40px] inline-flex items-center justify-center gap-2"
                >
                  <ExternalLink size={14} /> Open in Telegram
                </a>
              )}
            </div>
          )}

          {tgError && (
            <p className="text-[12.5px]" style={{ color: 'var(--neg)' }}>
              {tgError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {!tgConn?.isActive ? (
              <button
                type="button"
                disabled={tgBusy}
                onClick={() => void handleConnectTelegram()}
                className="ledger-btn-primary w-full"
              >
                {tgBusy ? 'Generating…' : 'Connect Telegram'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={() => void handleTestTelegram()}
                  className="ledger-btn-secondary w-full"
                >
                  Test connection
                </button>
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={() => void handleDisconnectTelegram()}
                  className="ledger-btn-secondary w-full"
                  style={{ color: 'var(--neg)' }}
                >
                  Disconnect Telegram
                </button>
              </>
            )}

            {botUsername && !botUsername.includes('your_expensa_bot') && (
              <a
                href={`https://t.me/${botUsername}`}
                target="_blank"
                rel="noreferrer"
                className="ledger-btn-secondary w-full min-h-[44px] inline-flex items-center justify-center gap-2"
              >
                <ExternalLink size={14} /> Open Telegram Bot
              </a>
            )}
          </div>

          <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--edge)' }}>
            <div className="text-[12px] font-medium" style={{ color: 'var(--muted)' }}>
              Assistant features
            </div>
            {(
              [
                { key: 'receiptEnabled', label: 'Receipt AI analysis' },
                { key: 'dailyReportEnabled', label: 'Daily reports' },
                { key: 'monthlyReportEnabled', label: 'Monthly reports' },
                { key: 'budgetAlertsEnabled', label: 'Budget alerts' },
                { key: 'transactionEditingEnabled', label: 'Transaction editing through Telegram' },
              ] as const
            ).map((item) => (
              <label key={item.key} className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tgPrefs[item.key]}
                  onChange={(e) => updateTelegramPreferences({ [item.key]: e.target.checked })}
                  className="w-4 h-4 accent-[#6447dc]"
                />
                <span className="text-[13.5px]">{item.label}</span>
              </label>
            ))}

            <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--edge)' }}>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[13.5px] font-medium">Transaction Confirmation</span>
                <input
                  type="checkbox"
                  aria-label="Transaction Confirmation"
                  checked={tgPrefs.transactionConfirmationEnabled ?? true}
                  onChange={(e) =>
                    updateTelegramPreferences({ transactionConfirmationEnabled: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#6447dc]"
                />
              </label>
              <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
                {(tgPrefs.transactionConfirmationEnabled ?? true)
                  ? 'Ask for confirmation before saving Telegram transactions.'
                  : 'Save Telegram transactions immediately with a 30-second Undo option.'}
              </p>
            </div>
          </div>
        </section>

        <section className="ledger-card p-5">
          <h2 className="mb-3">Management</h2>
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {(
              [
                { label: 'Wallets', route: 'wallets' },
                { label: 'Budgets', route: 'budgets' },
                { label: 'Goals', route: 'goals' },
                { label: 'Loans & debts', route: 'loans' },
                { label: 'Categories', route: 'categories' },
              ] as { label: string; route: AppRoute }[]
            ).map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => setRoute(item.route)}
                className="w-full justify-between py-3 text-[14px]"
                style={{ color: 'var(--text)' }}
              >
                <span>{item.label}</span>
                <ChevronRight size={16} style={{ color: 'var(--muted)' }} />
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Right Column */}
      <div className="lg:col-span-6 space-y-5">
        <section className="ledger-card p-5 space-y-4">
          <h2>Preferences</h2>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[14px]">Appearance</span>
            <select
              aria-label="Appearance"
              value={data.profile.appearance}
              onChange={(e) => updateProfile({ appearance: e.target.value as ThemeMode })}
              className="ledger-field w-[180px]"
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[14px]">Currency</span>
            <select
              aria-label="Currency"
              value={data.profile.currency}
              onChange={(e) => updateProfile({ currency: e.target.value as CurrencyCode })}
              className="ledger-field w-[180px]"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[14px]">First day of week</span>
            <select
              aria-label="First day of week"
              value={data.profile.firstDayOfWeek}
              onChange={(e) =>
                updateProfile({ firstDayOfWeek: e.target.value as 'sunday' | 'monday' })
              }
              className="ledger-field w-[180px]"
            >
              <option value="sunday">Sunday</option>
              <option value="monday">Monday</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[14px]">Startup screen</span>
            <select
              aria-label="Startup screen"
              value={data.profile.startupScreen}
              onChange={(e) => updateProfile({ startupScreen: e.target.value as AppRoute })}
              className="ledger-field w-[180px]"
            >
              <option value="overview">Overview</option>
              <option value="transactions">Transactions</option>
              <option value="statistics">Statistics</option>
              <option value="wallets">Wallets</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[14px]">Language</span>
            <select
              aria-label="Language"
              value={data.profile.language}
              onChange={(e) => updateProfile({ language: e.target.value })}
              className="ledger-field w-[180px]"
            >
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[14px]">Timezone</span>
            <select
              aria-label="Timezone"
              value={data.profile.timezone || 'Asia/Kolkata'}
              onChange={(e) => updateProfile({ timezone: e.target.value })}
              className="ledger-field w-[180px]"
            >
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="ledger-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2>Investments · Market tracking</h2>
              <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
                Independent ON/OFF controls for AMFI mutual funds and NSE/BSE equities.
              </p>
            </div>
            <span
              className="text-[11px] font-medium px-2.5 py-1 rounded-full shrink-0"
              style={{
                background: marketProvider.isConfigured ? 'var(--pos-soft)' : 'var(--field)',
                color: marketProvider.isConfigured ? 'var(--pos)' : 'var(--muted)',
              }}
            >
              {marketMode === 'delayed'
                ? '15-minute delayed'
                : marketMode === 'live'
                  ? 'Live'
                  : marketMode === 'eod'
                    ? 'End of day'
                    : 'Not configured'}
            </span>
          </div>

          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-[14px] font-medium">Mutual Fund Tracking</div>
              <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                Data source: Official AMFI NAV (works independently of stock exchanges)
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Mutual Fund Tracking"
              checked={invTracking.mutualFundsEnabled}
              onChange={(e) =>
                updateInvestmentTrackingSettings({ mutualFundsEnabled: e.target.checked })
              }
              className="w-4 h-4 mt-1 accent-[#6447dc]"
            />
          </label>

          <fieldset className="space-y-2">
            <legend className="text-[14px] font-medium">Show market chart on dashboard</legend>
            <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Turn this off to hide the entire Indian markets chart section.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 rounded-xl p-3 cursor-pointer" style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}>
                <input type="radio" name="market-chart-visibility" aria-label="Market chart ON" checked={invTracking.tradingViewEnabled !== false} onChange={() => updateInvestmentTrackingSettings({ tradingViewEnabled: true })} className="accent-[#6447dc]" />
                <span className="text-[13px] font-medium">ON</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl p-3 cursor-pointer" style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}>
                <input type="radio" name="market-chart-visibility" aria-label="Market chart OFF" checked={invTracking.tradingViewEnabled === false} onChange={() => updateInvestmentTrackingSettings({ tradingViewEnabled: false })} className="accent-[#6447dc]" />
                <span className="text-[13px] font-medium">OFF</span>
              </label>
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-[14px] font-medium">Chart data source</legend>
            <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Left = API data · Right = embedded iframe chart.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 rounded-xl p-3 cursor-pointer" style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}>
                <input type="radio" name="market-chart-source" aria-label="API chart source" checked={invTracking.marketApiEnabled === true} onChange={() => updateInvestmentTrackingSettings({ marketApiEnabled: true })} className="accent-[#6447dc]" />
                <span className="text-[13px] font-medium">API</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl p-3 cursor-pointer" style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}>
                <input type="radio" name="market-chart-source" aria-label="Iframe chart source" checked={invTracking.marketApiEnabled !== true} onChange={() => updateInvestmentTrackingSettings({ marketApiEnabled: false })} className="accent-[#6447dc]" />
                <span className="text-[13px] font-medium">Iframe</span>
              </label>
            </div>
            {invTracking.marketApiEnabled && (
              <div className="rounded-xl p-3 text-[12px]" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}>
                API chart selected. A verified market-data API feed and its licensing are not configured yet, so Expensa will not display fabricated prices or chart data.
              </div>
            )}
          </fieldset>

          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-[14px] font-medium">NSE Stock Tracking</div>
              <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                Data source: TrueData (only when authorized and configured)
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="NSE Stock Tracking"
              checked={invTracking.nseEnabled}
              onChange={(e) =>
                updateInvestmentTrackingSettings({ nseEnabled: e.target.checked })
              }
              className="w-4 h-4 mt-1 accent-[#6447dc]"
            />
          </label>

          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-[14px] font-medium">BSE Stock Tracking</div>
              <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
                Data source: TrueData (only when authorized and configured)
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="BSE Stock Tracking"
              checked={invTracking.bseEnabled}
              onChange={(e) =>
                updateInvestmentTrackingSettings({ bseEnabled: e.target.checked })
              }
              className="w-4 h-4 mt-1 accent-[#6447dc]"
            />
          </label>

          {(invTracking.nseEnabled || invTracking.bseEnabled) && !marketProvider.isConfigured && (
            <div
              className="rounded-xl p-3 text-[12px]"
              style={{
                background: 'var(--warn-soft)',
                color: 'var(--warn)',
              }}
            >
              Market data provider is not configured or licensed. Live/delayed NSE/BSE quotes will remain unavailable until TrueData API access and licensing are enabled on the backend.
            </div>
          )}
        </section>

        <section className="ledger-card p-5 space-y-3">
          <h2>Data &amp; privacy</h2>

          <button
            type="button"
            onClick={() => {
              downloadTextFile('ledger-backup.json', exportLedgerJSON(data), 'application/json');
              showToast('JSON backup exported', 'success');
            }}
            className="w-full justify-between py-2 text-[14px]"
            style={{ color: 'var(--text)' }}
          >
            <span className="inline-flex items-center gap-2">
              <Download size={15} /> Export backup (JSON)
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              downloadTextFile('ledger-transactions.csv', exportTransactionsCSV(data), 'text/csv');
              showToast('Transactions CSV exported', 'success');
            }}
            className="w-full justify-between py-2 text-[14px]"
            style={{ color: 'var(--text)' }}
          >
            <span className="inline-flex items-center gap-2">
              <Download size={15} /> Export transactions (CSV)
            </span>
          </button>

          <div>
            <label className="block text-[12.5px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Import backup (JSON)
            </label>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="ledger-field py-2.5 text-[13px]"
            />
          </div>

          <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--edge)' }}>
            <label className="block text-[12.5px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Import transactions (CSV / JSON)
            </label>
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={handleTransactionImportFile}
              className="ledger-field py-2.5 text-[13px]"
              aria-label="Choose transaction CSV or JSON file"
            />
            <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
              CSV columns: date, description, amount, type, category, wallet. JSON must use the Expensa transaction import format. Maximum file size: 5 MB.
            </p>
            {transactionImport && (
              <div className="rounded-xl p-3 space-y-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--edge)' }}>
                <p className="text-[13px] font-semibold">{transactionImport.name}</p>
                <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
                  {transactionImport.preview.rows.length} valid transaction(s) found. {transactionImport.preview.errors.length} row error(s). {transactionImportEntitiesCreated ? 'Missing wallets and categories created. Review and confirm once more to import.' : ''}
                </p>
                {transactionImport.preview.errors.slice(0, 5).map((error, index) => (
                  <p key={index} className="text-[11px] text-red-400">{error}</p>
                ))}
                <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
                  Missing wallets and categories are created automatically in a separate confirmation step. New wallets start with a zero balance and type Other; new categories use the transaction type from the file. If any duplicate is detected, the entire import is rejected so no partial batch is saved.
                </p>
                <button type="button" disabled={!transactionImport.preview.rows.length}
                  onClick={confirmTransactionImport}
                  className="w-full py-2.5 rounded-lg text-[13px] font-semibold disabled:opacity-40"
                  style={{ background: 'var(--accent)', color: '#fff' }}>
                  {transactionImportEntitiesCreated ? 'Continue import' : `Review and import ${transactionImport.preview.rows.length} transaction(s)`}
                </button>
              </div>
            )}
            {transactionImportError && <p role="alert" className="text-[12px] text-red-400">{transactionImportError}</p>}
          </div>

          <button
            type="button"
            onClick={() => setSecurityOpen(true)}
            className="w-full justify-between py-2 text-[14px]"
            style={{ color: 'var(--text)' }}
          >
            <span className="inline-flex items-center gap-2">
              <Shield size={15} /> Security
            </span>
            <ChevronRight size={16} style={{ color: 'var(--muted)' }} />
          </button>

          <button
            type="button"
            onClick={resetDemoData}
            className="w-full justify-between py-2 text-[14px]"
            style={{ color: 'var(--muted)' }}
          >
            <span className="inline-flex items-center gap-2">
              <RotateCcw size={15} /> Reset demo data
            </span>
          </button>

          {sessionMode === 'supabase' && (
            <button
              type="button"
              onClick={() => {
                setDeleteAccountText('');
                setDeleteAccountError(null);
                setDeleteAccountOpen(true);
              }}
              className="w-full justify-between py-2 text-[14px]"
              style={{ color: 'var(--neg)' }}
            >
              <span className="inline-flex items-center gap-2"><Trash2 size={15} /> Delete account and cloud data</span>
              <ChevronRight size={16} />
            </button>
          )}

          <div className="pt-2 border-t text-[12px]" style={{ borderColor: 'var(--edge)', color: 'var(--muted)' }}>
            LEDGER v1.0.0 · Personal Finance Management
          </div>
        </section>
      </div>

      <section className="ledger-card p-5 space-y-4">
        <div>
          <h2>Developer</h2>
          <p className="text-[12px] mt-1" style={{ color: 'var(--muted)' }}>
            Connect with the developer and explore more work.
          </p>
        </div>
        <div className="space-y-2.5">
          <a href="https://sridhar-vpr-portfolio.onrender.com" target="_blank" rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-xl p-3"
            style={{ background: 'var(--field)', color: 'var(--text)', border: '1px solid var(--edge)' }}>
            <span className="inline-flex items-center gap-3"><Globe size={17} style={{ color: 'var(--accent)' }} /> Portfolio</span>
            <ExternalLink size={15} style={{ color: 'var(--muted)' }} />
          </a>
          <a href="https://www.instagram.com/er.sridhar._vpr/" target="_blank" rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-xl p-3"
            style={{ background: 'var(--field)', color: 'var(--text)', border: '1px solid var(--edge)' }}>
            <span className="inline-flex items-center gap-3"><Instagram size={17} style={{ color: 'var(--accent)' }} /> Instagram · @er.sridhar._vpr</span>
            <ExternalLink size={15} style={{ color: 'var(--muted)' }} />
          </a>
          <a href="https://wa.me/916385475419" target="_blank" rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-xl p-3"
            style={{ background: 'var(--field)', color: 'var(--text)', border: '1px solid var(--edge)' }}>
            <span className="inline-flex items-center gap-3"><MessageCircle size={17} style={{ color: 'var(--accent)' }} /> WhatsApp · +91 63854 75419</span>
            <ExternalLink size={15} style={{ color: 'var(--muted)' }} />
          </a>
          <a href="https://www.linkedin.com/in/sridhar-manivannan-468ba035b" target="_blank" rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-xl p-3"
            style={{ background: 'var(--field)', color: 'var(--text)', border: '1px solid var(--edge)' }}>
            <span className="inline-flex items-center gap-3"><Linkedin size={17} style={{ color: 'var(--accent)' }} /> LinkedIn · er.sridhar._vpr</span>
            <ExternalLink size={15} style={{ color: 'var(--muted)' }} />
          </a>
        </div>
      </section>

      <SecurityModal open={securityOpen} onClose={() => setSecurityOpen(false)} />
      <Modal
        open={deleteAccountOpen}
        onClose={() => { if (!deleteAccountBusy) setDeleteAccountOpen(false); }}
        title="Delete your Expensa account?"
        subtitle="This permanently deletes your cloud account and associated financial records. Export anything you need first."
      >
        <div className="space-y-4">
          <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
            Pending offline changes and this device’s cached account data will also be removed. This action cannot be undone.
          </p>
          <label className="block text-[13px]">
            Type DELETE to confirm
            <input
              autoComplete="off"
              value={deleteAccountText}
              onChange={(event) => setDeleteAccountText(event.target.value)}
              className="ledger-field mt-2"
              disabled={deleteAccountBusy}
            />
          </label>
          {deleteAccountError && <p role="alert" className="text-[13px]" style={{ color: 'var(--neg)' }}>{deleteAccountError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="ledger-btn-secondary" disabled={deleteAccountBusy} onClick={() => setDeleteAccountOpen(false)}>Cancel</button>
            <button
              type="button"
              className="ledger-btn-primary"
              style={{ background: 'var(--neg)' }}
              disabled={deleteAccountBusy || deleteAccountText !== 'DELETE'}
              onClick={() => void handleDeleteAccount()}
            >
              {deleteAccountBusy && <Loader2 size={14} className="animate-spin" />}
              {deleteAccountBusy ? 'Deleting…' : 'Delete account'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}