import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileImage,
  Loader2,
  RotateCw,
  Sparkles,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { useLedger } from '../../store/LedgerContext';
import {
  analyzeReceiptWithBackend,
  captureReceiptWithCapacitor,
  confirmReceiptWithBackend,
  fileToDataUrl,
  findPossibleDuplicateTransaction,
  isCapacitorNative,
  loadOfflineReceiptDrafts,
  receiptScanFromExtraction,
  removeOfflineReceiptDraft,
  rotateImageDataUrl,
  saveOfflineReceiptDraft,
  validateReceiptFile,
} from '../../lib/receiptScanner';
import { newUuid } from '../../lib/supabaseRepo';
import type { ExtractedReceiptData } from '../../types/ledger';

export function ReceiptScannerPanel({
  onSaved,
  onCancel,
}: {
  onSaved: () => void;
  onCancel: () => void;
}) {
  const {
    data,
    sessionMode,
    isOnline,
    addTransaction,
    addReceiptScan,
    updateReceiptScanStatus,
    showToast,
  } = useLedger();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [processing, setProcessing] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [pendingReceiptId, setPendingReceiptId] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `web-${newUuid()}`);
  const [extracted, setExtracted] = useState<ExtractedReceiptData | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState(false);

  // Editable review fields
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [categoryId, setCategoryId] = useState('');
  const [walletId, setWalletId] = useState(data.wallets[0]?.id ?? '');
  const [memo, setMemo] = useState('');

  const [offlineDrafts, setOfflineDrafts] = useState(() =>
    loadOfflineReceiptDrafts(data.profile.id),
  );

  const expenseCategories = data.categories.filter((c) => c.type === 'expense');
  const source: 'web' | 'android' = isCapacitorNative() ? 'android' : 'web';

  const populateReview = (ext: ExtractedReceiptData) => {
    setExtracted(ext);
    setMerchant(ext.merchant ?? '');
    setAmount(ext.amount !== null ? String(ext.amount) : '');
    setDate(ext.date ?? new Date().toISOString().slice(0, 10));
    const matchedCat =
      (ext.categoryId ? expenseCategories.find((c) => c.id === ext.categoryId) : undefined) ??
      expenseCategories.find(
        (c) =>
          ext.suggestedCategory &&
          c.name.toLowerCase().includes(ext.suggestedCategory.toLowerCase()),
      );
    setCategoryId(matchedCat?.id ?? ext.categoryId ?? expenseCategories[0]?.id ?? '');
    setMemo(ext.paymentMethod ? `Paid via ${ext.paymentMethod}` : ext.notes ?? '');

    const localDup = findPossibleDuplicateTransaction(
      data.transactions,
      ext.amount,
      ext.date,
    );
    if (localDup) setDuplicateWarning(true);
    setEditMode(ext.uncertainFields.length > 0);
  };

  const handleImageSelected = async (dataUrl: string, mime: string) => {
    setError(null);
    setDuplicateWarning(false);
    setPreviewUrl(dataUrl);
    setMimeType(mime);
    const key = `${source}-${newUuid()}`;
    setIdempotencyKey(key);

    if (!isOnline) {
      saveOfflineReceiptDraft(data.profile.id, {
        id: newUuid(),
        idempotencyKey: key,
        source,
        mimeType: mime,
        imageDataUrl: dataUrl,
        createdAt: new Date().toISOString(),
        status: 'offline_draft',
      });
      setOfflineDrafts(loadOfflineReceiptDrafts(data.profile.id));
      showToast('Offline — receipt draft saved for processing when online', 'info');
      return;
    }

    setProcessing(true);
    setProgressLabel('Uploading and analyzing receipt with AI…');
    const res = await analyzeReceiptWithBackend({
      imageDataUrl: dataUrl,
      mimeType: mime,
      source,
      idempotencyKey: key,
    });
    setProcessing(false);
    setProgressLabel('');

    if (res.error || !res.extracted) {
      setError(res.error || 'Could not extract receipt details.');
      return;
    }

    setPendingReceiptId(res.pendingReceiptId ?? null);
    if (res.possibleDuplicate) setDuplicateWarning(true);
    populateReview(res.extracted);

    addReceiptScan(
      receiptScanFromExtraction({
        id: res.pendingReceiptId ?? newUuid(),
        source,
        status: 'pending',
        extracted: res.extracted,
        idempotencyKey: key,
        thumbnailDataUrl: dataUrl,
        expiresAt: res.expiresAt,
      }),
    );
  };

  const handleFile = async (file: File) => {
    const validationErr = validateReceiptFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    const dataUrl = await fileToDataUrl(file);
    await handleImageSelected(dataUrl, file.type || 'image/jpeg');
  };

  const handleNativeCapture = async (mode: 'camera' | 'gallery') => {
    if (isCapacitorNative()) {
      const res = await captureReceiptWithCapacitor(mode);
      if (res.dataUrl && res.mimeType) {
        await handleImageSelected(res.dataUrl, res.mimeType);
        return;
      }
      if (res.error) setError(res.error);
    }
    if (mode === 'camera') cameraInputRef.current?.click();
    else fileInputRef.current?.click();
  };

  const handleRotate = async () => {
    if (!previewUrl) return;
    const rotated = await rotateImageDataUrl(previewUrl, 90);
    setPreviewUrl(rotated);
  };

  const handleConfirmSave = async () => {
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setError('Enter a valid amount greater than zero.');
      return;
    }
    if (!walletId) {
      setError('Select a wallet.');
      return;
    }

    setProcessing(true);
    setProgressLabel('Saving confirmed transaction…');

    if (sessionMode === 'supabase' && pendingReceiptId) {
      const res = await confirmReceiptWithBackend({
        pendingReceiptId,
        overrides: {
          merchant: merchant.trim() || 'Receipt Expense',
          amount: numAmount,
          date,
          categoryId: categoryId || undefined,
          walletId,
          memo: memo.trim() || undefined,
        },
      });
      setProcessing(false);
      if (res.error) {
        setError(res.error);
        return;
      }
      updateReceiptScanStatus(pendingReceiptId, 'confirmed', res.transactionId);
      addTransaction({
        type: 'expense',
        amount: numAmount,
        description: merchant.trim() || 'Receipt Expense',
        categoryId: categoryId || undefined,
        walletId,
        occurredAt: `${date}T12:00:00`,
        memo: memo.trim() || undefined,
      });
      removeOfflineReceiptDraft(data.profile.id, idempotencyKey);
      onSaved();
      return;
    }

    addTransaction({
      type: 'expense',
      amount: numAmount,
      description: merchant.trim() || 'Receipt Expense',
      categoryId: categoryId || undefined,
      walletId,
      occurredAt: `${date}T12:00:00`,
      memo: memo.trim() || undefined,
    });
    if (pendingReceiptId) {
      updateReceiptScanStatus(pendingReceiptId, 'confirmed');
    }
    setProcessing(false);
    onSaved();
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
      />

      {!previewUrl ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
          className="rounded-2xl p-6 text-center space-y-4 border-2 border-dashed transition-colors"
          style={{
            borderColor: dragActive ? 'var(--accent)' : 'var(--edge)',
            background: 'var(--field)',
          }}
        >
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <FileImage size={22} />
          </div>
          <div>
            <div className="text-[14px] font-semibold">Scan or upload receipt</div>
            <p className="text-[12px] mt-1" style={{ color: 'var(--muted)' }}>
              Drag &amp; drop a JPG, PNG, or WebP receipt (max 10 MB), or use your camera.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleNativeCapture('camera')}
              className="ledger-btn-primary"
            >
              <Camera size={16} /> Camera capture
            </button>
            <button
              type="button"
              onClick={() => void handleNativeCapture('gallery')}
              className="ledger-btn-secondary"
            >
              <Upload size={16} /> Upload / Gallery
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--edge)', background: '#0b0d15' }}>
            <img
              src={previewUrl}
              alt="Receipt preview"
              className="w-full max-h-[220px] object-contain mx-auto"
            />
            <div className="absolute top-2 right-2 flex gap-1.5">
              <button
                type="button"
                onClick={() => void handleRotate()}
                aria-label="Rotate receipt"
                className="w-9 h-9 min-h-0 rounded-xl bg-black/70 text-white"
              >
                <RotateCw size={15} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewUrl(null);
                  setExtracted(null);
                  setError(null);
                }}
                aria-label="Retake photo"
                className="w-9 h-9 min-h-0 rounded-xl bg-black/70 text-white"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {processing && (
            <div
              className="p-3 rounded-xl flex items-center gap-2.5 text-[13px]"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Loader2 size={16} className="animate-spin" />
              <span>{progressLabel}</span>
            </div>
          )}

          {!processing && error && (
            <div className="p-3 rounded-xl space-y-2" style={{ background: 'var(--neg-soft)' }}>
              <p className="text-[12.5px]" style={{ color: 'var(--neg)' }}>
                {error}
              </p>
              <button
                type="button"
                onClick={() => void handleImageSelected(previewUrl, mimeType)}
                className="ledger-btn-secondary text-[12px] min-h-[36px]"
              >
                Retry analysis
              </button>
            </div>
          )}

          {extracted && (
            <div className="space-y-3 pt-1">
              {duplicateWarning && (
                <div
                  className="p-2.5 rounded-xl flex items-center gap-2 text-[12.5px]"
                  style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}
                >
                  <AlertTriangle size={15} />
                  <span>Possible duplicate transaction found for this amount and date.</span>
                </div>
              )}

              {extracted.uncertainFields.length > 0 && (
                <div
                  className="p-2.5 rounded-xl text-[12px]"
                  style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}
                >
                  Uncertain fields detected: {extracted.uncertainFields.join(', ')}. Please verify before confirming.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11.5px] mb-1" style={{ color: 'var(--muted)' }}>
                    Merchant
                  </label>
                  <input
                    type="text"
                    value={merchant}
                    disabled={!editMode}
                    onChange={(e) => setMerchant(e.target.value)}
                    className="ledger-field"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] mb-1" style={{ color: 'var(--muted)' }}>
                    Amount ({extracted.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    disabled={!editMode}
                    onChange={(e) => setAmount(e.target.value)}
                    className="ledger-field"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] mb-1" style={{ color: 'var(--muted)' }}>
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    disabled={!editMode}
                    onChange={(e) => setDate(e.target.value)}
                    className="ledger-field"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11.5px]" style={{ color: 'var(--muted)' }}>
                      Category
                    </label>
                    {(extracted.categoryCreatedByAi ||
                      expenseCategories.find((c) => c.id === categoryId)?.isAiCreated) && (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                        style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        <Sparkles size={10} /> AI Created
                      </span>
                    )}
                  </div>
                  <select
                    value={categoryId}
                    disabled={!editMode}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="ledger-field"
                  >
                    <option value="">Uncategorized</option>
                    {expenseCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}{c.isAiCreated ? ' (AI Created)' : ''}
                      </option>
                    ))}
                    {extracted.categoryId &&
                      !expenseCategories.some((c) => c.id === extracted.categoryId) && (
                        <option value={extracted.categoryId}>
                          {extracted.categoryName ?? extracted.suggestedCategory ?? 'AI Category'}
                          {extracted.categoryCreatedByAi ? ' (AI Created)' : ''}
                        </option>
                      )}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11.5px] mb-1" style={{ color: 'var(--muted)' }}>
                  Wallet &amp; Notes
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={walletId}
                    disabled={!editMode}
                    onChange={(e) => setWalletId(e.target.value)}
                    className="ledger-field"
                  >
                    {data.wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={memo}
                    disabled={!editMode}
                    onChange={(e) => setMemo(e.target.value)}
                    placeholder="Payment method / notes"
                    className="ledger-field"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleConfirmSave()}
                  disabled={processing}
                  className="ledger-btn-primary text-[13px]"
                >
                  <CheckCircle2 size={15} /> Confirm &amp; Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditMode((v) => !v)}
                  className="ledger-btn-secondary text-[13px]"
                >
                  {editMode ? 'Done Editing' : 'Edit Details'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (pendingReceiptId) updateReceiptScanStatus(pendingReceiptId, 'cancelled');
                    onCancel();
                  }}
                  className="ledger-btn-secondary text-[13px]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {offlineDrafts.length > 0 && (
        <div
          className="p-3 rounded-xl space-y-2"
          style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
        >
          <div className="flex items-center gap-2 text-[12px] font-medium" style={{ color: 'var(--warn)' }}>
            <WifiOff size={14} />
            <span>Offline receipt drafts ({offlineDrafts.length})</span>
          </div>
          {offlineDrafts.slice(0, 3).map((d) => (
            <div key={d.idempotencyKey} className="flex items-center justify-between gap-2 text-[12px]">
              <span className="truncate" style={{ color: 'var(--muted)' }}>
                Captured {d.createdAt.slice(0, 16).replace('T', ' ')}
              </span>
              {isOnline && (
                <button
                  type="button"
                  onClick={() => void handleImageSelected(d.imageDataUrl, d.mimeType)}
                  className="text-[12px] min-h-0 px-2 py-1 rounded-lg"
                  style={{ color: 'var(--accent)' }}
                >
                  Process now
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
