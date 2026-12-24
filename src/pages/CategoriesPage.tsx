import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useLedger } from '../store/LedgerContext';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { Modal } from '../components/ui/Modal';
import type { CategoryType } from '../types/ledger';

export function CategoriesPage({
  addOpen,
  onOpenAdd,
  onCloseAdd,
}: {
  addOpen: boolean;
  onOpenAdd: () => void;
  onCloseAdd: () => void;
}) {
  const { data, addCategory, reorderCategory, deleteCategory } = useLedger();
  const [tab, setTab] = useState<CategoryType>('expense');

  const [name, setName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [color, setColor] = useState('#A791FF');
  const [error, setError] = useState<string | null>(null);

  const items = data.categories.filter((c) => c.type === tab);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a category name.');
      return;
    }
    addCategory({
      name: name.trim(),
      type: catType,
      icon: 'tag',
      color,
    });
    setName('');
    setError(null);
    onCloseAdd();
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-end lg:hidden">
        <button type="button" onClick={onOpenAdd} className="ledger-btn-primary">
          <Plus size={16} /> Add category
        </button>
      </div>

      <div
        className="grid grid-cols-2 p-1 rounded-2xl gap-1"
        style={{ background: 'var(--panel)', border: '1px solid var(--edge)' }}
      >
        {(['expense', 'income'] as CategoryType[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className="rounded-xl min-h-[40px] text-[13.5px] capitalize"
            style={{
              background: tab === t ? 'var(--accent-solid)' : 'transparent',
              color: tab === t ? '#FFFFFF' : 'var(--muted)',
            }}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((cat, idx) => (
          <section key={cat.id} className="ledger-card p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CategoryIcon icon={cat.icon} color={cat.color} />
                <div className="min-w-0">
                  <div className="text-[14.5px] font-semibold truncate">{cat.name}</div>
                  <div className="text-[12px] capitalize" style={{ color: 'var(--muted)' }}>
                    {cat.type}
                  </div>
                </div>
              </div>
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

            <div className="flex items-center gap-1 pt-1">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => reorderCategory(cat.id, 'up')}
                aria-label={`Move ${cat.name} up`}
                className="w-8 h-8 min-h-0 rounded-lg hover:bg-white/5"
                style={{ color: 'var(--muted)' }}
              >
                <ArrowUp size={15} />
              </button>
              <button
                type="button"
                disabled={idx === items.length - 1}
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

      <Modal open={addOpen} onClose={onCloseAdd} title="Add category">
        <form onSubmit={handleAdd} className="space-y-4">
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
          <div>
            <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
              Accent color
            </label>
            <div className="flex items-center gap-2">
              {['#A791FF', '#5B9BFF', '#44D9AA', '#F4A261', '#FF7E91', '#EC4899'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${c}`}
                  className="w-8 h-8 min-h-0 rounded-full"
                  style={{
                    backgroundColor: c,
                    outline: color === c ? '2px solid #FFFFFF' : 'none',
                    outlineOffset: 2,
                  }}
                />
              ))}
            </div>
          </div>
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
