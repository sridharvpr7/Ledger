import { describe, expect, it } from 'vitest';
import { latestNavDateFromRows } from '../../supabase/functions/_shared/amfiNav';
import { parseAmfiNavText } from '../features/investments/services/amfiParser';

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


describe('parseAmfiNavText AMFI column compatibility', () => {
  it('parses the current 8-column AMFI export with Plan and Option fields', () => {
    const result = parseAmfiNavText([
      'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date',
      'Open Ended Schemes(Equity Scheme - Large Cap Fund)',
      'Example Mutual Fund',
      '123456;INF000000001;-;Example Equity Fund;Direct Plan;Growth Option;27.4567;31-Dec-2026',
    ].join('\\n'));

    expect(result.schemes).toHaveLength(1);
    expect(result.schemes[0]).toMatchObject({
      schemeCode: '123456',
      schemeName: 'Example Equity Fund',
      nav: 27.4567,
      navDate: '31-Dec-2026',
      amc: 'Example Mutual Fund',
    });
  });

  it('continues to parse the legacy 6-column AMFI export', () => {
    const result = parseAmfiNavText([
      'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date',
      'Open Ended Schemes(Equity Scheme - Large Cap Fund)',
      'Example Mutual Fund',
      '123456;INF000000001;-;Example Equity Fund;27.4567;31-Dec-2026',
    ].join('\\n'));

    expect(result.schemes).toHaveLength(1);
    expect(result.schemes[0].nav).toBe(27.4567);
  });
});
