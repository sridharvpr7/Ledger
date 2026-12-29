import { describe, expect, it } from 'vitest';
import { isAuthorizedCronRequest } from '../../supabase/functions/_shared/cronAuthorization';

describe('public cron endpoint authorization', () => {
  it('rejects requests when CRON_SECRET is not configured', () => {
    expect(isAuthorizedCronRequest('Bearer anything', undefined)).toBe(false);
    expect(isAuthorizedCronRequest(null, '')).toBe(false);
  });

  it('accepts only the exact dedicated cron bearer token', () => {
    expect(isAuthorizedCronRequest('Bearer cron-secret', 'cron-secret')).toBe(true);
    expect(isAuthorizedCronRequest('Bearer wrong-secret', 'cron-secret')).toBe(false);
    expect(isAuthorizedCronRequest('Bearer service-role-key', 'cron-secret')).toBe(false);
    expect(isAuthorizedCronRequest(null, 'cron-secret')).toBe(false);
  });
});
