/**
 * The AMFI sync endpoint has JWT verification disabled so scheduled jobs can call it.
 * Require a dedicated CRON_SECRET and never accept the service-role key as a cron token.
 */
export function isAuthorizedCronRequest(
  authorizationHeader: string | null,
  cronSecret: string | null | undefined,
): boolean {
  if (!cronSecret) return false;
  return authorizationHeader === `Bearer ${cronSecret}`;
}
