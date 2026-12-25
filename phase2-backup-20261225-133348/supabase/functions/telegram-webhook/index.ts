// Supabase Edge Function: telegram-webhook
// Secure Telegram Bot Webhook handler with secret token verification, update_id replay protection,
// account linking, AI receipt analysis + confirmation callbacks, all bot commands, and CRUD.

import {
  answerCallbackQuery,
  createAdminClient,
  downloadTelegramFile,
  resolveLinkedUser,
  sendTelegramMessage,
  sha256Hex,
  verifyWebhookSecret,
} from '../_shared/telegram.ts';
import { extractReceiptFromBase64, type ExtractedReceiptData } from '../_shared/receiptExtractor.ts';
import {
  buildDailyReport,
  buildMonthlyReport,
  evaluateBudgetAlertsForUser,
  formatCurrency,
} from '../_shared/financeReports.ts';
import {
  buildCategoryKeyboard,
  validateTransactionAmount,
  decodeUuid,
} from '../_shared/telegramFlow.ts';

function formatReceiptPreview(d: ExtractedReceiptData): string {
  const itemsText =
    d.items.length > 0
      ? `\n\n<b>Items:</b>\n${d.items
        .slice(0, 8)
        .map((i) => `• ${i.name}${i.price !== undefined ? ` (${formatCurrency(i.price, d.currency)})` : ''}`)
        .join('\n')}`
      : '';
  const uncertainText =
    d.uncertainFields.length > 0
      ? `\n\n⚠️ <i>Uncertain fields: ${d.uncertainFields.join(', ')}. Tap Edit Details if needed.</i>`
      : '';

  return [
    '🧾 <b>EXPENSA — Receipt Analysis</b>',
    '',
    `<b>Merchant:</b> ${d.merchant ?? 'Unclear'}`,
    `<b>Amount:</b> ${d.amount !== null ? formatCurrency(d.amount, d.currency) : 'Unclear'}`,
    `<b>Category:</b> ${d.suggestedCategory ?? 'Uncategorized'}`,
    `<b>Date:</b> ${d.date ?? 'Unclear'}`,
    `<b>Payment:</b> ${d.paymentMethod ?? 'Unspecified'}`,
    d.tax ? `<b>Tax:</b> ${formatCurrency(d.tax, d.currency)}` : null,
    d.discount ? `<b>Discount:</b> ${formatCurrency(d.discount, d.currency)}` : null,
    d.notes ? `<b>Notes:</b> ${d.notes}` : null,
  ]
    .filter((x) => x !== null)
    .join('\n')
    .concat(itemsText, uncertainText);
}

