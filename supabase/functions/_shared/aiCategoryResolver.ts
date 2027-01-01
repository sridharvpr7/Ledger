import type { ExtractedReceiptData } from './receiptNormalizer.ts';

interface CategoryRpcClient {
  rpc(
    functionName: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
}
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

/**
 * Resolve OCR category suggestions against this user's categories first.
 * Only a sufficiently complete receipt may create a new category, through the
 * service-role-only, advisory-lock-protected create_ai_category_safe RPC.
 * RPC failures are non-fatal: the receipt remains reviewable and the user can
 * choose an existing category manually.
 */
export async function resolveOrCreateReceiptCategory(
  supabase: CategoryRpcClient,
  userId: string,
  type: 'expense' | 'income',
  extraction: ExtractedReceiptData,
  existingCategories: CategoryRecord[],
): Promise<ResolvedCategoryResult> {
  const matched = findMatchingCategory(
    existingCategories,
    extraction.suggestedCategory,
    type,
  );
  if (matched) {
    return {
      categoryId: matched.id,
      categoryName: matched.name,
      createdByAi: Boolean(matched.is_ai_created),
    };
  }

  const proposedName = isValidProposedCategoryName(extraction.proposedNewCategory);
  if (!proposedName || !shouldCreateAiCategory(extraction)) {
    return { categoryId: null, categoryName: null, createdByAi: false };
  }

  // OCR may label an existing category as "new" when the wording differs.
  // Reuse a fuzzy match before calling the exact-name database RPC.
  const matchedProposal = findMatchingCategory(existingCategories, proposedName, type);
  if (matchedProposal) {
    return {
      categoryId: matchedProposal.id,
      categoryName: matchedProposal.name,
      createdByAi: Boolean(matchedProposal.is_ai_created),
    };
  }

  const { data, error } = await supabase.rpc('create_ai_category_safe', {
    p_user_id: userId,
    p_name: proposedName,
    p_type: type,
    p_icon: 'sparkles',
    p_color: '#A791FF',
  });

  if (error || !data || typeof data !== 'object') {
    console.error('AI receipt category creation failed:', error?.message ?? 'Invalid RPC response');
    return { categoryId: null, categoryName: null, createdByAi: false };
  }

  const result = data as {
    id?: unknown;
    name?: unknown;
    created?: unknown;
    is_ai_created?: unknown;
  };
  if (typeof result.id !== 'string' || typeof result.name !== 'string') {
    console.error('AI receipt category creation returned an invalid category');
    return { categoryId: null, categoryName: null, createdByAi: false };
  }

  return {
    categoryId: result.id,
    categoryName: result.name,
    createdByAi: Boolean(result.is_ai_created),
  };
}
