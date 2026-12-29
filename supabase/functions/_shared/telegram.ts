import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { isValidTelegramWebhookSecret } from './telegramWebhookAuthorization.ts';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export function createAdminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return createClient(url, serviceKey);
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function verifyWebhookSecret(req: Request): boolean {
  const expected = Deno.env.get('TELEGRAM_WEBHOOK_SECRET');
  const actual = req.headers.get('x-telegram-bot-api-secret-token');
  return isValidTelegramWebhookSecret(actual, expected);
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: number | string,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<void> {
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
  };
  if (replyMarkup) body.reply_markup = replyMarkup;

  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const responseText = await res.text().catch(() => '');
  let payload: { ok?: boolean; description?: string } = {};
  try { payload = JSON.parse(responseText); } catch { /* Telegram should return JSON. */ }
  if (!res.ok || payload.ok === false) {
    const reason = payload.description || responseText || `HTTP ${res.status}`;
    throw new Error(`Telegram sendMessage failed: ${reason}`);
  }
}

export async function answerCallbackQuery(
  botToken: string,
  callbackQueryId: string,
  text?: string,
): Promise<void> {
  await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      text,
    }),
  }).catch(() => undefined);
}

export async function downloadTelegramFile(
  botToken: string,
  fileId: string,
): Promise<{ base64: string; mimeType: string; sizeBytes: number } | { error: string }> {
  const fileMetaRes = await fetch(
    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
  );
  if (!fileMetaRes.ok) {
    return { error: 'Could not retrieve file metadata from Telegram.' };
  }
  const fileMeta = (await fileMetaRes.json()) as {
    ok: boolean;
    result?: { file_path?: string; file_size?: number };
  };
  const filePath = fileMeta.result?.file_path;
  const fileSize = fileMeta.result?.file_size ?? 0;
  if (!filePath) {
    return { error: 'Telegram did not provide a valid file path.' };
  }
  if (fileSize > MAX_IMAGE_BYTES) {
    return { error: 'Image is too large (max 10 MB).' };
  }

  const ext = filePath.split('.').pop()?.toLowerCase() ?? 'jpg';
  const mimeType =
    ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

  const fileRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
  if (!fileRes.ok) {
    return { error: 'Failed to download receipt image from Telegram.' };
  }

  const buf = new Uint8Array(await fileRes.arrayBuffer());
  if (buf.byteLength > MAX_IMAGE_BYTES) {
    return { error: 'Downloaded image exceeds 10 MB limit.' };
  }

  let binary = '';
  for (let i = 0; i < buf.byteLength; i++) {
    binary += String.fromCharCode(buf[i]);
  }
  return {
    base64: btoa(binary),
    mimeType,
    sizeBytes: buf.byteLength,
  };
}

export async function resolveLinkedUser(
  supabase: SupabaseClient,
  telegramUserId: number,
): Promise<{ userId: string; telegramUsername?: string } | null> {
  const { data } = await supabase
    .from('telegram_connections')
    .select('user_id, telegram_username, is_active')
    .eq('telegram_user_id', telegramUserId)
    .eq('is_active', true)
    .maybeSingle();

  if (!data) return null;
  await supabase
    .from('telegram_connections')
    .update({ last_interaction_at: new Date().toISOString() })
    .eq('telegram_user_id', telegramUserId);

  return {
    userId: data.user_id as string,
    telegramUsername: (data.telegram_username as string | null) ?? undefined,
  };
}
