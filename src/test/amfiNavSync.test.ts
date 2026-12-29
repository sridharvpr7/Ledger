import { describe, expect, it } from 'vitest';
import { latestNavDateFromRows } from '../../supabase/functions/_shared/amfiNav';

describe('latestNavDateFromRows', () => {
  it('returns the newest NAV date across all parsed schemes', () => {
    expect(latestNavDateFromRows([
      { latest_nav_date: '2026-12-27' },
      { latest_nav_date: '2026-12-29' },
      { latest_nav_date: '2026-12-28' },
    ])).toBe('2026-12-29');
  });

  it('retains the source latest date when no rows require an upsert', () => {
    const parsed = [{ latest_nav_date: '2026-12-29' }];
    const toUpsert: typeof parsed = [];
    expect(latestNavDateFromRows(parsed)).toBe('2026-12-29');
    expect(latestNavDateFromRows(toUpsert)).toBe('');
  });
});
