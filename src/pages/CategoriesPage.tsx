import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Search, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { IconColorPicker, IconColorPreview } from '../components/ui/IconColorPicker';
import { Modal } from '../components/ui/Modal';
import type { Category, CategoryType } from '../types/ledger';

export function CategoriesPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const { data, addCategory, updateCategory, reorderCategory, deleteCategory } = useLedger();
  const [tab, setTab] = useState<CategoryType>('expense');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingFull, setEditingFull] = useState<Category | null>(null);
  const [editFullError, setEditFullError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [icon, setIcon] = useState('tag');
  const [color, setColor] = useState('#A791FF');
  const [error, setError] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      expense: data.categories.filter((c) => c.type === 'expense').length,
      income: data.categories.filter((c) => c.type === 'income').length,
    }),
    [data.categories],
  );

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.categories.filter(
      (c) => c.type === tab && (!q || c.name.toLowerCase().includes(q)),
    );
  }, [data.categories, tab, search]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a category name.');
      return;
    }
    addCategory({
      name: name.trim(),
      type: catType,
      icon,
      color,
    });
    setName('');
    setIcon('tag');
    setColor('#A791FF');
    setError(null);
    onCloseAdd();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-[360px]">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--muted)' }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${tab} categories`}
            aria-label={`Search ${tab} categories`}
            className="ledger-field pl-9"
          />
        </div>
        <button type="button" onClick={onOpenAdd} className="ledger-btn-primary lg:hidden">
          <Plus size={16} /> Add category
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Category type"
        className="grid grid-cols-2 p-1 rounded-2xl gap-1"
        style={{ background: 'var(--panel)', border: '1px solid var(--edge)' }}
      >
        {(['expense', 'income'] as CategoryType[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className="rounded-xl min-h-[40px] text-[13.5px] capitalize gap-2"
            style={{
              background: tab === t ? 'var(--accent-solid)' : 'transparent',
              color: tab === t ? '#FFFFFF' : 'var(--muted)',
            }}
          >
            <span>{t}</span>
            <span
              className="text-[11px] px-1.5 py-0.5 rounded-full tabular-nums"
              style={{
                background: tab === t ? 'rgba(255,255,255,0.2)' : 'var(--field)',
                color: tab === t ? '#FFFFFF' : 'var(--muted)',
              }}
            >
              {counts[t]}
            </span>
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="ledger-card p-6 text-center text-[13px]" style={{ color: 'var(--muted)' }}>
          {search.trim()
            ? `No ${tab} categories match "${search.trim()}".`
            : `No ${tab} categories yet. Add one to get started.`}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((cat, idx) => (
            <section key={cat.id} className="ledger-card p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <CategoryIcon icon={cat.icon} color={cat.color} />
                  <div className="min-w-0 flex-1">
                    {editingId === cat.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (editingName.trim()) {
                            updateCategory(cat.id, { name: editingName.trim() });
                          }
                          setEditingId(null);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          aria-label={`Rename ${cat.name}`}
                          className="ledger-field min-h-[34px] py-1 text-[13px]"
                          autoFocus
                        />
                        <button
                          type="submit"
                          aria-label={`Save ${cat.name}`}
                          className="w-8 h-8 min-h-0 rounded-lg shrink-0"
                          style={{ color: 'var(--pos)' }}
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label={`Cancel rename ${cat.name}`}
                          className="w-8 h-8 min-h-0 rounded-lg shrink-0"
                          style={{ color: 'var(--muted)' }}
                        >
                          <X size={14} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <div className="text-[14.5px] font-semibold truncate">{cat.name}</div>
                          {cat.isAiCreated && (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                            >
                              <Sparkles size={10} /> AI Created
                            </span>
                          )}
                        </div>
                        <div className="text-[12px] capitalize" style={{ color: 'var(--muted)' }}>
                          {cat.type}
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(cat.id);
                      setEditingName(cat.name);
                    }}
                    aria-label={`Edit ${cat.name}`}
                    className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                    style={{ color: 'var(--muted)' }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFull(cat);
                      setEditFullError(null);
                    }}
                    aria-label={`Customize ${cat.name}`}
                    title="Edit icon, color & type"
                    className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                    style={{ color: 'var(--muted)' }}
                  >
                    <SlidersHorizontal size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteCategory(cat.id)}
                    aria-label={`Delete ${cat.name}`}
                    className="w-8 h-8 min-h-0 rounded-lg opacity-60 hover:opacity-100"
                    style={{ color: 'var(--neg)' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1 pt-1">
                <button
                  type="button"
                  disabled={idx === 0 || Boolean(search.trim())}
                  onClick={() => reorderCategory(cat.id, 'up')}
                  aria-label={`Move ${cat.name} up`}
                  className="w-8 h-8 min-h-0 rounded-lg hover:bg-white/5"
                  style={{ color: 'var(--muted)' }}
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1 || Boolean(search.trim())}
                  onClick={() => reorderCategory(cat.id, 'down')}
                  aria-label={`Move ${cat.name} down`}
                  className="w-8 h-8 min-h-0 rounded-lg hover:bg-white/5"
                  style={{ color: 'var(--muted)' }}
                >
                  <ArrowDown size={15} />
                </button>
              </div>
            </section>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(editingFull)}
        onClose={() => setEditingFull(null)}
        title="Edit category"
      >
        {editingFull && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editingFull.name.trim()) {
                setEditFullError('Enter a category name.');
                return;
              }
              updateCategory(editingFull.id, {
                name: editingFull.name.trim(),
                type: editingFull.type,
                icon: editingFull.icon,
                color: editingFull.color,
              });
              setEditingFull(null);
            }}
            className="space-y-4"
          >
            <IconColorPreview
              icon={editingFull.icon}
              color={editingFull.color}
              title={editingFull.name.trim() || 'Category'}
              subtitle={`${editingFull.type} category`}
            />
            <div>
              <label htmlFor="edit-cat-name" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Category name
              </label>
              <input
                id="edit-cat-name"
                type="text"
                value={editingFull.name}
                onChange={(e) => setEditingFull({ ...editingFull, name: e.target.value })}
                className="ledger-field"
              />
            </div>
            <div>
              <div className="text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                Type
              </div>
              <div
                className="grid grid-cols-2 p-1 rounded-xl gap-1"
                style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
              >
                {(['expense', 'income'] as CategoryType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setEditingFull({ ...editingFull, type: t })}
                    className="rounded-lg min-h-[36px] text-[13px] capitalize"
                    style={{
                      background: editingFull.type === t ? 'var(--accent-solid)' : 'transparent',
                      color: editingFull.type === t ? '#FFFFFF' : 'var(--muted)',
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <IconColorPicker
              icon={editingFull.icon}
              onChangeIcon={(ic) => setEditingFull({ ...editingFull, icon: ic })}
              color={editingFull.color}
              onChangeColor={(c) => setEditingFull({ ...editingFull, color: c })}
              iconLabel="Category icon"
              colorLabel="Accent color"
            />
            {editFullError && (
              <p role="alert" className="text-[13px]" style={{ color: 'var(--neg)' }}>
                {editFullError}
              </p>
            )}
            <div className="flex gap-3">
              <button type="button" onClick={() => setEditingFull(null)} className="ledger-btn-secondary flex-1">
                Cancel
              </button>
              <button type="submit" className="ledger-btn-primary flex-1">
                Save category
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={addOpen} onClose={onCloseAdd} title="Add category">
        <form onSubmit={handleAdd} className="space-y-4">
          <IconColorPreview
            icon={icon}
            color={color}
            title={name.trim() || 'New category'}
            subtitle={`${catType} category`}
          />
          <div
            className="grid grid-cols-2 p-1 rounded-xl gap-1"
            style={{ background: 'var(--field)', border: '1px solid var(--edge)' }}
          >
            {(['expense', 'income'] as CategoryType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setCatType(t)}
                className="rounded-lg min-h-[38px] text-[13px] capitalize"
                style={{
                  background: catType === t ? 'var(--accent-solid)' : 'transparent',
                  color: catType === t ? '#FFFFFF' : 'var(--muted)',
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Category name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Pets"
              className="ledger-field"
            />
          </div>
          <IconColorPicker
            icon={icon}
            onChangeIcon={setIcon}
            color={color}
            onChangeColor={setColor}
            iconLabel="Category icon"
            colorLabel="Accent color"
          />
          {error && (
            <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
              {error}
            </p>
          )}
          <button type="submit" className="ledger-btn-primary w-full">
            Save category
          </button>
        </form>
      </Modal>
    </div>
  );
}
