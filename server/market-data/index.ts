import { QuoteCache } from './cache/quoteCache.js';
import { MockMarketProvider } from './providers/mock/MockMarketProvider.js';
import { TrueDataProvider } from './providers/truedata/TrueDataProvider.js';
import { DelayedQuotePoller } from './services/delayedQuotePoller.js';
import type { MarketDataProvider, MarketExchange, MarketQuote, ProviderHealth } from './types.js';

export { DelayedQuotePoller };

export function createMarketDataService(env: Record<string, string | undefined> = process.env) {
  const providerName = (env.MARKET_DATA_PROVIDER ?? 'truedata').toLowerCase();
  const mode = (env.MARKET_DATA_MODE ?? 'delayed') as 'delayed' | 'live' | 'eod';
  const delayMinutes = Number(env.MARKET_DATA_DELAY_MINUTES ?? '15') || 15;
  const apiEnabled = env.TRUEDATA_API_ENABLED === 'true';
  const licenseApproved = env.TRUEDATA_LICENSE_APPROVED === 'true';

  const provider: MarketDataProvider =
    providerName === 'mock' && env.NODE_ENV !== 'production'
      ? new MockMarketProvider()
      : new TrueDataProvider({
          userId: env.TRUEDATA_USER_ID,
          password: env.TRUEDATA_PASSWORD,
          apiEnabled,
          licenseApproved,
          mode,
          delayMinutes,
        });

  const cache = new QuoteCache(mode === 'delayed' ? delayMinutes * 60_000 : 60_000, 2_000);
  let lastSuccessAt: string | null = null;
  let lastError: string | null = null;

  return {
    getHealth(): ProviderHealth {
      return {
        provider: provider.name,
        enabled: provider.isEnabled,
        licenseApproved,
        mode: provider.isEnabled ? mode : 'not_configured',
        lastSuccessAt,
        lastError,
        cacheEntries: cache.size(),
      };
    },

    async getQuote(symbol: string, exchange: MarketExchange): Promise<MarketQuote> {
      const cached = cache.get(symbol, exchange);
      if (cached) return cached;
      if (!cache.canRequestUpstream(symbol, exchange)) {
        throw new Error('Rate limit: please wait before requesting another quote.');
      }
      try {
        const quote = await provider.getQuote(symbol, exchange);
        cache.set(quote);
        lastSuccessAt = new Date().toISOString();
        lastError = null;
        return quote;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Unknown provider error';
        throw err;
      }
    },

    async searchSymbols(query: string) {
      return provider.searchSymbols(query);
    },
  };
}
