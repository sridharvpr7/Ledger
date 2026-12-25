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
  supabase: SupabaseClient,
  userId: string,
  type: 'expense' | 'income',
  extraction: ExtractedReceiptData,
  existingCategories: CategoryRecord[],
): Promise<ResolvedCategoryResult> {
  // 1. Prefer existing category matched by suggestedCategory
  const matchedSuggested = findMatchingCategory(existingCategories, extraction.suggestedCategory, type);
  if (matchedSuggested) {
    return {
      categoryId: matchedSuggested.id,
      categoryName: matchedSuggested.name,
      createdByAi: Boolean(matchedSuggested.is_ai_created),
    };
  }

  // 2. Check if proposedNewCategory actually already matches an existing category
  const proposedName = isValidProposedCategoryName(extraction.proposedNewCategory);
  if (proposedName) {
    const matchedProposed = findMatchingCategory(existingCategories, proposedName, type);
    if (matchedProposed) {
      return {
        categoryId: matchedProposed.id,
        categoryName: matchedProposed.name,
        createdByAi: Boolean(matchedProposed.is_ai_created),
      };
    }
  }

  // 3. Only create when receipt data is sufficient and proposal is valid
  if (!proposedName || !shouldCreateAiCategory(extraction)) {
    return { categoryId: null, categoryName: null, createdByAi: false };
  }

  // 4. Re-check Supabase fresh before attempting creation
  const { data: freshCats } = await supabase
    .from('categories')
    .select('id, name, type, is_ai_created')
    .eq('user_id', userId)
    .eq('type', type);

  const freshMatch = findMatchingCategory((freshCats ?? []) as CategoryRecord[], proposedName, type);
  if (freshMatch) {
    return {
      categoryId: freshMatch.id,
      categoryName: freshMatch.name,
      createdByAi: Boolean(freshMatch.is_ai_created),
    };
  }

  // 5. Create safely via concurrency-safe PostgreSQL RPC (advisory lock)
  const { data: rpcRes, error: rpcErr } = await supabase.rpc('create_ai_category_safe', {
    p_user_id: userId,
    p_name: proposedName,
    p_type: type,
    p_icon: 'sparkles',
    p_color: '#A791FF',
  });

  if (rpcErr || !rpcRes?.id) {
    console.warn('AI category creation skipped:', rpcErr?.message ?? 'RPC unavailable');
    return { categoryId: null, categoryName: null, createdByAi: false };
  }

  return {
    categoryId: String(rpcRes.id),
    categoryName: String(rpcRes.name ?? proposedName),
    createdByAi: Boolean(rpcRes.is_ai_created ?? rpcRes.created),
  };
}
