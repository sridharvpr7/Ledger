import { describe, expect, it, vi } from 'vitest';
import { deleteGoalAndCleanupMedia } from '../lib/goalMediaLifecycle';

describe('deleteGoalAndCleanupMedia', () => {
  it('deletes the database goal before removing its private image', async () => {
    const calls: string[] = [];
    const result = await deleteGoalAndCleanupMedia({
      deleteGoal: async () => { calls.push('delete-goal'); return true; },
      imageUrl: 'user-1/goals/goal-1.png',
      deleteMedia: async () => { calls.push('delete-image'); return true; },
    });

    expect(result).toEqual({ deleted: true, cleanupPending: false });
    expect(calls).toEqual(['delete-goal', 'delete-image']);
  });

  it('keeps the image when database deletion fails', async () => {
    const deleteMedia = vi.fn();
    const result = await deleteGoalAndCleanupMedia({
      deleteGoal: async () => { throw new Error('database unavailable'); },
      imageUrl: 'user-1/goals/goal-1.png',
      deleteMedia,
    });

    expect(result).toEqual({ deleted: false, cleanupPending: false });
    expect(deleteMedia).not.toHaveBeenCalled();
  });

  it('keeps the image when no matching owned goal was deleted', async () => {
    const deleteMedia = vi.fn();
    const result = await deleteGoalAndCleanupMedia({
      deleteGoal: async () => false,
      imageUrl: 'user-1/goals/goal-1.png',
      deleteMedia,
    });

    expect(result).toEqual({ deleted: false, cleanupPending: false });
    expect(deleteMedia).not.toHaveBeenCalled();
  });

  it('reports pending cleanup after a successful goal deletion', async () => {
    const result = await deleteGoalAndCleanupMedia({
      deleteGoal: async () => true,
      imageUrl: 'user-1/goals/goal-1.png',
      deleteMedia: async () => false,
    });

    expect(result).toEqual({ deleted: true, cleanupPending: true });
  });

  it('does not attempt Storage cleanup when the goal has no image', async () => {
    const deleteMedia = vi.fn();
    const result = await deleteGoalAndCleanupMedia({
      deleteGoal: async () => true,
      imageUrl: null,
      deleteMedia,
    });

    expect(result).toEqual({ deleted: true, cleanupPending: false });
    expect(deleteMedia).not.toHaveBeenCalled();
  });
});
