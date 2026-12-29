export interface PushTargetContext {
  isServiceRoleRequest: boolean;
  authenticatedUserId: string | null;
  requestedUserId?: string | null;
}

/**
 * Resolve the push recipient without allowing a signed-in user to target
 * another account. Cross-user delivery is reserved for trusted service-role jobs.
 */
export function resolvePushTargetUserId(context: PushTargetContext): string | null {
  if (context.isServiceRoleRequest) {
    return context.requestedUserId?.trim() || null;
  }
  return context.authenticatedUserId?.trim() || null;
}
