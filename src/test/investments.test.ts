import { describe, expect, it } from 'vitest';
import { parseAmfiNavText } from '../features/investments/services/amfiParser';
import { calculateHoldingFromTransactions, computeXirr } from '../features/investments/services/calculations';
import {
  MockMarketProvider,
  ProviderUnavailableError,
  UnavailableMarketProvider,
} from '../features/investments/services/marketProvider';
import {
  DEFAULT_INVESTMENT_TRACKING_SETTINGS,
  getDataTypeLabel,
} from '../features/investments/types/market';
import { quoteStatusAt, type MarketQuote as CoreMarketQuote } from '../lib/marketData';
import {
  parseTrueDataQuoteResponse,
  TrueDataDisabledError,
  TrueDataProvider,
} from '../../server/market-data/providers/truedata/TrueDataProvider';
import { QuoteCache } from '../../server/market-data/cache/quoteCache';
import { DelayedQuotePoller, isQuoteStale } from '../../server/market-data/services/delayedQuotePoller';
import { MockMarketProvider as BackendMockProvider } from '../../server/market-data/providers/mock/MockMarketProvider';
import { createBlankUserData } from '../data/defaultData';

describe('AMFI NAV Parsing', () => {
  const sampleNavText = `
Open Ended Schemes(Equity Scheme - Flexi Cap Fund)
Parag Parikh Mutual Fund
122639;INF879O01027;INF879O01019;Parag Parikh Flexi Cap Fund - Direct Plan - Growth;82.4512;23-Dec-2026
122639;INF879O01027;INF879O01019;Parag Parikh Flexi Cap Fund - Direct Plan - Growth;82.5000;24-Dec-2026
120503;INF846K01EW2;-;Axis Large Cap Fund - Direct Plan - Growth;N.A.;24-Dec-2026
999999;-;-;Invalid Zero NAV Fund;0;24-Dec-2026
`;

  it('parses valid AMFI schemes, extracts AMC & category, deduplicates by code, and skips N.A./zero NAVs', () => {
    const result = parseAmfiNavText(sampleNavText);
    expect(result.schemes).toHaveLength(1);
    expect(result.skippedRows).toBe(2);
    expect(result.schemes[0]).toMatchObject({
      schemeCode: '122639',
      amc: 'Parag Parikh Mutual Fund',
      category: 'Equity Scheme - Flexi Cap Fund',
      nav: 82.5,
      navDate: '24-Dec-2026',
    });
  });
});

describe('TrueData & Provider Architecture', () => {
  it('parses documented TrueData quote payload and computes change', () => {
    const quote = parseTrueDataQuoteResponse(
      { symbol: 'infy', ltp: 1510.25, prev_close: 1498.0, timestamp: '2026-12-24T15:15:00+05:30' },
      'NSE',
      'delayed',
      15,
    );
    expect(quote.symbol).toBe('INFY');
    expect(quote.price).toBe(1510.25);
    expect(quote.change).toBe(12.25);
    expect(quote.dataType).toBe('delayed');
    expect(quote.delayMinutes).toBe(15);
  });

  it('keeps TrueData disabled unless API and license are explicitly approved', async () => {
    const provider = new TrueDataProvider({
      userId: 'demo',
      password: 'secret',
      apiEnabled: false,
      licenseApproved: false,
      mode: 'delayed',
      delayMinutes: 15,
    });
    expect(provider.isEnabled).toBe(false);
    await expect(provider.getQuote('INFY', 'NSE')).rejects.toThrow(TrueDataDisabledError);
  });

  it('throws ProviderUnavailableError when unconfigured', async () => {
    const unavailable = new UnavailableMarketProvider();
    expect(unavailable.isConfigured).toBe(false);
    await expect(unavailable.getQuote('INFY', 'NSE')).rejects.toThrow(ProviderUnavailableError);
  });

  it('labels delayed and simulated quotes accurately and detects stale quotes', async () => {
    expect(getDataTypeLabel('delayed', 15)).toBe('15-min delayed');
    expect(getDataTypeLabel('simulated')).toBe('Simulated data');
    expect(getDataTypeLabel('eod')).toBe('End of day');

    const mock = new MockMarketProvider();
    const simQuote = await mock.getQuote('INFY', 'NSE');
    expect(simQuote.dataType).toBe('simulated');

    const coreQuote: CoreMarketQuote = {
      instrumentId: 'NSE:INFY',
      symbol: 'INFY',
      exchange: 'NSE',
      lastPrice: 1500,
      previousClose: 1490,
      open: 1495,
      high: 1510,
      low: 1488,
      volume: 10000,
      source: 'TrueData',
      exchangeTimestamp: '2026-12-24T09:00:00Z',
      receivedTimestamp: '2026-12-24T09:01:00Z',
      status: 'live',
    };
    const now = Date.parse('2026-12-24T10:00:00Z');
    expect(quoteStatusAt(coreQuote, now, 60_000)).toBe('stale');
  });
});

