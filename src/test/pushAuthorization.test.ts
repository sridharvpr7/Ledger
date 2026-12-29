import { describe, expect, it } from 'vitest';
import { resolvePushTargetUserId } from '../../supabase/functions/_shared/pushAuthorization';

describe('push notification target authorization', () => {
  it('always targets the authenticated user even when another userId is supplied', () => {
    expect(resolvePushTargetUserId({
      isServiceRoleRequest: false,
      authenticatedUserId: 'user-a',
      requestedUserId: 'user-b',
    })).toBe('user-a');
  });

  it('allows a trusted service-role job to target the requested user', () => {
    expect(resolvePushTargetUserId({
      isServiceRoleRequest: true,
      authenticatedUserId: null,
      requestedUserId: 'user-b',
    })).toBe('user-b');
  });

  it('rejects a service-role request without an explicit target', () => {
    expect(resolvePushTargetUserId({
      isServiceRoleRequest: true,
      authenticatedUserId: null,
      requestedUserId: ' ',
    })).toBeNull();
  });

  it('rejects requests without a verified user or service role', () => {
    expect(resolvePushTargetUserId({
      isServiceRoleRequest: false,
      authenticatedUserId: null,
      requestedUserId: 'user-b',
    })).toBeNull();
  });
});
