import { useState } from 'react';
import { Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface NavResult {
  code: string;
  name: string;
  nav: number;
  date: string;
  isinGrowth: string;
  isinOther: string;
}

export function NavLookup() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NavResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (query.trim().length < 3) return;
    setError('');
    setResults(null);
    if (!supabase) {
      setError('Connect the cloud service to look up official NAVs.');
      return;
    }
    setLoading(true);
    try {
      const { data, error: failure } = await supabase.functions.invoke(
        `amfi-nav?q=${encodeURIComponent(query.trim())}`, { method: 'GET' },
      );
      if (failure || !Array.isArray(data?.results)) throw new Error('NAV lookup unavailable');
      setResults(data.results);
    } catch {
      setError('Official NAV lookup is unavailable. Please try again later.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="ledger-card p-5 md:p-6 space-y-3">
      <div>
        <h2>Mutual fund NAV lookup</h2>
        <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
          Search the official AMFI publication by scheme name, code or ISIN.
        </p>
      </div>
      <form onSubmit={search} className="flex gap-2">
        <input aria-label="Scheme name, code or ISIN" className="ledger-field min-w-0" value={query}
          onChange={e => setQuery(e.target.value)} minLength={3} required placeholder="Scheme name or ISIN" />
        <button className="ledger-btn-primary shrink-0" disabled={loading} type="submit">
          <Search size={16} /> {loading ? 'Searching' : 'Search'}
        </button>
      </form>
      {error && <p role="alert" style={{ color: 'var(--neg)' }}>{error}</p>}
      {results && (results.length === 0 ? <p role="status">No matching schemes found.</p> :
        <ul className="divide-y" style={{ borderColor: 'var(--edge)' }}>
          {results.map(item => <li key={item.code} className="py-3">
            <div className="font-medium">{item.name}</div>
            <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Scheme {item.code} · NAV ₹{item.nav.toFixed(4)} · {item.date} · AMFI
            </div>
          </li>)}
        </ul>)}
    </section>
  );
}