function receiptKeyboard(pendingId: string) {
  return {
    inline_keyboard: [
      [
        { text: '✅ Confirm & Save', callback_data: `rcpt_confirm:${pendingId}` },
        { text: '✏️ Edit Details', callback_data: `rcpt_edit:${pendingId}` },
      ],
      [{ text: '❌ Cancel', callback_data: `rcpt_cancel:${pendingId}` }],
    ],
  };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  if (!verifyWebhookSecret(req)) {
    return new Response('Forbidden', { status: 403 });
  }

  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!botToken) {
    return new Response('Bot token not configured', { status: 500 });
  }

  try {
    const update = (await req.json()) as {
      update_id?: number;
      message?: {
        message_id: number;
        from?: { id: number; username?: string; first_name?: string };
        chat: { id: number };
        text?: string;
        photo?: Array<{ file_id: string; file_size?: number }>;
      };
      callback_query?: {
        id: string;
        from: { id: number };
        message?: { chat: { id: number } };
        data?: string;
      };
    };

    const supabase = createAdminClient();

    // 1. Replay / duplicate update_id protection
    if (typeof update.update_id === 'number') {
      const tgUid = update.message?.from?.id ?? update.callback_query?.from?.id ?? null;
      const { error: replayErr } = await supabase.from('telegram_processed_updates').insert({
        update_id: update.update_id,
        telegram_user_id: tgUid,
      });
      if (replayErr) {
        return new Response('OK', { status: 200 });
      }
    }

    // 2. Inline Keyboard Callbacks
    if (update.callback_query) {
      const cq = update.callback_query;
      const tgUserId = cq.from.id;
      const chatId = cq.message?.chat.id ?? tgUserId;
      const dataStr = cq.data ?? '';
      const linked = await resolveLinkedUser(supabase, tgUserId);

      if (!linked) {
        await answerCallbackQuery(botToken, cq.id, 'Account not linked.');
        await sendTelegramMessage(
          botToken,
          chatId,
          '🔒 Please link your EXPENSA account in Settings -> Telegram Assistant first.',
        );
        return new Response('OK', { status: 200 });
      }

      const [action, targetId, extra] = dataStr.split(':');

      if (action === 'rcpt_confirm' && targetId) {
        const { data: pending } = await supabase
          .from('telegram_pending_receipts')
          .select('*')
          .eq('id', targetId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .maybeSingle();

        if (!pending) {
          await answerCallbackQuery(botToken, cq.id, 'Receipt not found.');
          return new Response('OK', { status: 200 });
        }
        if (pending.status === 'confirmed') {
          await answerCallbackQuery(botToken, cq.id, 'Already saved.');
          return new Response('OK', { status: 200 });
        }
        if (new Date(pending.expires_at).getTime() < Date.now()) {
          await supabase
            .from('telegram_pending_receipts')
            .update({ status: 'expired' })
            .eq('id', pending.id);
          await answerCallbackQuery(botToken, cq.id, 'Confirmation expired.');
          await sendTelegramMessage(botToken, chatId, '⏱️ This receipt confirmation expired. Please send the photo again.');
          return new Response('OK', { status: 200 });
        }

        const extracted = pending.extracted_data as ExtractedReceiptData;
        if (!extracted.amount || extracted.amount <= 0) {
          await answerCallbackQuery(botToken, cq.id, 'Please set a valid amount first.');
          await sendTelegramMessage(botToken, chatId, '⚠️ Amount is unclear. Tap <b>Edit Details</b> to set the amount.');
          return new Response('OK', { status: 200 });
        }

        const [{ data: wallets }, { data: cats }, { data: profile }] = await Promise.all([
          supabase.from('wallets').select('id, balance').eq('user_id', linked.userId).order('sort_order').limit(1),
          supabase.from('categories').select('id, name').eq('user_id', linked.userId).eq('type', 'expense'),
          supabase.from('profiles').select('currency').eq('id', linked.userId).maybeSingle(),
        ]);

        const wallet = wallets?.[0];
        if (!wallet) {
          await answerCallbackQuery(botToken, cq.id, 'No wallet found.');
          return new Response('OK', { status: 200 });
        }

        const matchedCat = (cats ?? []).find(
          (c) =>
            extracted.suggestedCategory &&
            (c.name as string).toLowerCase().includes(extracted.suggestedCategory.toLowerCase()),
        );
        const dateStr = extracted.date ?? new Date().toISOString().slice(0, 10);
        const { data: tx } = await supabase
          .from('transactions')
          .insert({
            user_id: linked.userId,
            type: 'expense',
            amount: extracted.amount,
            description: extracted.merchant ?? 'Receipt Expense',
            category_id: matchedCat?.id ?? null,
            wallet_id: wallet.id,
            occurred_at: `${dateStr}T12:00:00.000Z`,
            memo: extracted.paymentMethod ? `Paid via ${extracted.paymentMethod}` : extracted.notes ?? null,
          })
          .select()
          .single();

        if (tx) {
          await supabase
            .from('wallets')
            .update({ balance: Number(wallet.balance) - extracted.amount })
            .eq('id', wallet.id);
          await supabase
            .from('telegram_pending_receipts')
            .update({ status: 'confirmed', transaction_id: tx.id })
            .eq('id', pending.id);

          const currency = (profile?.currency as string) ?? 'INR';
          await answerCallbackQuery(botToken, cq.id, 'Transaction saved!');
          await sendTelegramMessage(
            botToken,
            chatId,
            `✅ <b>Saved to EXPENSA</b>\n${extracted.merchant ?? 'Expense'}: ${formatCurrency(extracted.amount, currency)}\nRef: <code>${tx.id}</code>`,
          );

          const alerts = await evaluateBudgetAlertsForUser(
            supabase,
            linked.userId,
            dateStr.slice(0, 7),
            currency,
          );
          for (const alert of alerts) {
            await sendTelegramMessage(botToken, chatId, alert);
          }
        }
        return new Response('OK', { status: 200 });
      }

      if (action === 'rcpt_cancel' && targetId) {
        await supabase
          .from('telegram_pending_receipts')
          .update({ status: 'cancelled' })
          .eq('id', targetId)
          .eq('user_id', linked.userId);
        await answerCallbackQuery(botToken, cq.id, 'Cancelled');
        await sendTelegramMessage(botToken, chatId, '❌ Receipt discarded.');
        return new Response('OK', { status: 200 });
      }

      if (action === 'rcpt_edit' && targetId) {
        await answerCallbackQuery(botToken, cq.id);
        await sendTelegramMessage(botToken, chatId, 'Select a field to edit:', {
          inline_keyboard: [
            [
              { text: 'Amount', callback_data: `rcpt_field:${targetId}:amount` },
              { text: 'Merchant', callback_data: `rcpt_field:${targetId}:merchant` },
              { text: 'Category', callback_data: `rcpt_field:${targetId}:category` },
            ],
            [
              { text: 'Date', callback_data: `rcpt_field:${targetId}:date` },
              { text: 'Payment', callback_data: `rcpt_field:${targetId}:payment` },
              { text: 'Notes', callback_data: `rcpt_field:${targetId}:notes` },
            ],
          ],
        });
        return new Response('OK', { status: 200 });
      }

      if (action === 'rcpt_field' && targetId && extra) {
        await supabase
          .from('telegram_pending_receipts')
          .update({ status: 'editing', editing_field: extra })
          .eq('id', targetId)
          .eq('user_id', linked.userId);
        await answerCallbackQuery(botToken, cq.id);
        await sendTelegramMessage(
          botToken,
          chatId,
          `✏️ Reply with the new <b>${extra}</b>${extra === 'date' ? ' (YYYY-MM-DD)' : ''}:`,
        );
        return new Response('OK', { status: 200 });
      }

      if (action === 'act_confirm' && targetId) {
        const { data: act } = await supabase
          .from('telegram_pending_actions')
          .select('*')
          .eq('id', targetId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .maybeSingle();

        if (!act || new Date(act.expires_at).getTime() < Date.now()) {
          await answerCallbackQuery(botToken, cq.id, 'Action expired.');
          return new Response('OK', { status: 200 });
        }

        const p = act.payload as Record<string, unknown>;
        if (act.action_type === 'disconnect') {
          await supabase.from('telegram_connections').delete().eq('user_id', linked.userId);
          await supabase.from('telegram_pending_actions').delete().eq('id', act.id);
          await answerCallbackQuery(botToken, cq.id, 'Disconnected');
          await sendTelegramMessage(botToken, chatId, '🔌 Disconnected from EXPENSA.');
        } else if (act.action_type === 'delete' && p.transactionId) {
          const { data: tx } = await supabase
            .from('transactions')
            .select('*')
            .eq('id', p.transactionId)
            .eq('user_id', linked.userId)
            .maybeSingle();
          if (tx) {
            await supabase.from('transactions').delete().eq('id', tx.id).eq('user_id', linked.userId);
            const { data: w } = await supabase
              .from('wallets')
              .select('balance')
              .eq('id', tx.wallet_id)
              .maybeSingle();
            if (w) {
              const delta = tx.type === 'income' ? -Number(tx.amount) : Number(tx.amount);
              await supabase
                .from('wallets')
                .update({ balance: Number(w.balance) + delta })
                .eq('id', tx.wallet_id);
            }
          }
          await supabase.from('telegram_pending_actions').delete().eq('id', act.id);
          await answerCallbackQuery(botToken, cq.id, 'Deleted');
          await sendTelegramMessage(botToken, chatId, '🗑️ Transaction deleted and balance updated.');
        } else if (act.action_type === 'add') {
          const { data: result, error: confirmError } = await supabase.rpc(
            'confirm_telegram_transaction',
            {
              p_action_id: act.id,
              p_user_id: linked.userId,
              p_telegram_user_id: tgUserId,
            },
          );

          if (confirmError || !result?.success) {
            console.error(
              'Telegram transaction confirmation failed:',
              confirmError,
            );

            await answerCallbackQuery(
              botToken,
              cq.id,
              confirmError?.message?.toLowerCase().includes('expired')
                ? 'Confirmation expired.'
                : 'Could not save. Please try again.',
            );

            await sendTelegramMessage(
              botToken,
              chatId,
              'Transaction was not saved. Please check your wallet and try again.',
            );

            return new Response('OK', { status: 200 });
          }

          await answerCallbackQuery(botToken, cq.id, 'Saved!');

          await sendTelegramMessage(
            botToken,
            chatId,
            result.type === 'income'
              ? 'Income saved to EXPENSA. Wallet balance increased.'
              : 'Expense saved to EXPENSA.',
          );
        } else if (act.action_type === 'edit' && p.transactionId) {
          const patch: Record<string, unknown> = {};
          if (p.amount) patch.amount = Number(p.amount);
          if (p.description) patch.description = String(p.description);
          await supabase
            .from('transactions')
            .update(patch)
            .eq('id', p.transactionId)
            .eq('user_id', linked.userId);
          await supabase.from('telegram_pending_actions').delete().eq('id', act.id);
          await answerCallbackQuery(botToken, cq.id, 'Updated!');
          await sendTelegramMessage(botToken, chatId, '✅ Transaction updated.');
        }
        return new Response('OK', { status: 200 });
      }

      if (action === 'act_cancel' && targetId) {
        await supabase
          .from('telegram_pending_actions')
          .delete()
          .eq('id', targetId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId);

        await answerCallbackQuery(botToken, cq.id, 'Cancelled');
        await sendTelegramMessage(botToken, chatId, 'Cancelled.');
        return new Response('OK', { status: 200 });
      }

      if (action === 'tx_cat_page' && targetId) {
        const page = Number(extra ?? '0');
        const { data: act } = await supabase
          .from('telegram_pending_actions')
          .select('*')
          .eq('id', targetId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('action_type', 'add')
          .maybeSingle();

        if (!act || new Date(act.expires_at).getTime() <= Date.now()) {
          await answerCallbackQuery(botToken, cq.id, 'Session expired.');
          await sendTelegramMessage(botToken, chatId, '⏱️ This session expired. Send /add or /income to start again.');
          return new Response('OK', { status: 200 });
        }

        const p = act.payload as Record<string, unknown>;
        const txType = p.type === 'income' ? 'income' : 'expense';
        const { data: cats } = await supabase
          .from('categories')
          .select('id, name')
          .eq('user_id', linked.userId)
          .eq('type', txType)
          .order('sort_order')
          .order('name');

        await answerCallbackQuery(botToken, cq.id);
        await sendTelegramMessage(
          botToken,
          chatId,
          `Choose ${txType === 'income' ? 'an income' : 'an expense'} category:`,
          buildCategoryKeyboard((cats ?? []) as { id: string; name: string }[], act.id as string, Number.isFinite(page) ? page : 0),
        );
        return new Response('OK', { status: 200 });
      }

     
      if (action === 'tx_cat' && targetId && extra) {
        const decodedActionId = decodeUuid(targetId);
        const decodedCategoryId = decodeUuid(extra);

        if (!decodedActionId || !decodedCategoryId) {
          await answerCallbackQuery(
            botToken,
            cq.id,
            'Invalid category selection.',
          );
          return new Response('OK', { status: 200 });
        }

        const { data: act, error: actionError } = await supabase
          .from('telegram_pending_actions')
          .select('*')
          .eq('id', decodedActionId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('action_type', 'add')
          .maybeSingle();

        if (actionError || !act || new Date(act.expires_at).getTime() <= Date.now()) {
          await answerCallbackQuery(botToken, cq.id, 'Session expired.');
          await sendTelegramMessage(
            botToken,
            chatId,
            'This session expired. Send /add or /income to start again.',
          );
          return new Response('OK', { status: 200 });
        }

        const p = act.payload as Record<string, unknown>;

        if (p.step !== 'awaiting_category') {
          await answerCallbackQuery(botToken, cq.id, 'Already selected.');
          return new Response('OK', { status: 200 });
        }

        const txType = p.type === 'income' ? 'income' : 'expense';

        const { data: cat, error: categoryError } = await supabase
          .from('categories')
          .select('id, name, type')
          .eq('id', decodedCategoryId)
          .eq('user_id', linked.userId)
          .eq('type', txType)
          .maybeSingle();

        if (categoryError) {
          await answerCallbackQuery(botToken, cq.id, 'Could not verify category.');
          return new Response('OK', { status: 200 });
        }

        if (!cat) {
          const { data: freshCats } = await supabase
            .from('categories')
            .select('id, name')
            .eq('user_id', linked.userId)
            .eq('type', txType)
            .order('sort_order')
            .order('name');

          await answerCallbackQuery(botToken, cq.id, 'Category no longer available.');
          await sendTelegramMessage(
            botToken,
            chatId,
            `That category is no longer available. Choose ${txType === 'income' ? 'an income' : 'an expense'} category:`,
            buildCategoryKeyboard(
              (freshCats ?? []) as { id: string; name: string }[],
              act.id as string,
              0,
            ),
          );
          return new Response('OK', { status: 200 });
        }

        // Atomically advance only if the action is still awaiting_category.
        const { data: updatedAction, error: updateError } = await supabase
          .from('telegram_pending_actions')
          .update({
            payload: {
              step: 'awaiting_amount',
              type: txType,
              categoryId: cat.id,
              categoryName: cat.name,
              description: cat.name,
            },
            expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          })
          .eq('id', decodedActionId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
                    .contains('payload', { step: 'awaiting_category' })
          .gt('expires_at', new Date().toISOString())
          .select('id')
          .maybeSingle();

        if (updateError || !updatedAction) {
          await answerCallbackQuery(botToken, cq.id, 'Already selected or session expired.');
          return new Response('OK', { status: 200 });
        }

        await answerCallbackQuery(botToken, cq.id);
        await sendTelegramMessage(
          botToken,
          chatId,
          `Enter amount for <b>${cat.name}</b>:`,
        );
        return new Response('OK', { status: 200 });
      }

        

      if (action === 'tx_cat_other' && targetId) {
  const now = new Date().toISOString();

  const { data: act } = await supabase
    .from('telegram_pending_actions')
    .select('*')
    .eq('id', targetId)
    .eq('user_id', linked.userId)
    .eq('telegram_user_id', tgUserId)
    .eq('action_type', 'add')
    .gt('expires_at', now)
    .maybeSingle();

  if (!act) {
    await answerCallbackQuery(botToken, cq.id, 'Session expired.');
    await sendTelegramMessage(
      botToken,
      chatId,
      'This session expired. Send /add or /income to start again.',
    );
    return new Response('OK', { status: 200 });
  }

  const p = act.payload as Record<string, unknown>;

  if (p.step !== 'awaiting_category') {
    await answerCallbackQuery(botToken, cq.id, 'Already selected.');
    return new Response('OK', { status: 200 });
  }

  const txType = p.type === 'income' ? 'income' : 'expense';

  const { data: updatedAction, error: updateError } = await supabase
    .from('telegram_pending_actions')
    .update({
      payload: {
        step: 'awaiting_custom_desc',
        type: txType,
        categoryId: null,
      },
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    })
    .eq('id', targetId)
    .eq('user_id', linked.userId)
    .eq('telegram_user_id', tgUserId)
    .eq('action_type', 'add')
    .contains('payload', { step: 'awaiting_category' })
    .gt('expires_at', now)
    .select('id')
    .maybeSingle();

  if (updateError || !updatedAction) {
    await answerCallbackQuery(
      botToken,
      cq.id,
      'Already selected or session expired.',
    );
    return new Response('OK', { status: 200 });
  }

  await answerCallbackQuery(botToken, cq.id);
  await sendTelegramMessage(
    botToken,
    chatId,
    `Type a description for this ${txType}:`,
  );
  return new Response('OK', { status: 200 });
}

      if (action === 'tx_undo' && targetId) {
        const { data: undoRes, error: undoErr } = await supabase.rpc('undo_telegram_transaction', {
          p_undo_token: targetId,
          p_user_id: linked.userId,
          p_telegram_user_id: tgUserId,
        });

        if (undoErr) {
          console.error('Telegram undo failed:', undoErr);
          await answerCallbackQuery(botToken, cq.id, 'Could not undo transaction.');
          await sendTelegramMessage(botToken, chatId, '⚠️ Unable to reverse transaction safely.');
          return new Response('OK', { status: 200 });
        }

        if (undoRes?.success) {
          await answerCallbackQuery(botToken, cq.id, 'Transaction reversed.');
          await sendTelegramMessage(
            botToken,
            chatId,
            '↩ Transaction reversed successfully.\nWallet balance restored.',
          );
          return new Response('OK', { status: 200 });
        }

        const msgText = String(undoRes?.message ?? 'Undo failed.');
        await answerCallbackQuery(botToken, cq.id, msgText);
        await sendTelegramMessage(botToken, chatId, msgText);
        return new Response('OK', { status: 200 });
      }

      await answerCallbackQuery(botToken, cq.id);
      return new Response('OK', { status: 200 });
    }

    // 3. Incoming Messages (Commands, Edits, or Photos)
    const msg = update.message;
    if (!msg || !msg.from) return new Response('OK', { status: 200 });

    const tgUserId = msg.from.id;
    const chatId = msg.chat.id;
    const text = (msg.text ?? '').trim();

    // Handle /start <token> for account linking
    if (text.startsWith('/start')) {
      const token = text.split(/\s+/)[1]?.trim();
      if (!token) {
        await sendTelegramMessage(
          botToken,
          chatId,
          '👋 <b>Welcome to EXPENSA AI Assistant!</b>\n\nSend receipt photos for instant AI extraction, track budgets, and query reports.\n\nTo link your account, open <b>EXPENSA -> Settings -> Telegram Assistant -> Connect Telegram</b>.',
        );
        return new Response('OK', { status: 200 });
      }

      const tokenHash = await sha256Hex(token);
      const { data: linkRow } = await supabase
        .from('telegram_link_tokens')
        .select('*')
        .eq('token_hash', tokenHash)
        .is('used_at', null)
        .maybeSingle();

      if (!linkRow || new Date(linkRow.expires_at).getTime() < Date.now()) {
        await sendTelegramMessage(
          botToken,
          chatId,
          '❌ Invalid or expired linking token. Please generate a new one in EXPENSA Settings.',
        );
        return new Response('OK', { status: 200 });
      }

      // Prevent one Telegram account from linking to multiple EXPENSA accounts
      const { data: existingTg } = await supabase
        .from('telegram_connections')
        .select('user_id')
        .eq('telegram_user_id', tgUserId)
        .maybeSingle();

      if (existingTg && existingTg.user_id !== linkRow.user_id) {
        await sendTelegramMessage(
          botToken,
          chatId,
          '⚠️ This Telegram account is already linked to another EXPENSA account. Disconnect it first.',
        );
        return new Response('OK', { status: 200 });
      }

      await supabase.from('telegram_connections').upsert(
        {
          user_id: linkRow.user_id,
          telegram_user_id: tgUserId,
          telegram_username: msg.from.username ?? null,
          telegram_first_name: msg.from.first_name ?? null,
          is_active: true,
          connected_at: new Date().toISOString(),
          last_interaction_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );

      await supabase
        .from('telegram_link_tokens')
        .update({ used_at: new Date().toISOString() })
        .eq('id', linkRow.id);

      await sendTelegramMessage(
        botToken,
        chatId,
        '✅ <b>EXPENSA Linked!</b>\nSend a receipt photo anytime or type /help to see available commands.',
      );
      return new Response('OK', { status: 200 });
    }

    const linked = await resolveLinkedUser(supabase, tgUserId);
    if (!linked) {
      await sendTelegramMessage(
        botToken,
        chatId,
        '🔒 Your Telegram account is not linked. Open <b>EXPENSA -> Settings -> Telegram Assistant</b> to connect.',
      );
      return new Response('OK', { status: 200 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('currency, timezone')
      .eq('id', linked.userId)
      .maybeSingle();
    const currency = (profile?.currency as 'INR' | 'USD' | 'EUR' | 'GBP') ?? 'INR';

    // Handle Receipt Photo Upload
    if (msg.photo && msg.photo.length > 0) {
      const { data: prefs } = await supabase
        .from('telegram_notification_preferences')
        .select('receipt_enabled')
        .eq('user_id', linked.userId)
        .maybeSingle();
      if (prefs && prefs.receipt_enabled === false) {
        await sendTelegramMessage(botToken, chatId, 'ℹ️ Receipt AI analysis is disabled in your EXPENSA Settings.');
        return new Response('OK', { status: 200 });
      }

      const largest = msg.photo[msg.photo.length - 1];
      const downloaded = await downloadTelegramFile(botToken, largest.file_id);
      if ('error' in downloaded) {
        await sendTelegramMessage(botToken, chatId, `❌ ${downloaded.error}`);
        return new Response('OK', { status: 200 });
      }

      const { data: cats } = await supabase
        .from('categories')
        .select('name')
        .eq('user_id', linked.userId)
        .eq('type', 'expense');
      const catNames = (cats ?? []).map((c) => c.name as string);

      const extraction = await extractReceiptFromBase64(
        downloaded.base64,
        downloaded.mimeType,
        catNames,
        currency,
      );
      if (extraction.error || !extraction.data) {
        await sendTelegramMessage(botToken, chatId, `❌ ${extraction.error || 'Could not analyze receipt.'}`);
        return new Response('OK', { status: 200 });
      }

      const idempotencyKey = `tg-${update.update_id ?? msg.message_id}`;
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      const { data: pending } = await supabase
        .from('telegram_pending_receipts')
        .insert({
          user_id: linked.userId,
          telegram_user_id: tgUserId,
          source: 'telegram',
          extracted_data: extraction.data,
          uncertain_fields: extraction.data.uncertainFields,
          status: 'pending',
          idempotency_key: idempotencyKey,
          expires_at: expiresAt,
        })
        .select()
        .single();

      if (pending) {
        await sendTelegramMessage(
          botToken,
          chatId,
          formatReceiptPreview(extraction.data),
          receiptKeyboard(pending.id as string),
        );
      }
      return new Response('OK', { status: 200 });
    }

    // Handle active receipt field edit reply
    if (text && !text.startsWith('/')) {
      const { data: editingReceipt } = await supabase
        .from('telegram_pending_receipts')
        .select('*')
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId)
        .eq('status', 'editing')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (editingReceipt && editingReceipt.editing_field) {
        const d = { ...(editingReceipt.extracted_data as ExtractedReceiptData) };
        const field = editingReceipt.editing_field as string;
        if (field === 'amount') {
          const val = Number(text.replace(/[^0-9.]/g, ''));
          if (!Number.isFinite(val) || val <= 0) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Please enter a valid positive number.');
            return new Response('OK', { status: 200 });
          }
          d.amount = val;
        } else if (field === 'merchant') d.merchant = text;
        else if (field === 'category') d.suggestedCategory = text;
        else if (field === 'date') {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Please enter date as YYYY-MM-DD.');
            return new Response('OK', { status: 200 });
          }
          d.date = text;
        } else if (field === 'payment') d.paymentMethod = text;
        else if (field === 'notes') d.notes = text;

        d.uncertainFields = d.uncertainFields.filter((f) => f !== field);

        await supabase
          .from('telegram_pending_receipts')
          .update({ extracted_data: d, uncertain_fields: d.uncertainFields, status: 'pending', editing_field: null })
          .eq('id', editingReceipt.id);

        await sendTelegramMessage(
          botToken,
          chatId,
          formatReceiptPreview(d),
          receiptKeyboard(editingReceipt.id as string),
        );
        return new Response('OK', { status: 200 });
      }

      // Handle interactive /add or /income step replies (custom description or amount)
      const { data: activeAdd } = await supabase
        .from('telegram_pending_actions')
        .select('*')
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId)
        .eq('action_type', 'add')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (activeAdd) {
        if (new Date(activeAdd.expires_at).getTime() <= Date.now()) {
          await supabase.from('telegram_pending_actions').delete().eq('id', activeAdd.id);
          await sendTelegramMessage(botToken, chatId, '⏱️ This transaction session expired. Send /add or /income to start again.');
          return new Response('OK', { status: 200 });
        }

        const p = activeAdd.payload as Record<string, unknown>;
        const txType = p.type === 'income' ? 'income' : 'expense';

        if (p.step === 'awaiting_custom_desc') {
          const desc = text.slice(0, 120).trim();
          if (!desc) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Please type a valid description.');
            return new Response('OK', { status: 200 });
          }
          await supabase
            .from('telegram_pending_actions')
            .update({
              payload: { step: 'awaiting_amount', type: txType, categoryId: null, description: desc },
              expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            })
            .eq('id', activeAdd.id);
          await sendTelegramMessage(botToken, chatId, `Enter amount for <b>${desc}</b>:`);
          return new Response('OK', { status: 200 });
        }

        if (p.step === 'awaiting_amount') {
          const parsedAmt = validateTransactionAmount(text);
          if (!parsedAmt.ok) {
            await sendTelegramMessage(botToken, chatId, `⚠️ ${parsedAmt.error}`);
            return new Response('OK', { status: 200 });
          }

          const categoryId = typeof p.categoryId === 'string' && p.categoryId ? p.categoryId : null;
          let description = String(p.description ?? (txType === 'income' ? 'Income' : 'Expense'));

          if (categoryId) {
            const { data: catCheck } = await supabase
              .from('categories')
              .select('id, name')
              .eq('id', categoryId)
              .eq('user_id', linked.userId)
              .eq('type', txType)
              .maybeSingle();
            if (!catCheck) {
              const { data: freshCats } = await supabase
                .from('categories')
                .select('id, name')
                .eq('user_id', linked.userId)
                .eq('type', txType)
                .order('sort_order')
                .order('name');
              await supabase
                .from('telegram_pending_actions')
                .update({ payload: { step: 'awaiting_category', type: txType } })
                .eq('id', activeAdd.id);
              await sendTelegramMessage(
                botToken,
                chatId,
                '⚠️ The selected category was removed or changed. Please choose again:',
                buildCategoryKeyboard((freshCats ?? []) as { id: string; name: string }[], activeAdd.id as string, 0),
              );
              return new Response('OK', { status: 200 });
            }
            description = catCheck.name as string;
          }

          await supabase
            .from('telegram_pending_actions')
            .update({
              payload: {
                step: 'awaiting_confirm',
                type: txType,
                amount: parsedAmt.amount,
                description,
                categoryId,
              },
              expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            })
            .eq('id', activeAdd.id);

          const { data: prefRow } = await supabase
            .from('telegram_notification_preferences')
            .select('transaction_confirmation_enabled')
            .eq('user_id', linked.userId)
            .maybeSingle();
          const confirmEnabled = prefRow?.transaction_confirmation_enabled ?? true;

          if (!confirmEnabled) {
            const { data: instantRes, error: instantErr } = await supabase.rpc(
              'save_telegram_transaction_instant',
              {
                p_action_id: activeAdd.id,
                p_user_id: linked.userId,
                p_telegram_user_id: tgUserId,
              },
            );
            if (instantErr || !instantRes?.success) {
              await sendTelegramMessage(
                botToken,
                chatId,
                'Transaction was not saved. Please check your wallet and try again.',
              );
              return new Response('OK', { status: 200 });
            }
            await sendTelegramMessage(
              botToken,
              chatId,
              `✅ ${txType === 'income' ? 'Income' : 'Expense'} saved successfully!\n\n<b>${description}</b> · ${formatCurrency(parsedAmt.amount, currency)}`,
              {
                inline_keyboard: [
                  [{ text: '↩ Undo', callback_data: `tx_undo:${instantRes.undo_token}` }],
                ],
              },
            );
            return new Response('OK', { status: 200 });
          }

          await sendTelegramMessage(
            botToken,
            chatId,
            `${txType === 'income' ? 'Income' : 'Expense'}: <b>${description}</b>\nAmount: <b>${formatCurrency(parsedAmt.amount, currency)}</b>`,
            {
              inline_keyboard: [
                [
                  { text: 'Confirm', callback_data: `act_confirm:${activeAdd.id}` },
                  { text: 'Cancel', callback_data: `act_cancel:${activeAdd.id}` },
                ],
              ],
            },
          );
          return new Response('OK', { status: 200 });
        }
      }
    }

    // Command Router
    const [cmd, ...args] = text.split(/\s+/);

    if (cmd === '/help') {
      await sendTelegramMessage(
        botToken,
        chatId,
        [
          '🤖 <b>EXPENSA Bot Commands</b>',
          '/balance — Current wallet balances',
          '/today — Today’s expense summary',
          '/month — Current month income & expenses',
          '/budget — Budget utilization',
          '/recent — Recent transactions',
          '/category — Category spending summary',
          '/add amount category description — Add expense',
          '/income amount description — Add income',
          '/edit transaction_id amount description — Edit transaction',
          '/delete transaction_id — Delete transaction',
          '/cancel — Cancel pending action',
          '/disconnect — Disconnect Telegram',
          '\n📸 Or simply send any <b>receipt photo</b>!',
        ].join('\n'),
      );
    } else if (cmd === '/balance') {
      const { data: wallets } = await supabase
        .from('wallets')
        .select('name, balance')
        .eq('user_id', linked.userId)
        .order('sort_order');
      const total = (wallets ?? []).reduce((s, w) => s + Number(w.balance), 0);
      const list = (wallets ?? [])
        .map((w) => `• ${w.name}: ${formatCurrency(Number(w.balance), currency)}`)
        .join('\n');
      await sendTelegramMessage(
        botToken,
        chatId,
        `💰 <b>Total Balance: ${formatCurrency(total, currency)}</b>\n\n${list || 'No wallets found.'}`,
      );
    } else if (cmd === '/today') {
      const report = await buildDailyReport(
        supabase,
        linked.userId,
        currency,
        new Date().toISOString().slice(0, 10),
      );
      await sendTelegramMessage(botToken, chatId, report);
    } else if (cmd === '/month') {
      const report = await buildMonthlyReport(
        supabase,
        linked.userId,
        currency,
        new Date().toISOString().slice(0, 7),
      );
      await sendTelegramMessage(botToken, chatId, report);
    } else if (cmd === '/budget') {
      const monthKey = new Date().toISOString().slice(0, 7);
      const [{ data: budgets }, { data: cats }] = await Promise.all([
        supabase.from('budgets').select('category_id, amount').eq('user_id', linked.userId).eq('month_key', monthKey),
        supabase.from('categories').select('id, name').eq('user_id', linked.userId),
      ]);
      const catMap = new Map((cats ?? []).map((c) => [c.id as string, c.name as string]));
      const list = (budgets ?? [])
        .map((b) => `• ${catMap.get(b.category_id as string) ?? 'Budget'}: ${formatCurrency(Number(b.amount), currency)}`)
        .join('\n');
      await sendTelegramMessage(
        botToken,
        chatId,
        `📊 <b>Budgets (${monthKey})</b>\n\n${list || 'No budgets configured for this month.'}`,
      );
    } else if (cmd === '/recent') {
      const { data: txs } = await supabase
        .from('transactions')
        .select('id, type, amount, description, occurred_at')
        .eq('user_id', linked.userId)
        .order('occurred_at', { ascending: false })
        .limit(5);
      const list = (txs ?? [])
        .map(
          (t) =>
            `• ${String(t.occurred_at).slice(0, 10)} | ${t.description}: ${formatCurrency(Number(t.amount), currency)}\n  ID: <code>${t.id}</code>`,
        )
        .join('\n');
      await sendTelegramMessage(botToken, chatId, `🧾 <b>Recent Transactions</b>\n\n${list || 'No transactions found.'}`);
    } else if (cmd === '/category') {
      const monthKey = new Date().toISOString().slice(0, 7);
      const report = await buildMonthlyReport(supabase, linked.userId, currency, monthKey);
      await sendTelegramMessage(botToken, chatId, report);
    } else if (cmd === '/add' || cmd === '/income') {
      const isIncome = cmd === '/income';
      const txType = isIncome ? 'income' : 'expense';

      // Clear any stale pending add action to prevent duplicate interactions
      await supabase
        .from('telegram_pending_actions')
        .delete()
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId)
        .eq('action_type', 'add');

      // Interactive category button flow when /add or /income is sent without inline arguments
      if (args.length === 0) {
        const { data: categories } = await supabase
          .from('categories')
          .select('id, name')
          .eq('user_id', linked.userId)
          .eq('type', txType)
          .order('sort_order')
          .order('name');

        const { data: act, error: actionError } = await supabase
          .from('telegram_pending_actions')
          .insert({
            user_id: linked.userId,
            telegram_user_id: tgUserId,
            action_type: 'add',
            payload: { step: 'awaiting_category', type: txType },
            expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          })
          .select()
          .single();

        if (actionError) throw actionError;

        if (act) {
          await sendTelegramMessage(
            botToken,
            chatId,
            `Choose ${isIncome ? 'an income' : 'an expense'} category:`,
            buildCategoryKeyboard((categories ?? []) as { id: string; name: string }[], act.id as string, 0),
          );
        }
        return new Response('OK', { status: 200 });
      }

      const parsedAmt = validateTransactionAmount(args[0] ?? '');
      const catName = isIncome ? '' : (args[1] ?? '');
      const description = isIncome
        ? args.slice(1).join(' ').trim()
        : args.slice(2).join(' ').trim() || catName || 'Expense';

      if (!parsedAmt.ok || !description) {
        await sendTelegramMessage(
          botToken,
          chatId,
          isIncome
            ? 'Send <code>/income</code> for interactive categories, or <code>/income 2500 Salary</code>'
            : 'Send <code>/add</code> for interactive categories, or <code>/add 250 Food Lunch</code>',
        );
        return new Response('OK', { status: 200 });
      }
      const amt = parsedAmt.amount;

      const { data: categories } = await supabase
        .from('categories')
        .select('id, name')
        .eq('user_id', linked.userId)
        .eq('type', txType);

      const matchedCategory = (categories ?? []).find(
        (category) =>
          String(category.name).toLowerCase() === (isIncome ? description : catName).toLowerCase(),
      );

      const { data: act, error: actionError } = await supabase
        .from('telegram_pending_actions')
        .insert({
          user_id: linked.userId,
          telegram_user_id: tgUserId,
          action_type: 'add',
          payload: {
            step: 'awaiting_confirm',
            amount: amt,
            description,
            type: txType,
            categoryId: matchedCategory?.id ?? null,
          },
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        })
        .select()
        .single();

      if (actionError) throw actionError;

      const { data: prefRow } = await supabase
        .from('telegram_notification_preferences')
        .select('transaction_confirmation_enabled')
        .eq('user_id', linked.userId)
        .maybeSingle();
      const confirmEnabled = prefRow?.transaction_confirmation_enabled ?? true;

      if (act && !confirmEnabled) {
        const { data: instantRes, error: instantErr } = await supabase.rpc(
          'save_telegram_transaction_instant',
          {
            p_action_id: act.id,
            p_user_id: linked.userId,
            p_telegram_user_id: tgUserId,
          },
        );
        if (instantErr || !instantRes?.success) {
          await sendTelegramMessage(
            botToken,
            chatId,
            'Transaction was not saved. Please check your wallet and try again.',
          );
          return new Response('OK', { status: 200 });
        }
        await sendTelegramMessage(
          botToken,
          chatId,
          `✅ ${isIncome ? 'Income' : 'Expense'} saved successfully!\n\n<b>${description}</b> · ${formatCurrency(amt, currency)}`,
          {
            inline_keyboard: [
              [{ text: '↩ Undo', callback_data: `tx_undo:${instantRes.undo_token}` }],
            ],
          },
        );
        return new Response('OK', { status: 200 });
      }

      if (act) {
        await sendTelegramMessage(
          botToken,
          chatId,
          `${isIncome ? 'Income' : 'Expense'}: <b>${description}</b>\nAmount: <b>${formatCurrency(amt, currency)}</b>`,
          {
            inline_keyboard: [
              [
                { text: 'Confirm', callback_data: `act_confirm:${act.id}` },
                { text: 'Cancel', callback_data: `act_cancel:${act.id}` },
              ],
            ],
          },
        );
      }
    } else if (cmd === '/edit') {
      const txId = args[0];
      const newAmt = Number(args[1]);
      const newDesc = args.slice(2).join(' ');
      if (!txId || (!Number.isFinite(newAmt) && !newDesc)) {
        await sendTelegramMessage(botToken, chatId, 'Usage: <code>/edit &lt;transaction_id&gt; &lt;amount&gt; [description]</code>');
        return new Response('OK', { status: 200 });
      }
      const { data: tx } = await supabase
        .from('transactions')
        .select('*')
        .eq('id', txId)
        .eq('user_id', linked.userId)
        .maybeSingle();
      if (!tx) {
        await sendTelegramMessage(botToken, chatId, '❌ Transaction not found.');
        return new Response('OK', { status: 200 });
      }
      const { data: act } = await supabase
        .from('telegram_pending_actions')
        .insert({
          user_id: linked.userId,
          telegram_user_id: tgUserId,
          action_type: 'edit',
          payload: {
            transactionId: txId,
            amount: Number.isFinite(newAmt) && newAmt > 0 ? newAmt : undefined,
            description: newDesc || undefined,
          },
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        })
        .select()
        .single();
      if (act) {
        await sendTelegramMessage(
          botToken,
          chatId,
          `Confirm editing <b>${tx.description}</b>?`,
          {
            inline_keyboard: [
              [
                { text: '✅ Confirm Edit', callback_data: `act_confirm:${act.id}` },
                { text: '❌ Cancel', callback_data: `act_cancel:${act.id}` },
              ],
            ],
          },
        );
      }
    } else if (cmd === '/delete') {
      const txId = args[0];
      if (!txId) {
        await sendTelegramMessage(botToken, chatId, 'Usage: <code>/delete &lt;transaction_id&gt;</code>');
        return new Response('OK', { status: 200 });
      }
      const { data: tx } = await supabase
        .from('transactions')
        .select('id, description, amount')
        .eq('id', txId)
        .eq('user_id', linked.userId)
        .maybeSingle();
      if (!tx) {
        await sendTelegramMessage(botToken, chatId, '❌ Transaction not found.');
        return new Response('OK', { status: 200 });
      }
      const { data: act } = await supabase
        .from('telegram_pending_actions')
        .insert({
          user_id: linked.userId,
          telegram_user_id: tgUserId,
          action_type: 'delete',
          payload: { transactionId: tx.id },
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        })
        .select()
        .single();
      if (act) {
        await sendTelegramMessage(
          botToken,
          chatId,
          `⚠️ Delete <b>${tx.description}</b> (${formatCurrency(Number(tx.amount), currency)})?`,
          {
            inline_keyboard: [
              [
                { text: '🗑️ Confirm Delete', callback_data: `act_confirm:${act.id}` },
                { text: '❌ Cancel', callback_data: `act_cancel:${act.id}` },
              ],
            ],
          },
        );
      }
    } else if (cmd === '/cancel') {
      await supabase
        .from('telegram_pending_actions')
        .delete()
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId);
      await supabase
        .from('telegram_pending_receipts')
        .update({ status: 'cancelled' })
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId)
        .in('status', ['pending', 'editing']);
      await sendTelegramMessage(botToken, chatId, '❌ Active interactions cancelled.');
    } else if (cmd === '/disconnect') {
      const { data: act } = await supabase
        .from('telegram_pending_actions')
        .insert({
          user_id: linked.userId,
          telegram_user_id: tgUserId,
          action_type: 'disconnect',
          payload: {},
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        })
        .select()
        .single();
      if (act) {
        await sendTelegramMessage(
          botToken,
          chatId,
          '🔌 Disconnect this Telegram account from EXPENSA?',
          {
            inline_keyboard: [
              [
                { text: '🔌 Confirm Disconnect', callback_data: `act_confirm:${act.id}` },
                { text: '❌ Cancel', callback_data: `act_cancel:${act.id}` },
              ],
            ],
          },
        );
      }
    } else {
      await sendTelegramMessage(botToken, chatId, 'Type /help to see commands or send a receipt photo.');
    }

    return new Response('OK', { status: 200 });
  } catch (err) {
    console.error('Webhook error:', err);
    return new Response('OK', { status: 200 });
  }
});
