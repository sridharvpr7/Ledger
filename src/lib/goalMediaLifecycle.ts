export type GoalDeletionResult = {
  deleted: boolean;
  cleanupPending: boolean;
};

export async function deleteGoalAndCleanupMedia(params: {
  deleteGoal: () => Promise<boolean>;
  imageUrl?: string | null;
  deleteMedia: (urlOrPath?: string | null) => Promise<boolean>;
}): Promise<GoalDeletionResult> {
  let deleted = false;
  try {
    deleted = await params.deleteGoal();
  } catch {
    return { deleted: false, cleanupPending: false };
  }

  if (!deleted) return { deleted: false, cleanupPending: false };
  if (!params.imageUrl) return { deleted: true, cleanupPending: false };

  try {
    return { deleted: true, cleanupPending: !(await params.deleteMedia(params.imageUrl)) };
  } catch {
    return { deleted: true, cleanupPending: true };
  }
}
