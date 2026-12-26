import { useMemo, useState } from 'react';
import { Check, Plus, Search, Sparkles } from 'lucide-react';
import { CategoryIcon } from './CategoryIcon';
import type { Category, CategoryType } from '../../types/ledger';

export function CategoryPicker({
  categories,
  selectedId,
  onSelect,
  typeLabel,
  onAddCategory,
  disabled = false,
  allowEmpty = false,
}: {
  categories: Category[];
  selectedId: string;
  onSelect: (id: string) => void;
  typeLabel?: CategoryType;
  onAddCategory?: () => void;
  disabled?: boolean;
  allowEmpty?: boolean;
}) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const seen = new Set<string>();
    const out: Category[] = [];
    for (const c of categories) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (q && !c.name.toLowerCase().includes(q)) continue;
      out.push(c);
    }
    return out;
  }, [categories, search]);

  const showSearch = categories.length > 6;

  return (
    <div className="space-y-2.5" role="group" aria-label={typeLabel ? `${typeLabel} categories` : 'Categories'}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium capitalize" style={{ color: 'var(--muted)' }}>
          {typeLabel ? `${typeLabel} category` : 'Category'}
        </span>
        {onAddCategory && !disabled && (
          <button
            type="button"
            onClick={onAddCategory}
            className="min-h-0 px-2 py-1 rounded-lg text-[12px] font-medium"
            style={{ color: 'var(--accent)' }}
          >
            <Plus size={13} /> Add category
          </button>
        )}
      </div>

      {showSearch && (
        <div className="relative">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--muted)' }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            disabled={disabled}
            placeholder="Filter categories…"
            aria-label="Filter categories"
            className="ledger-field min-h-[38px] pl-8 text-[13px]"
          />
        </div>
      )}

      <div
        data-testid="category-picker-grid"
        className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[112px] overflow-y-auto overscroll-contain pr-0.5 scroll-smooth"
      >
        {allowEmpty && !search.trim() && (
          <button
            type="button"
            disabled={disabled}
            aria-pressed={!selectedId}
            onClick={() => onSelect('')}
            className="min-h-[44px] px-2.5 py-2 rounded-xl justify-start text-left text-[12.5px] gap-2"
            style={{
              background: !selectedId ? 'var(--accent-soft)' : 'var(--field)',
              border: !selectedId ? '1.5px solid var(--accent)' : '1px solid var(--edge)',
              color: !selectedId ? 'var(--text)' : 'var(--muted)',
            }}
          >
            <span className="truncate flex-1">Uncategorized</span>
            {!selectedId && <Check size={14} style={{ color: 'var(--accent)' }} />}
          </button>
        )}

        {filtered.map((cat) => {
          const selected = selectedId === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onSelect(cat.id)}
              className="min-h-[48px] px-2.5 py-2 rounded-xl justify-start text-left gap-2 min-w-0"
              style={{
                background: selected ? 'var(--accent-soft)' : 'var(--field)',
                border: selected ? '1.5px solid var(--accent)' : '1px solid var(--edge)',
                color: 'var(--text)',
              }}
            >
              <CategoryIcon icon={cat.icon} color={cat.color} boxSize={28} size={14} />
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium truncate">{cat.name}</div>
                {cat.isAiCreated && (
                  <span
                    className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full mt-0.5"
                    style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <Sparkles size={9} /> AI Created
                  </span>
                )}
              </div>
              {selected && <Check size={14} className="shrink-0" style={{ color: 'var(--accent)' }} />}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <p className="text-[12px] py-2 text-center" style={{ color: 'var(--muted)' }}>
          No categories match &ldquo;{search.trim()}&rdquo;.
        </p>
      )}
    </div>
  );
}
