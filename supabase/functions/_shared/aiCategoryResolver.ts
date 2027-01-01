import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import type { ExtractedReceiptData } from './receiptExtractor.ts';
import {
  findMatchingCategory,
  isValidProposedCategoryName,
  shouldCreateAiCategory,
  type CategoryRecord,
} from './aiCategoryRules.ts';

export type { CategoryRecord };
export { findMatchingCategory, isValidProposedCategoryName, shouldCreateAiCategory };

export interface ResolvedCategoryResult {
  categoryId: string | null;
  categoryName: string | null;
  createdByAi: boolean;
}

export async function resolveOrCreateReceiptCategory(
  _supabase: SupabaseClient,
  _userId: string,
  type: 'expense' | 'income',
  extraction: ExtractedReceiptData,
  existingCategories: CategoryRecord[],
): Promise<ResolvedCategoryResult> {
  // Telegram receipt capture must reuse existing user categories only.
  // Never create a category from OCR/AI suggestions.
  const matched = findMatchingCategory(
    existingCategories,
    extraction.suggestedCategory,
    type,
  );
  return matched
    ? {
        categoryId: matched.id,
        categoryName: matched.name,
        createdByAi: Boolean(matched.is_ai_created),
      }
    : { categoryId: null, categoryName: null, createdByAi: false };
}
