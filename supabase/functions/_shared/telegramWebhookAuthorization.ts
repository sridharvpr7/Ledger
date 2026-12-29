export function isValidTelegramWebhookSecret(
  actual: string | null,
  expected: string | undefined,
): boolean {
  return Boolean(expected && actual && actual === expected);
}
