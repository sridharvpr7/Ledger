import type { MutualFundScheme } from '../types/market';

export const AMFI_OFFICIAL_DOWNLOAD_URL = 'https://www.amfiindia.com/net-asset-value/nav-download';
export const AMFI_NAV_ALL_URL = 'https://portal.amfiindia.com/spages/NAVAll.txt';

export interface AmfiParseResult {
  schemes: MutualFundScheme[];
  skippedRows: number;
  latestNavDate: string | null;
}

/**
 * Parses official AMFI NAVAll.txt semicolon-delimited text into deduplicated schemes.
 * Handles AMC header lines, category lines, non-business day N.A. rows, and invalid NAVs.
 */
export function parseAmfiNavText(rawText: string, filterQuery?: string): AmfiParseResult {
  const schemesByCode = new Map<string, MutualFundScheme>();
  let currentCategory = 'Other';
  let currentAmc = 'Unknown AMC';
  let skippedRows = 0;
  let latestNavDate: string | null = null;
  const query = filterQuery?.trim().toLowerCase() ?? '';

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    // Header / section lines without semicolons
    if (!line.includes(';')) {
      if (line.startsWith('Open Ended Schemes') || line.startsWith('Close Ended Schemes')) {
        const match = line.match(/\(([^)]+)\)/);
        currentCategory = match ? match[1].trim() : line;
      } else if (!line.startsWith('Scheme Code')) {
        currentAmc = line;
      }
      continue;
    }

    const fields = line.split(';');
    if (fields.length < 6 || !/^\d+$/.test(fields[0].trim())) {
      continue;
    }

    const schemeCode = fields[0].trim();
    const isinGrowth = fields[1].trim();
    const isinReinvestment = fields[2].trim();
    const schemeName = fields[3].trim();
    // Current AMFI exports include Plan and Option before NAV and Date.
    // Retain support for older 6-column exports.
    const navIndex = fields.length >= 8 ? 6 : 4;
    const dateIndex = fields.length >= 8 ? 7 : 5;
    const rawNav = fields[navIndex].trim();
    const navDate = fields[dateIndex].trim();

    const nav = Number(rawNav);
    if (!rawNav || rawNav.toUpperCase() === 'N.A.' || !Number.isFinite(nav) || nav <= 0 || !navDate) {
      skippedRows += 1;
      continue;
    }

    if (query) {
      const hay = [schemeCode, isinGrowth, isinReinvestment, schemeName, currentAmc].join(' ').toLowerCase();
      if (!hay.includes(query)) continue;
    }

    // Prevent duplicate scheme records; keep latest entry if repeated
    schemesByCode.set(schemeCode, {
      schemeCode,
      schemeName,
      amc: currentAmc,
      category: currentCategory,
      isinGrowth: isinGrowth && isinGrowth !== '-' ? isinGrowth : undefined,
      isinReinvestment: isinReinvestment && isinReinvestment !== '-' ? isinReinvestment : undefined,
      nav,
      navDate,
    });

    if (!latestNavDate) {
      latestNavDate = navDate;
    }
  }

  return {
    schemes: Array.from(schemesByCode.values()),
    skippedRows,
    latestNavDate,
  };
}