describe('Settings Independence & Multi-User Isolation', () => {
  it('defaults TradingView charts ON and market API OFF independently', () => {
    expect(DEFAULT_INVESTMENT_TRACKING_SETTINGS).toEqual({
      mutualFundsEnabled: true,
      nseEnabled: false,
      bseEnabled: false,
      tradingViewEnabled: true,
      marketApiEnabled: false,
    });
  });

  it('isolates investment records and tracking settings per user', () => {
    const userA = createBlankUserData({ id: 'user-a', fullName: 'Asha' });
    const userB = createBlankUserData({ id: 'user-b', fullName: 'Vikram' });

    userA.investmentTracking = { mutualFundsEnabled: true, nseEnabled: true, bseEnabled: false };
    userA.investments.push({
      id: 'inv-a1',
      name: 'Infosys',
      assetType: 'stock',
      investedAmount: 50000,
      currentValue: 55000,
      purchasedAt: '2026-06-01',
    });

    expect(userB.investments).toHaveLength(0);
    expect(userB.investmentTracking?.nseEnabled).toBe(false);
  });
});

describe('Financial Calculations (Stocks, Mutual Funds, SIP, Partial Redemption, XIRR)', () => {
  it('calculates stock holdings with partial sale and fees', () => {
    const res = calculateHoldingFromTransactions(
      [
        {
          id: '1',
          assetClass: 'stock',
          kind: 'buy',
          name: 'Infosys',
          symbolOrCode: 'INFY',
          exchange: 'NSE',
          units: 10,
          pricePerUnit: 1400,
          fees: 50,
          totalAmount: 14050,
          txDate: '2026-01-10',
        },
        {
          id: '2',
          assetClass: 'stock',
          kind: 'sell',
          name: 'Infosys',
          symbolOrCode: 'INFY',
          exchange: 'NSE',
          units: 4,
          pricePerUnit: 1600,
          fees: 20,
          totalAmount: 6380,
          txDate: '2026-06-10',
        },
      ],
      1650,
    );
    expect(res.unitsHeld).toBe(6);
    expect(res.investedValue).toBe(8430);
    expect(res.currentValue).toBe(9900);
    expect(res.profitLoss).toBe(1470);
    expect(res.realizedPnL).toBe(760);
  });

  it('calculates mutual fund SIP + partial redemption and handles missing NAV', () => {
    const txs = [
      {
        id: '1',
        assetClass: 'mutual_fund' as const,
        kind: 'sip' as const,
        name: 'UTI Nifty 50',
        symbolOrCode: '120716',
        units: 100,
        pricePerUnit: 140,
        fees: 0,
        totalAmount: 14000,
        txDate: '2026-01-05',
      },
      {
        id: '2',
        assetClass: 'mutual_fund' as const,
        kind: 'sip' as const,
        name: 'UTI Nifty 50',
        symbolOrCode: '120716',
        units: 100,
        pricePerUnit: 150,
        fees: 0,
        totalAmount: 15000,
        txDate: '2026-02-05',
      },
      {
        id: '3',
        assetClass: 'mutual_fund' as const,
        kind: 'redemption' as const,
        name: 'UTI Nifty 50',
        symbolOrCode: '120716',
        units: 50,
        pricePerUnit: 160,
        fees: 0,
        totalAmount: 8000,
        txDate: '2026-05-05',
      },
    ];

    const withNav = calculateHoldingFromTransactions(txs, 170);
    expect(withNav.unitsHeld).toBe(150);
    expect(withNav.investedValue).toBe(21750);
    expect(withNav.currentValue).toBe(25500);
    expect(withNav.profitLoss).toBe(3750);

    const missingNav = calculateHoldingFromTransactions(txs, null);
    expect(missingNav.unitsHeld).toBe(150);
    expect(missingNav.currentValue).toBeNull();
    expect(missingNav.profitLoss).toBeNull();
  });

  it('computes XIRR for dated cash flows', () => {
    const xirr = computeXirr([
      { date: '2025-01-01', amount: -10000 },
      { date: '2026-01-01', amount: 11200 },
    ]);
    expect(xirr).toBeCloseTo(12.0, 1);
  });
});

describe('Delayed Quote Poller & Independent NSE/BSE Subscriptions', () => {
  it('refuses to start or poll when licenseApproved is false', async () => {
    const poller = new DelayedQuotePoller(new BackendMockProvider(), new QuoteCache(), {
      licenseApproved: false,
    });
    poller.setExchangeEnabled('NSE', true);
    poller.subscribe('INFY', 'NSE');

    expect(poller.start()).toBe(false);
    const res = await poller.pollOnce();
    expect(res.get('NSE:INFY')?.status).toBe('disabled');
    expect(res.get('NSE:INFY')?.quote).toBeNull();
  });

  it('controls NSE and BSE subscriptions independently and caches/flags stale quotes', async () => {
    const cache = new QuoteCache(60_000, 100);
    const poller = new DelayedQuotePoller(new BackendMockProvider(), cache, {
      licenseApproved: true,
      staleAfterMs: 30 * 60_000,
    });

    poller.setExchangeEnabled('NSE', true);
    poller.subscribe('INFY', 'NSE');
    poller.subscribe('INFY', 'BSE'); // BSE is still OFF

    expect(poller.getActiveSubscriptions()).toEqual([{ symbol: 'INFY', exchange: 'NSE' }]);

    const results = await poller.pollOnce();
    const nseResult = results.get('NSE:INFY');
    expect(nseResult?.status).toBe('ok');
    expect(nseResult?.quote?.dataType).toBe('simulated');
    expect(results.has('BSE:INFY')).toBe(false);

    if (nseResult?.quote) {
      expect(isQuoteStale(nseResult.quote, Date.now() + 31 * 60_000, 30 * 60_000)).toBe(true);
    }
  });
});
