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
  finalizeBudgetAlert,
  formatCurrency,
} from '../_shared/financeReports.ts';
import {
  buildCategoryKeyboard,
  buildWalletKeyboard,
  deduplicateCategories,
  escapeTelegramHtml,
  isPlainObjectPayload,
  parsePageNumber,
  parseTelegramTransactionCommand,
  parseTransactionType,
  validateTransactionAmount,
  decodeUuid,
  encodeUuid,
  type TelegramTypedCategoryOption,
} from '../_shared/telegramFlow.ts';
import {
  downloadTelegramAudio,
  extractVoiceTransaction,
  transcribeTelegramVoice,
} from '../_shared/telegramVoice.ts';
import { getLocalDateTimeParts, resolveVoiceDateTime, normalizeLocalTime, isValidLocalDate } from '../_shared/telegramDateTime.ts';
import {
  resolveOrCreateReceiptCategory,
  resolveOrCreateVoiceCategory,
  type CategoryRecord,
} from '../_shared/aiCategoryResolver.ts';

function formatReceiptPreview(d: ExtractedReceiptData): string {
  const itemsText =
    d.items.length > 0
      ? `\n\n<b>Items:</b>\n${d.items
        .slice(0, 8)
        .map((i) => `• ${escapeTelegramHtml(i.name)}${i.price !== undefined ? ` (${formatCurrency(i.price, d.currency)})` : ''}`)
        .join('\n')}`
      : '';
  const uncertainText =
    d.uncertainFields.length > 0
      ? `\n\n⚠️ <i>Uncertain fields: ${d.uncertainFields.map(escapeTelegramHtml).join(', ')}. Tap Edit Details if needed.</i>`
      : '';

  return [
    '🧾 <b>EXPENSA — Receipt Analysis</b>',
    '',
    `<b>Merchant:</b> ${escapeTelegramHtml(d.merchant ?? 'Unclear')}`,
    `<b>Amount:</b> ${d.amount !== null ? formatCurrency(d.amount, d.currency) : 'Unclear'}`,
    `<b>Category:</b> ${escapeTelegramHtml(String(d.categoryName ?? d.suggestedCategory ?? 'Uncategorized'))}${d.categoryCreatedByAi ? ' <i>(AI Created)</i>' : ''}`,
    `<b>Date:</b> ${escapeTelegramHtml(d.date ?? 'Unclear')}`,
    `<b>Time:</b> ${escapeTelegramHtml(d.time ?? 'Unclear')}`,
    `<b>Payment:</b> ${escapeTelegramHtml(d.paymentMethod ?? 'Unspecified')}`,
    d.tax ? `<b>Tax:</b> ${formatCurrency(d.tax, d.currency)}` : null,
    d.discount ? `<b>Discount:</b> ${formatCurrency(d.discount, d.currency)}` : null,
    d.notes ? `<b>Notes:</b> ${escapeTelegramHtml(d.notes)}` : null,
  ]
    .filter((x) => x !== null)
    .join('\n')
    .concat(itemsText, uncertainText);
}

function generateUndoToken(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function formatTelegramTxSummary(params: {
  txType: 'income' | 'expense';
  description: string;
  categoryName?: string | null;
  walletName?: string | null;
  amount: number;
  currency: string;
}): string {
  const label = params.txType === 'income' ? 'Income' : 'Expense';
  const category = params.categoryName?.trim() || 'Other / Uncategorized';
  const wallet = params.walletName?.trim() || 'Primary wallet';
  return [
    `<b>${label}</b>`,
    `Description: <b>${escapeTelegramHtml(params.description)}</b>`,
    `Category: <b>${escapeTelegramHtml(category)}</b>`,
    `Wallet: <b>${escapeTelegramHtml(wallet)}</b>`,
    `Amount: <b>${formatCurrency(params.amount, params.currency)}</b>`,
  ].join('\n');
}

function getTelegramNegativeBalanceWarning(params: {
  txType: 'income' | 'expense';
  walletType?: string | null;
  walletBalance?: number | string | null;
  amount: number;
  currency: string;
}): string | null {
  if (params.txType !== 'expense' || params.walletType === 'credit_card') return null;
  const current = Number(params.walletBalance);
  if (!Number.isFinite(current)) return null;
  const next = Math.round((current - params.amount) * 100) / 100;
  if (next < 0 && next < current) {
    return `\n\n⚠️ <b>Negative balance warning</b>\nBalance: ${formatCurrency(current, params.currency)} → <b>${formatCurrency(next, params.currency)}</b>`;
  }
  return null;
}

function voicePreview(draft: Record<string, unknown>, transcription: string, walletName: string | null): string {
  const type = draft.transaction_type === 'income' ? '🟢 INCOME' : draft.transaction_type === 'expense' ? '🔴 EXPENSE' : '⚠️ NEEDS CLARIFICATION';
  const amount = typeof draft.amount === 'number' && typeof draft.currency === 'string' ? formatCurrency(draft.amount, draft.currency) : (typeof draft.amount === 'number' ? `${draft.amount} (currency unclear)` : 'Needs clarification');
  return [
    '🎙️ <b>EXPENSA VOICE ASSISTANT</b>',
    '',
    'I understood your transaction (not saved yet):',
    `<b>Type:</b> ${type}`,
    `<b>Amount:</b> ${amount}`,
    `<b>Description:</b> ${escapeTelegramHtml(String(draft.description ?? 'Not identified'))}`,
    `<b>Category:</b> ${escapeTelegramHtml(String(draft.category_name ?? 'Not selected'))}${draft.category_created_by_ai ? ' <i>(AI Created)</i>' : ''}`,
    `<b>Date:</b> ${escapeTelegramHtml(String(draft.transaction_date ?? 'Needs clarification'))}`,
    `<b>Time:</b> ${escapeTelegramHtml(String(draft.transaction_time ?? 'Needs clarification'))}`,
    `<b>Account:</b> ${escapeTelegramHtml(walletName ?? 'Not selected')}`,
    `<b>Language:</b> ${escapeTelegramHtml(String(draft.detected_language ?? 'Unknown'))}`,
    `<b>Confidence:</b> ${typeof draft.confidence === 'number' ? Math.round(draft.confidence * 100) + '%' : 'Uncertain'}`,
    '',
    `<b>Original transcription:</b> <i>${escapeTelegramHtml(transcription.slice(0, 1200) + (transcription.length > 1200 ? '…' : ''))}</i>`,
    draft.clarification ? `\n⚠️ ${escapeTelegramHtml(String(draft.clarification))}` : '',
    '',
    '<b>WAITING FOR YOUR CONFIRMATION — nothing has been saved.</b>',
  ].filter(Boolean).join('\n');
}
function voiceKeyboard(
  id: string,
  walletOptions: Array<{id:string;name:string}> = [],
  walletPage = 0,
  hasMoreWallets = false,
) {
  const rows: Array<Array<{text:string;callback_data:string}>> = [
    [{text:'📂 Choose Existing Category',callback_data:`voice_category:${encodeUuid(id)}`}],
    [{text:'✅ Confirm Transaction',callback_data:`voice_confirm:${encodeUuid(id)}`},{text:'✏️ Edit Details',callback_data:`voice_edit:${encodeUuid(id)}`}],
    [{text:'❌ Cancel',callback_data:`voice_cancel:${encodeUuid(id)}`}],
  ];
  if (walletOptions.length > 0) {
    rows.splice(1,0,...walletOptions.slice(0,20).map(w=>[{text:`🏦 ${w.name.slice(0,48)}`,callback_data:`voice_wallet:${encodeUuid(id)}:${encodeUuid(w.id)}`} ]));
  }
  if (walletPage > 0 || hasMoreWallets) {
    const navigation: Array<{text:string;callback_data:string}> = [];
    if (walletPage > 0) navigation.push({text:'⬅️ Previous accounts',callback_data:`voice_wallets:${encodeUuid(id)}:${walletPage-1}`});
    if (hasMoreWallets) navigation.push({text:'More accounts ➡️',callback_data:`voice_wallets:${encodeUuid(id)}:${walletPage+1}`});
    rows.splice(1,0,navigation);
  }
  return {inline_keyboard:rows};
}

function receiptKeyboard(pendingId: string) {
  return {
    inline_keyboard: [
      [{ text: '📂 Choose Existing Category', callback_data: `rcpt_category:${encodeUuid(pendingId)}` }],
      [
        { text: '✅ Confirm & Save', callback_data: `rcpt_confirm:${encodeUuid(pendingId)}` },
        { text: '✏️ Edit Details', callback_data: `rcpt_edit:${encodeUuid(pendingId)}` },
      ],
      [{ text: '❌ Cancel', callback_data: `rcpt_cancel:${encodeUuid(pendingId)}` }],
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
        date?: number;
        from?: { id: number; username?: string; first_name?: string };
        chat: { id: number };
        text?: string;
        photo?: Array<{ file_id: string; file_size?: number }>;
        voice?: {file_id:string;file_size?:number;mime_type?:string};
        audio?: {file_id:string;file_size?:number;mime_type?:string};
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

      const { data: callbackProfile } = await supabase
        .from('profiles')
        .select('currency')
        .eq('id', linked.userId)
        .maybeSingle();
      const currency = (callbackProfile?.currency as 'INR' | 'USD' | 'EUR' | 'GBP') ?? 'INR';

      const [action, rawTargetId, rawExtra] = dataStr.split(':');
      const targetId = rawTargetId ? (decodeUuid(rawTargetId) ?? rawTargetId) : undefined;
      const extra = rawExtra && ['voice_wallet', 'voice_set_category', 'rcpt_set_category'].includes(action)
        ? (decodeUuid(rawExtra) ?? rawExtra)
        : rawExtra;

      if (action === 'voice_cancel' && targetId) {
        const {data: cancelled}=await supabase.from('telegram_pending_voice_transactions').update({status:'cancelled',updated_at:new Date().toISOString()})
          .eq('id',targetId).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId)
          .in('status',['pending','awaiting_details']).gt('expires_at',new Date().toISOString()).select('id').maybeSingle();
        await answerCallbackQuery(botToken,cq.id,cancelled?'Cancelled':'Draft expired or unavailable.');
        if(cancelled)await sendTelegramMessage(botToken,chatId,'❌ Voice transaction discarded. Nothing was saved.');
        return new Response('OK',{status:200});
      }
      if (action === 'voice_wallet' && targetId && extra) {
        const walletId=extra;
        const {data: pending}=await supabase.from('telegram_pending_voice_transactions').select('*').eq('id',targetId)
          .eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','pending').gt('expires_at',new Date().toISOString()).maybeSingle();
        const {data: wallet}=await supabase.from('wallets').select('id,name,currency').eq('id',walletId).eq('user_id',linked.userId).maybeSingle();
        if(!pending||!wallet){await answerCallbackQuery(botToken,cq.id,'Draft or account unavailable.');return new Response('OK',{status:200});}
        const draft: Record<string,unknown>={...(pending.draft as Record<string,unknown>),wallet_id:wallet.id,wallet_name:wallet.name};
        if(draft.currency!==wallet.currency){await answerCallbackQuery(botToken,cq.id,'Account currency does not match.');return new Response('OK',{status:200});}
        await supabase.from('telegram_pending_voice_transactions').update({draft,updated_at:new Date().toISOString()}).eq('id',pending.id).eq('user_id',linked.userId).eq('status','pending');
        await answerCallbackQuery(botToken,cq.id,'Account selected.');
        await sendTelegramMessage(botToken,chatId,voicePreview(draft,String(pending.original_transcription),String(wallet.name)),voiceKeyboard(String(pending.id)));
        return new Response('OK',{status:200});
      }
      if (action === 'voice_edit' && targetId) {
        const {data: pending}=await supabase.from('telegram_pending_voice_transactions').select('id,status,expires_at')
          .eq('id',targetId).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).maybeSingle();
        if(!pending||pending.status!=='pending'||new Date(pending.expires_at).getTime()<=Date.now()){await answerCallbackQuery(botToken,cq.id,'Draft expired or unavailable.');return new Response('OK',{status:200});}
        await answerCallbackQuery(botToken,cq.id);
        await sendTelegramMessage(botToken,chatId,'Choose a field to edit:',{inline_keyboard:[
          [{text:'Amount',callback_data:`voice_field:${encodeUuid(targetId)}:amount`},{text:'Type',callback_data:`voice_field:${encodeUuid(targetId)}:transaction_type`}],
          [{text:'Description',callback_data:`voice_field:${encodeUuid(targetId)}:description`},{text:'Date',callback_data:`voice_field:${encodeUuid(targetId)}:transaction_date`}],
          [{text:'Time',callback_data:`voice_field:${encodeUuid(targetId)}:transaction_time`}],
          [{text:'Category',callback_data:`voice_category:${encodeUuid(targetId)}`},{text:'Account',callback_data:`voice_wallets:${encodeUuid(targetId)}`}],
          [{text:'Currency',callback_data:`voice_field:${encodeUuid(targetId)}:currency`}],
        ]});
        return new Response('OK',{status:200});
      }
      if (action === 'voice_category' && targetId) {
        const {data: pending}=await supabase.from('telegram_pending_voice_transactions').select('id,draft')
          .eq('id',targetId).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','pending')
          .gt('expires_at',new Date().toISOString()).maybeSingle();
        if(!pending){await answerCallbackQuery(botToken,cq.id,'Draft expired.');return new Response('OK',{status:200});}
        const draft=pending.draft as Record<string,unknown>;
        const {data: categories}=await supabase.from('categories').select('id,name')
          .eq('user_id',linked.userId).eq('type',draft.transaction_type).order('sort_order').order('name').limit(20);
        if(!categories?.length){await answerCallbackQuery(botToken,cq.id,'No matching categories.');return new Response('OK',{status:200});}
        await answerCallbackQuery(botToken,cq.id);
        await sendTelegramMessage(botToken,chatId,'Choose an existing category:',{inline_keyboard:categories.map(c=>[{text:String(c.name).slice(0,55),callback_data:`voice_set_category:${encodeUuid(targetId)}:${encodeUuid(c.id)}`}])});
        return new Response('OK',{status:200});
      }
      if (action === 'voice_set_category' && targetId && extra) {
        const {data: pending}=await supabase.from('telegram_pending_voice_transactions').select('*')
          .eq('id',targetId).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','pending')
          .gt('expires_at',new Date().toISOString()).maybeSingle();
        const {data: category}=await supabase.from('categories').select('id,name')
          .eq('id',extra).eq('user_id',linked.userId).eq('type',pending?.draft?.transaction_type).maybeSingle();
        if(!pending||!category){await answerCallbackQuery(botToken,cq.id,'Category or draft unavailable.');return new Response('OK',{status:200});}
        const draft: Record<string,unknown>={...(pending.draft as Record<string,unknown>),category_id:category.id,category_name:category.name};
        await supabase.from('telegram_pending_voice_transactions').update({draft,updated_at:new Date().toISOString()}).eq('id',pending.id).eq('user_id',linked.userId).eq('status','pending');
        await answerCallbackQuery(botToken,cq.id,'Category updated.');
        const walletName=String(draft.wallet_name??'Not selected');
        await sendTelegramMessage(botToken,chatId,voicePreview(draft,String(pending.original_transcription),walletName),voiceKeyboard(String(pending.id)));
        return new Response('OK',{status:200});
      }
      if (action === 'voice_wallets' && targetId) {
        const {data: pending}=await supabase.from('telegram_pending_voice_transactions').select('*')
          .eq('id',targetId).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','pending')
          .gt('expires_at',new Date().toISOString()).maybeSingle();
        const walletPage=Math.max(0,Number.parseInt(extra??'0',10)||0);
        const {data: wallets,count: walletCount}=await supabase.from('wallets').select('id,name',{count:'exact'})
          .eq('user_id',linked.userId).order('sort_order').order('name').range(walletPage*20,walletPage*20+19);
        if(!pending||!wallets?.length){await answerCallbackQuery(botToken,cq.id,'No accounts available on this page.');return new Response('OK',{status:200});}
        await answerCallbackQuery(botToken,cq.id);
        const hasMore=walletPage*20+wallets.length<(walletCount??0);
        await sendTelegramMessage(botToken,chatId,'Choose an account:',voiceKeyboard(String(pending.id),wallets as Array<{id:string;name:string}>,walletPage,hasMore));
        return new Response('OK',{status:200});
      }
      if (action === 'voice_field' && targetId && extra) {
        const allowed=['amount','transaction_type','description','transaction_date','transaction_time','currency'];
        if(!allowed.includes(extra)){await answerCallbackQuery(botToken,cq.id,'Invalid field.');return new Response('OK',{status:200});}
        const {data: pending}=await supabase.from('telegram_pending_voice_transactions').select('id,draft')
          .eq('id',targetId).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','pending').gt('expires_at',new Date().toISOString()).maybeSingle();
        if(!pending){await answerCallbackQuery(botToken,cq.id,'Draft expired.');return new Response('OK',{status:200});}
        const draft={...(pending.draft as Record<string,unknown>),editing_field:extra};
        await supabase.from('telegram_pending_voice_transactions').update({draft,status:'awaiting_details',updated_at:new Date().toISOString()}).eq('id',targetId).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','pending');
        const prompts:Record<string,string>={amount:'Send the new positive amount:',transaction_type:'Reply income or expense:',description:'Send the new description:',transaction_date:'Send the date as YYYY-MM-DD:',transaction_time:'Send the time as HH:mm (24-hour format):',currency:'Send currency code: INR, USD, EUR or GBP'};
        await answerCallbackQuery(botToken,cq.id);
        await sendTelegramMessage(botToken,chatId,prompts[extra]);
        return new Response('OK',{status:200});
      }
      if (action === 'voice_overdraft' && targetId) {
        const {data: pending}=await supabase.from('telegram_pending_voice_transactions').select('*').eq('id',targetId)
          .eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','pending').gt('expires_at',new Date().toISOString()).maybeSingle();
        if(!pending){await answerCallbackQuery(botToken,cq.id,'Draft expired or unavailable.');return new Response('OK',{status:200});}
        const draft: Record<string,unknown>={...(pending.draft as Record<string,unknown>),allow_negative:true};
        await supabase.from('telegram_pending_voice_transactions').update({draft,updated_at:new Date().toISOString()}).eq('id',pending.id).eq('user_id',linked.userId).eq('status','pending');
        const {data: result,error}=await supabase.rpc('confirm_telegram_voice_transaction',{p_pending_id:pending.id,p_user_id:linked.userId,p_telegram_user_id:tgUserId});
        if(error||!result?.success){console.error('Voice overdraft confirmation failed:',error);await answerCallbackQuery(botToken,cq.id,'Not saved.');await sendTelegramMessage(botToken,chatId,'⚠️ Transaction was not saved. Please review it in EXPENSA.');return new Response('OK',{status:200});}
        await answerCallbackQuery(botToken,cq.id,result.already_confirmed?'Already saved.':'Overdraft approved and saved.');
        await sendTelegramMessage(botToken,chatId,`✅ <b>Transaction saved to EXPENSA</b>\n${escapeTelegramHtml(String(draft.description))}: ${formatCurrency(Number(draft.amount),String(draft.currency))}\n⚠️ Negative balance explicitly approved.`);
        return new Response('OK',{status:200});
      }
      if (action === 'voice_confirm' && targetId) {
        const {data: pending}=await supabase.from('telegram_pending_voice_transactions').select('*').eq('id',targetId)
          .eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).maybeSingle();
        if(!pending){await answerCallbackQuery(botToken,cq.id,'Draft not found.');return new Response('OK',{status:200});}
        const draft=pending.draft as Record<string,unknown>;
        if(pending.status!=='pending'||new Date(pending.expires_at).getTime()<=Date.now()){await answerCallbackQuery(botToken,cq.id,'Draft expired or unavailable.');return new Response('OK',{status:200});}
        if(draft.clarification){await answerCallbackQuery(botToken,cq.id,'Please clarify first.');await sendTelegramMessage(botToken,chatId,String(draft.clarification));return new Response('OK',{status:200});}
        if(!draft.category_id){
          await answerCallbackQuery(botToken,cq.id,'Choose an existing category first.');
          const {data: categories}=await supabase.from('categories').select('id,name')
            .eq('user_id',linked.userId).eq('type',draft.transaction_type).order('sort_order').order('name').limit(20);
          if(!categories?.length){await sendTelegramMessage(botToken,chatId,'⚠️ No matching existing categories found. Create a category in EXPENSA first.');}
          else await sendTelegramMessage(botToken,chatId,'📂 Choose one of your existing categories before saving:',{
            inline_keyboard:categories.map(category=>[{text:String(category.name).slice(0,55),callback_data:`voice_set_category:${encodeUuid(String(pending.id))}:${encodeUuid(String(category.id))}`}]),
          });
          return new Response('OK',{status:200});
        }
        if(!draft.wallet_id){
          const {data: wallets}=await supabase.from('wallets').select('id,name').eq('user_id',linked.userId).order('sort_order').order('name');
          await answerCallbackQuery(botToken,cq.id,'Select an account first.');
          if(!wallets?.length){await sendTelegramMessage(botToken,chatId,'⚠️ Create an account in EXPENSA before confirming this transaction.');}
          else await sendTelegramMessage(botToken,chatId,'Choose the account for this transaction:',voiceKeyboard(String(pending.id),(wallets??[]).slice(0,20) as Array<{id:string;name:string}>,0,(wallets??[]).length>20));
          return new Response('OK',{status:200});
        }
        const {data: result,error}=await supabase.rpc('confirm_telegram_voice_transaction',{p_pending_id:pending.id,p_user_id:linked.userId,p_telegram_user_id:tgUserId});
        if(error||!result?.success){
          if((error?.message??'').toLowerCase().includes('negative balance')){
            const {data: wallet}=await supabase.from('wallets').select('name,balance').eq('id',draft.wallet_id).eq('user_id',linked.userId).maybeSingle();
            const balance=Number(wallet?.balance??0), amount=Number(draft.amount), nextBalance=Math.round((balance-amount)*100)/100;
            await answerCallbackQuery(botToken,cq.id,'Overdraft approval required.');
            await sendTelegramMessage(botToken,chatId,`⚠️ <b>Negative balance warning</b>\n${escapeTelegramHtml(String(wallet?.name??'Account'))}: ${formatCurrency(balance,String(draft.currency))} → <b>${formatCurrency(nextBalance,String(draft.currency))}</b>\n\nDo you explicitly want to continue?`,{inline_keyboard:[[{text:'⚠️ Continue and Save',callback_data:`voice_overdraft:${encodeUuid(String(pending.id))}`},{text:'❌ Cancel',callback_data:`voice_cancel:${encodeUuid(String(pending.id))}`}]]});
            return new Response('OK',{status:200});
          }
          console.error('Telegram voice confirmation failed:',error);
          await answerCallbackQuery(botToken,cq.id,'Not saved. Please review and retry.');
          await sendTelegramMessage(botToken,chatId,'⚠️ Transaction was not saved. Please check the amount, date, category and account, then retry.');
          return new Response('OK',{status:200});
        }
        await answerCallbackQuery(botToken,cq.id,result.already_confirmed?'Already saved.':'Saved!');
        await sendTelegramMessage(botToken,chatId,`✅ <b>Transaction saved to EXPENSA</b>\n${escapeTelegramHtml(String(draft.description))}: ${formatCurrency(Number(draft.amount),String(draft.currency))}`);
        return new Response('OK',{status:200});
      }

      if ((action === 'rcpt_confirm' || action === 'rcpt_overdraft') && targetId) {
        const isOverdraftConfirm = action === 'rcpt_overdraft';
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
        if (!extracted.categoryId) {
          await answerCallbackQuery(botToken, cq.id, 'Choose an existing category first.');
          await sendTelegramMessage(botToken, chatId, '📂 Please choose one of your existing expense categories before saving this receipt.', {
            inline_keyboard: [[{ text: 'Choose Existing Category', callback_data: `rcpt_category:${encodeUuid(String(pending.id))}` }]],
          });
          return new Response('OK', { status: 200 });
        }
        if (!extracted.amount || extracted.amount <= 0) {
          await answerCallbackQuery(botToken, cq.id, 'Please set a valid amount first.');
          await sendTelegramMessage(botToken, chatId, '⚠️ Amount is unclear. Tap <b>Edit Details</b> to set the amount.');
          return new Response('OK', { status: 200 });
        }

        const { data: profile } = await supabase
          .from('profiles')
          .select('currency')
          .eq('id', linked.userId)
          .maybeSingle();

        const amount = extracted.amount;
        const merchant = String(extracted.merchant ?? 'Receipt Expense').trim();
        const dateStr = String(
          extracted.date ?? new Date().toISOString().slice(0, 10),
        );

        const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
          && (() => {
            const [year, month, day] = dateStr.split('-').map(Number);
            const date = new Date(Date.UTC(year, month - 1, day));
            return date.getUTCFullYear() === year
              && date.getUTCMonth() === month - 1
              && date.getUTCDate() === day;
          })();

        if (
          typeof amount !== 'number'
          || !Number.isFinite(amount)
          || amount <= 0
          || amount > 999999999999.99
          || Math.abs(amount * 100 - Math.round(amount * 100)) >= 1e-8
        ) {
          await answerCallbackQuery(botToken, cq.id, 'Please set a valid amount first.');
          await sendTelegramMessage(botToken, chatId, '⚠️ Amount is invalid. Please edit the receipt details.');
          return new Response('OK', { status: 200 });
        }

        if (!validDate) {
          await answerCallbackQuery(botToken, cq.id, 'Invalid receipt date.');
          await sendTelegramMessage(botToken, chatId, '⚠️ Please edit the receipt date using YYYY-MM-DD.');
          return new Response('OK', { status: 200 });
        }

        if (!merchant || merchant.length > 120) {
          await answerCallbackQuery(botToken, cq.id, 'Invalid merchant name.');
          await sendTelegramMessage(botToken, chatId, '⚠️ Merchant name must contain 1–120 characters.');
          return new Response('OK', { status: 200 });
        }

        const memo = [
          extracted.paymentMethod ? `Paid via ${extracted.paymentMethod}` : '',
          extracted.notes ?? '',
        ].filter(Boolean).join(' · ') || null;

        const { data: result, error: confirmErr } = await supabase.rpc(
          'confirm_telegram_receipt',
          {
            p_receipt_id: pending.id,
            p_user_id: linked.userId,
            p_telegram_user_id: tgUserId,
            p_wallet_id: null,
            p_category_id: typeof extracted.categoryId === 'string' && extracted.categoryId ? extracted.categoryId : null,
            p_merchant: merchant,
            p_amount: amount,
            p_date: dateStr,
            p_memo: memo,
            p_allow_negative: isOverdraftConfirm,
          },
        );

        if (confirmErr || !result?.success || !result?.transaction_id) {
          console.error('Atomic Telegram receipt confirmation failed:', confirmErr);

          const message = confirmErr?.message?.toLowerCase() ?? '';

          if (message.includes('negative balance') && !isOverdraftConfirm) {
            const { data: primaryWallet } = await supabase
              .from('wallets')
              .select('id, name, type, balance')
              .eq('user_id', linked.userId)
              .order('sort_order')
              .order('created_at')
              .limit(1)
              .maybeSingle();
            const currency = (profile?.currency as string) ?? 'INR';
            const currentBal = Number(primaryWallet?.balance ?? 0);
            const nextBal = Math.round((currentBal - amount) * 100) / 100;
            await answerCallbackQuery(botToken, cq.id, 'Negative balance confirmation required.');
            await sendTelegramMessage(
              botToken,
              chatId,
              `⚠️ <b>Negative balance warning</b>\nWallet <b>${escapeTelegramHtml(String(primaryWallet?.name ?? 'Primary wallet'))}</b> will drop from ${formatCurrency(currentBal, currency)} to <b>${formatCurrency(nextBal, currency)}</b>.\n\nDo you want to continue saving <b>${escapeTelegramHtml(merchant)}</b> (${formatCurrency(amount, currency)})?`,
              {
                inline_keyboard: [
                  [
                    { text: '⚠️ Confirm Overdraft', callback_data: `rcpt_overdraft:${pending.id}` },
                    { text: '❌ Cancel', callback_data: `rcpt_cancel:${pending.id}` },
                  ],
                ],
              },
            );
            return new Response('OK', { status: 200 });
          }

          if (message.includes('expired')) {
            await answerCallbackQuery(botToken, cq.id, 'Confirmation expired.');
            await sendTelegramMessage(botToken, chatId, '⏱️ This receipt confirmation expired. Please send the photo again.');
          } else if (message.includes('wallet')) {
            await answerCallbackQuery(botToken, cq.id, 'No valid wallet found.');
            await sendTelegramMessage(botToken, chatId, '⚠️ Please create or select a valid wallet before confirming.');
          } else if (message.includes('category')) {
            await answerCallbackQuery(botToken, cq.id, 'Invalid category.');
            await sendTelegramMessage(botToken, chatId, '⚠️ The receipt category is no longer valid. Please review it.');
          } else {
            await answerCallbackQuery(botToken, cq.id, 'Could not save receipt.');
            await sendTelegramMessage(botToken, chatId, '⚠️ Receipt could not be saved. Please try again.');
          }

          return new Response('OK', { status: 200 });
        }

        const transactionId = result.transaction_id;
        const currency = (profile?.currency as string) ?? 'INR';

        await answerCallbackQuery(
          botToken,
          cq.id,
          result.already_confirmed ? 'Already saved.' : 'Transaction saved!',
        );

        await sendTelegramMessage(
          botToken,
          chatId,
          `✅ <b>Saved to EXPENSA</b>\n${merchant}: ${formatCurrency(amount, currency)}\nRef: <code>${transactionId}</code>`,
        );

        if (!result.already_confirmed) {
          const alerts = await evaluateBudgetAlertsForUser(
            supabase,
            linked.userId,
            dateStr.slice(0, 7),
            currency,
          );

          for (const alert of alerts) {
            try {
              await sendTelegramMessage(botToken, chatId, alert.message);
            } catch (sendError) {
              const message = sendError instanceof Error ? sendError.message : 'Telegram delivery failed';
              await finalizeBudgetAlert(supabase, alert, 'failed', message, 60);
              console.error('Telegram budget alert delivery failed; retry scheduled:', message);
              continue;
            }
            await finalizeBudgetAlert(supabase, alert, 'sent');
          }
        }
        return new Response('OK', { status: 200 });
      }

      if (action === 'rcpt_category' && targetId) {
        const { data: pending } = await supabase.from('telegram_pending_receipts').select('id,status,expires_at')
          .eq('id', targetId).eq('user_id', linked.userId).eq('telegram_user_id', tgUserId).maybeSingle();
        if (!pending || pending.status !== 'pending' || new Date(pending.expires_at).getTime() <= Date.now()) {
          await answerCallbackQuery(botToken, cq.id, 'Receipt expired or unavailable.');
          return new Response('OK', { status: 200 });
        }
        const { data: categories } = await supabase.from('categories').select('id,name')
          .eq('user_id', linked.userId).eq('type', 'expense').order('sort_order').order('name').limit(20);
        if (!categories?.length) {
          await answerCallbackQuery(botToken, cq.id, 'No existing expense categories found.');
          await sendTelegramMessage(botToken, chatId, '⚠️ Create an expense category in EXPENSA first.');
          return new Response('OK', { status: 200 });
        }
        await answerCallbackQuery(botToken, cq.id);
        await sendTelegramMessage(botToken, chatId, 'Choose one of your existing expense categories:', {
          inline_keyboard: categories.map((category) => [{
            text: String(category.name).slice(0, 55),
            callback_data: `rcpt_set_category:${encodeUuid(targetId)}:${encodeUuid(String(category.id))}`,
          }]),
        });
        return new Response('OK', { status: 200 });
      }

      if (action === 'rcpt_set_category' && targetId && extra) {
        const { data: pending } = await supabase.from('telegram_pending_receipts').select('*')
          .eq('id', targetId).eq('user_id', linked.userId).eq('telegram_user_id', tgUserId)
          .eq('status', 'pending').gt('expires_at', new Date().toISOString()).maybeSingle();
        const { data: category } = await supabase.from('categories').select('id,name')
          .eq('id', extra).eq('user_id', linked.userId).eq('type', 'expense').maybeSingle();
        if (!pending || !category) {
          await answerCallbackQuery(botToken, cq.id, 'Category or receipt unavailable.');
          return new Response('OK', { status: 200 });
        }
        const extracted = {
          ...(pending.extracted_data as ExtractedReceiptData),
          categoryId: category.id,
          categoryName: category.name,
          suggestedCategory: category.name,
          categoryCreatedByAi: false,
        };
        const { data: updated } = await supabase.from('telegram_pending_receipts').update({
          extracted_data: extracted,
          updated_at: new Date().toISOString(),
        }).eq('id', pending.id).eq('user_id', linked.userId).eq('telegram_user_id', tgUserId)
          .eq('status', 'pending').select('id').maybeSingle();
        if (!updated) {
          await answerCallbackQuery(botToken, cq.id, 'Receipt changed or expired.');
          return new Response('OK', { status: 200 });
        }
        await answerCallbackQuery(botToken, cq.id, 'Existing category selected.');
        await sendTelegramMessage(botToken, chatId, formatReceiptPreview(extracted), receiptKeyboard(String(pending.id)));
        return new Response('OK', { status: 200 });
      }

      if (action === 'rcpt_cancel' && targetId) {
        const now = new Date().toISOString();
        const { data: cancelled } = await supabase
          .from('telegram_pending_receipts')
          .update({ status: 'cancelled' })
          .eq('id', targetId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('status', 'pending')
          .gt('expires_at', now)
          .select('id')
          .maybeSingle();

        if (!cancelled) {
          await answerCallbackQuery(botToken, cq.id, 'Receipt expired or unavailable.');
          return new Response('OK', { status: 200 });
        }

        await answerCallbackQuery(botToken, cq.id, 'Cancelled');
        await sendTelegramMessage(botToken, chatId, '❌ Receipt discarded.');
        return new Response('OK', { status: 200 });
      }

      if (action === 'rcpt_edit' && targetId) {
        const { data: receipt } = await supabase
          .from('telegram_pending_receipts')
          .select('id, status, expires_at')
          .eq('id', targetId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .maybeSingle();

        if (!receipt || receipt.status !== 'pending' || new Date(receipt.expires_at).getTime() <= Date.now()) {
          await answerCallbackQuery(botToken, cq.id, 'Receipt expired or unavailable.');
          return new Response('OK', { status: 200 });
        }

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
              { text: 'Time', callback_data: `rcpt_field:${targetId}:time` },
              { text: 'Payment', callback_data: `rcpt_field:${targetId}:payment` },
              { text: 'Notes', callback_data: `rcpt_field:${targetId}:notes` },
            ],
          ],
        });
        return new Response('OK', { status: 200 });
      }

      if (action === 'rcpt_field' && targetId && extra) {
        const allowedFields = ['amount', 'merchant', 'category', 'date', 'time', 'payment', 'notes'];
        if (!allowedFields.includes(extra)) {
          await answerCallbackQuery(botToken, cq.id, 'Invalid receipt field.');
          return new Response('OK', { status: 200 });
        }

        const { data: editing } = await supabase
          .from('telegram_pending_receipts')
          .update({ status: 'editing', editing_field: extra })
          .eq('id', targetId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('status', 'pending')
          .gt('expires_at', new Date().toISOString())
          .select('id')
          .maybeSingle();

        if (!editing) {
          await answerCallbackQuery(botToken, cq.id, 'Receipt expired or unavailable.');
          return new Response('OK', { status: 200 });
        }

        await answerCallbackQuery(botToken, cq.id);
        await sendTelegramMessage(
          botToken,
          chatId,
          `✏️ Reply with the new <b>${extra}</b>${extra === 'date' ? ' (YYYY-MM-DD)' : extra === 'time' ? ' (HH:mm, 24-hour)' : ''}:`,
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

        if (!act || new Date(act.expires_at).getTime() <= Date.now()) {
          await answerCallbackQuery(botToken, cq.id, 'Action expired.');
          return new Response('OK', { status: 200 });
        }

        if (!isPlainObjectPayload(act.payload)) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId);
          await answerCallbackQuery(botToken, cq.id, 'Invalid pending action.');
          return new Response('OK', { status: 200 });
        }

        const p = act.payload;
        if (act.action_type === 'disconnect') {
          await supabase.from('telegram_connections').delete().eq('user_id', linked.userId);
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId);
          await answerCallbackQuery(botToken, cq.id, 'Disconnected');
          await sendTelegramMessage(botToken, chatId, '🔌 Disconnected from EXPENSA.');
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

            const errMsg = confirmError?.message?.toLowerCase() ?? '';
            if (errMsg.includes('negative balance')) {
              const { data: profileRow } = await supabase
                .from('profiles')
                .select('currency')
                .eq('id', linked.userId)
                .maybeSingle();
              const txCurrency = (profileRow?.currency as string) ?? 'INR';
              const txType = parseTransactionType(p.type) ?? 'expense';
              const amountNum = Number(p.amount ?? 0);
              const desc = String(p.description ?? 'Expense');
              const walletId = typeof p.walletId === 'string' ? p.walletId : null;
              const { data: liveWallet } = walletId
                ? await supabase
                    .from('wallets')
                    .select('id, name, type, balance')
                    .eq('id', walletId)
                    .eq('user_id', linked.userId)
                    .maybeSingle()
                : { data: null };
              const negWarning = getTelegramNegativeBalanceWarning({
                txType,
                walletType: (liveWallet?.type as string | null) ?? null,
                walletBalance: (liveWallet?.balance as number | string | null) ?? null,
                amount: amountNum,
                currency: txCurrency,
              });
              await supabase
                .from('telegram_pending_actions')
                .update({
                  payload: { ...p, allowNegative: true },
                  expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
                })
                .eq('id', act.id)
                .eq('user_id', linked.userId)
                .eq('telegram_user_id', tgUserId);

              await answerCallbackQuery(botToken, cq.id, 'Negative balance confirmation required.');
              await sendTelegramMessage(
                botToken,
                chatId,
                `Please confirm overdraft:\n\n${formatTelegramTxSummary({
                  txType,
                  description: desc,
                  categoryName: typeof p.categoryName === 'string' ? p.categoryName : null,
                  walletName: String(liveWallet?.name ?? p.walletName ?? 'Wallet'),
                  amount: amountNum,
                  currency: txCurrency,
                })}${negWarning ?? '\n\n⚠️ <b>This transaction will create or increase a negative wallet balance.</b>'}`,
                {
                  inline_keyboard: [
                    [
                      { text: 'Confirm', callback_data: `act_confirm:${act.id}` },
                      { text: 'Cancel', callback_data: `act_cancel:${act.id}` },
                    ],
                  ],
                },
              );
              return new Response('OK', { status: 200 });
            }

            await answerCallbackQuery(
              botToken,
              cq.id,
              errMsg.includes('expired')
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

          const { data: profileRow } = await supabase
            .from('profiles')
            .select('currency')
            .eq('id', linked.userId)
            .maybeSingle();
          const txCurrency = (profileRow?.currency as string) ?? 'INR';
          const txType = result.type === 'income' ? 'income' : 'expense';
          const amountNum = Number(result.amount ?? p.amount ?? 0);
          const desc = String(p.description ?? (txType === 'income' ? 'Income' : 'Expense'));
          const categoryLabel = typeof p.categoryName === 'string' ? p.categoryName : null;
          const resolvedWalletId =
            typeof result.wallet_id === 'string'
              ? result.wallet_id
              : (typeof p.walletId === 'string' ? p.walletId : null);
          let walletLabel = typeof p.walletName === 'string' ? p.walletName : null;
          if (resolvedWalletId) {
            const { data: liveWallet } = await supabase
              .from('wallets')
              .select('name')
              .eq('id', resolvedWalletId)
              .eq('user_id', linked.userId)
              .maybeSingle();
            if (typeof liveWallet?.name === 'string' && liveWallet.name.trim()) {
              walletLabel = liveWallet.name;
            }
          }

          const undoToken = generateUndoToken();
          const undoExpiresAt = new Date(Date.now() + 30 * 1000).toISOString();
          const { error: undoInsertErr } = await supabase.from('telegram_undo_tokens').insert({
            undo_token: undoToken,
            user_id: linked.userId,
            telegram_user_id: tgUserId,
            transaction_id: result.transaction_id,
            wallet_id: result.wallet_id,
            type: txType,
            amount: amountNum,
            expires_at: undoExpiresAt,
          });

          await answerCallbackQuery(botToken, cq.id, 'Saved!');
          await sendTelegramMessage(
            botToken,
            chatId,
            `✅ ${txType === 'income' ? 'Income' : 'Expense'} saved successfully!\n\n${formatTelegramTxSummary({
              txType,
              description: desc,
              categoryName: categoryLabel,
              walletName: walletLabel,
              amount: amountNum,
              currency: txCurrency,
            })}`,
            undoInsertErr
              ? undefined
              : {
                  inline_keyboard: [
                    [{ text: '↩ Undo', callback_data: `tx_undo:${undoToken}` }],
                  ],
                },
          );
        } else if (act.action_type === 'delete' || act.action_type === 'edit') {
          const { data: result, error: actionError } = await supabase.rpc(
            'apply_telegram_transaction_action',
            {
              p_action_id: act.id,
              p_user_id: linked.userId,
              p_telegram_user_id: tgUserId,
            },
          );

          if (actionError || result?.success !== true) {
            console.error('Telegram transaction action failed:', actionError);

            await answerCallbackQuery(
              botToken,
              cq.id,
              actionError?.message?.toLowerCase().includes('expired')
                ? 'Action expired.'
                : 'Could not apply action. Please try again.',
            );

            await sendTelegramMessage(
              botToken,
              chatId,
              'Transaction was not changed. Please try again or check the transaction in EXPENSA.',
            );

            return new Response('OK', { status: 200 });
          }

          if (result.action === 'delete') {
            await answerCallbackQuery(botToken, cq.id, 'Deleted');
            await sendTelegramMessage(
              botToken,
              chatId,
              '🗑️ Transaction deleted and wallet balance updated.',
            );
          } else if (result.action === 'edit') {
            await answerCallbackQuery(botToken, cq.id, 'Updated!');
            await sendTelegramMessage(
              botToken,
              chatId,
              '✅ Transaction updated and wallet balance adjusted.',
            );
          } else {
            console.error('Unexpected Telegram action result:', result);
            await answerCallbackQuery(botToken, cq.id, 'Unexpected response.');
          }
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
        const page = parsePageNumber(extra);
        if (page === null) {
          await answerCallbackQuery(botToken, cq.id, 'Invalid category page.');
          return new Response('OK', { status: 200 });
        }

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

        if (!isPlainObjectPayload(act.payload)) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await answerCallbackQuery(botToken, cq.id, 'Invalid pending action.');
          return new Response('OK', { status: 200 });
        }

        const p = act.payload;
        const txType = parseTransactionType(p.type);
        if (!txType) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await answerCallbackQuery(botToken, cq.id, 'Invalid transaction type.');
          return new Response('OK', { status: 200 });
        }
        const { data: cats } = await supabase
          .from('categories')
          .select('id, name')
          .eq('user_id', linked.userId)
          .eq('type', txType)
          .order('sort_order')
          .order('name');

        const { categories: uniqueCats, duplicateNames } = deduplicateCategories(
          (cats ?? []) as { id: string; name: string }[],
        );
        if (duplicateNames.length > 0) {
          console.warn('Duplicate category names detected for user', linked.userId, duplicateNames);
        }

        const pageAmount = typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount > 0 ? p.amount : null;
        const pageDesc = typeof p.description === 'string' && p.description.trim() ? p.description.trim() : null;
        const pagePrompt = pageDesc && pageAmount !== null
          ? `Choose ${txType === 'income' ? 'an income' : 'an expense'} category for <b>${escapeTelegramHtml(pageDesc)}</b> (${formatCurrency(pageAmount, currency)}):`
          : `Choose ${txType === 'income' ? 'an income' : 'an expense'} category:`;

        await answerCallbackQuery(botToken, cq.id);
        await sendTelegramMessage(
          botToken,
          chatId,
          pagePrompt,
          buildCategoryKeyboard(uniqueCats, act.id as string, page),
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

        if (!isPlainObjectPayload(act.payload)) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await answerCallbackQuery(botToken, cq.id, 'Invalid pending action.');
          return new Response('OK', { status: 200 });
        }

        const p = act.payload;

        if (p.step !== 'awaiting_category') {
          await answerCallbackQuery(botToken, cq.id, 'Already selected.');
          return new Response('OK', { status: 200 });
        }

        const txType = parseTransactionType(p.type);
        if (!txType) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await answerCallbackQuery(botToken, cq.id, 'Invalid transaction type.');
          return new Response('OK', { status: 200 });
        }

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

        const { data: wallets, error: walletFetchError } = await supabase
          .from('wallets')
          .select('id, name')
          .eq('user_id', linked.userId)
          .order('sort_order')
          .order('name');

        if (walletFetchError || !wallets || wallets.length === 0) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', decodedActionId)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await answerCallbackQuery(botToken, cq.id, 'No wallet found.');
          await sendTelegramMessage(
            botToken,
            chatId,
            '⚠️ No wallet found. Create a wallet in EXPENSA before adding transactions.',
          );
          return new Response('OK', { status: 200 });
        }

        const preservedAmount = typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount > 0 ? p.amount : null;
        const preservedDesc = typeof p.description === 'string' && p.description.trim() ? p.description.trim() : String(cat.name);

        // Atomically advance only if the action is still awaiting_category.
        const { data: updatedAction, error: updateError } = await supabase
          .from('telegram_pending_actions')
          .update({
            payload: {
              step: 'awaiting_wallet',
              type: txType,
              categoryId: cat.id,
              categoryName: cat.name,
              description: preservedDesc,
              ...(preservedAmount !== null ? { amount: preservedAmount } : {}),
            },
            expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          })
          .eq('id', decodedActionId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('action_type', 'add')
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
          `Choose a wallet for <b>${escapeTelegramHtml(preservedDesc)}</b>${preservedAmount !== null ? ` (${formatCurrency(preservedAmount, currency)})` : ''}:`,
          buildWalletKeyboard(wallets as { id: string; name: string }[], act.id as string, 0),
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

  if (!isPlainObjectPayload(act.payload)) {
    await supabase
      .from('telegram_pending_actions')
      .delete()
      .eq('id', act.id)
      .eq('user_id', linked.userId)
      .eq('telegram_user_id', tgUserId)
      .eq('action_type', 'add');
    await answerCallbackQuery(botToken, cq.id, 'Invalid pending action.');
    return new Response('OK', { status: 200 });
  }

  const p = act.payload;

  if (p.step !== 'awaiting_category') {
    await answerCallbackQuery(botToken, cq.id, 'Already selected.');
    return new Response('OK', { status: 200 });
  }

  const txType = parseTransactionType(p.type);
  if (!txType) {
    await supabase
      .from('telegram_pending_actions')
      .delete()
      .eq('id', act.id)
      .eq('user_id', linked.userId)
      .eq('telegram_user_id', tgUserId)
      .eq('action_type', 'add');
    await answerCallbackQuery(botToken, cq.id, 'Invalid transaction type.');
    return new Response('OK', { status: 200 });
  }

  const preservedAmount = typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount > 0 ? p.amount : null;
  const preservedDesc = typeof p.description === 'string' && p.description.trim() ? p.description.trim() : null;

  if (preservedAmount !== null && preservedDesc) {
    const { data: wallets } = await supabase
      .from('wallets')
      .select('id, name')
      .eq('user_id', linked.userId)
      .order('sort_order')
      .order('name');

    if (!wallets || wallets.length === 0) {
      await supabase
        .from('telegram_pending_actions')
        .delete()
        .eq('id', targetId)
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId)
        .eq('action_type', 'add');
      await answerCallbackQuery(botToken, cq.id, 'No wallet found.');
      await sendTelegramMessage(botToken, chatId, '⚠️ No wallet found. Create a wallet in EXPENSA before adding transactions.');
      return new Response('OK', { status: 200 });
    }

    const { data: updatedWalAction, error: walUpdateError } = await supabase
      .from('telegram_pending_actions')
      .update({
        payload: {
          step: 'awaiting_wallet',
          type: txType,
          categoryId: null,
          description: preservedDesc,
          amount: preservedAmount,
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

    if (walUpdateError || !updatedWalAction) {
      await answerCallbackQuery(botToken, cq.id, 'Already selected or session expired.');
      return new Response('OK', { status: 200 });
    }

    await answerCallbackQuery(botToken, cq.id);
    await sendTelegramMessage(
      botToken,
      chatId,
      `Choose a wallet for <b>${escapeTelegramHtml(preservedDesc)}</b> (${formatCurrency(preservedAmount, currency)}):`,
      buildWalletKeyboard(wallets as { id: string; name: string }[], act.id as string, 0),
    );
    return new Response('OK', { status: 200 });
  }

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

      if (action === 'tx_wal_page' && targetId) {
        const decodedActionId = decodeUuid(targetId);
        const page = parsePageNumber(extra);
        if (!decodedActionId || page === null) {
          await answerCallbackQuery(botToken, cq.id, 'Invalid wallet page.');
          return new Response('OK', { status: 200 });
        }

        const now = new Date().toISOString();
        const { data: act } = await supabase
          .from('telegram_pending_actions')
          .select('*')
          .eq('id', decodedActionId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('action_type', 'add')
          .gt('expires_at', now)
          .maybeSingle();

        if (!act) {
          await answerCallbackQuery(botToken, cq.id, 'Session expired.');
          await sendTelegramMessage(botToken, chatId, '⏱️ This session expired. Send /add or /income to start again.');
          return new Response('OK', { status: 200 });
        }

        if (!isPlainObjectPayload(act.payload)) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await answerCallbackQuery(botToken, cq.id, 'Invalid pending action.');
          return new Response('OK', { status: 200 });
        }

        const p = act.payload;
        if (p.step !== 'awaiting_wallet') {
          await answerCallbackQuery(botToken, cq.id, 'Session moved to next step.');
          return new Response('OK', { status: 200 });
        }

        const { data: wallets } = await supabase
          .from('wallets')
          .select('id, name')
          .eq('user_id', linked.userId)
          .order('sort_order')
          .order('name');

        if (!wallets || wallets.length === 0) {
          await answerCallbackQuery(botToken, cq.id, 'No wallet found.');
          await sendTelegramMessage(botToken, chatId, '⚠️ No wallet found. Create a wallet in EXPENSA first.');
          return new Response('OK', { status: 200 });
        }

        await answerCallbackQuery(botToken, cq.id);
        await sendTelegramMessage(
          botToken,
          chatId,
          `Choose a wallet for <b>${escapeTelegramHtml(String(p.description ?? 'transaction'))}</b>:`,
          buildWalletKeyboard(wallets as { id: string; name: string }[], act.id as string, page),
        );
        return new Response('OK', { status: 200 });
      }

      if (action === 'tx_wal' && targetId && extra) {
        const decodedActionId = decodeUuid(targetId);
        const decodedWalletId = decodeUuid(extra);

        if (!decodedActionId || !decodedWalletId) {
          await answerCallbackQuery(botToken, cq.id, 'Invalid wallet selection.');
          return new Response('OK', { status: 200 });
        }

        const now = new Date().toISOString();
        const { data: act, error: actionError } = await supabase
          .from('telegram_pending_actions')
          .select('*')
          .eq('id', decodedActionId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('action_type', 'add')
          .gt('expires_at', now)
          .maybeSingle();

        if (actionError || !act) {
          await answerCallbackQuery(botToken, cq.id, 'Session expired.');
          await sendTelegramMessage(botToken, chatId, '⏱️ This session expired. Send /add or /income to start again.');
          return new Response('OK', { status: 200 });
        }

        if (!isPlainObjectPayload(act.payload)) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await answerCallbackQuery(botToken, cq.id, 'Invalid pending action.');
          return new Response('OK', { status: 200 });
        }

        const p = act.payload;
        if (p.step !== 'awaiting_wallet') {
          await answerCallbackQuery(botToken, cq.id, 'Already selected.');
          return new Response('OK', { status: 200 });
        }

        const txType = parseTransactionType(p.type);
        if (!txType) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', act.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await answerCallbackQuery(botToken, cq.id, 'Invalid transaction type.');
          return new Response('OK', { status: 200 });
        }
        const { data: wallet, error: walletError } = await supabase
          .from('wallets')
          .select('id, name, type, balance')
          .eq('id', decodedWalletId)
          .eq('user_id', linked.userId)
          .maybeSingle();

        if (walletError) {
          await answerCallbackQuery(botToken, cq.id, 'Could not verify wallet.');
          return new Response('OK', { status: 200 });
        }

        if (!wallet) {
          const { data: freshWallets } = await supabase
            .from('wallets')
            .select('id, name')
            .eq('user_id', linked.userId)
            .order('sort_order')
            .order('name');

          if (!freshWallets || freshWallets.length === 0) {
            await supabase
              .from('telegram_pending_actions')
              .delete()
              .eq('id', decodedActionId)
              .eq('user_id', linked.userId)
              .eq('telegram_user_id', tgUserId)
              .eq('action_type', 'add');
            await answerCallbackQuery(botToken, cq.id, 'No wallet found.');
            await sendTelegramMessage(botToken, chatId, '⚠️ No wallet found. Create a wallet in EXPENSA first.');
            return new Response('OK', { status: 200 });
          }

          await answerCallbackQuery(botToken, cq.id, 'Wallet no longer available.');
          await sendTelegramMessage(
            botToken,
            chatId,
            '⚠️ That wallet is no longer available. Choose a wallet:',
            buildWalletKeyboard(freshWallets as { id: string; name: string }[], act.id as string, 0),
          );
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

            const { data: resetCatAction, error: resetCatError } = await supabase
              .from('telegram_pending_actions')
              .update({
                payload: { step: 'awaiting_category', type: txType },
                expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
              })
              .eq('id', decodedActionId)
              .eq('user_id', linked.userId)
              .eq('telegram_user_id', tgUserId)
              .eq('action_type', 'add')
              .contains('payload', { step: 'awaiting_wallet' })
              .gt('expires_at', now)
              .select('id')
              .maybeSingle();

            if (resetCatError || !resetCatAction) {
              await answerCallbackQuery(botToken, cq.id, 'Session expired or already updated.');
              return new Response('OK', { status: 200 });
            }

            await answerCallbackQuery(botToken, cq.id, 'Category no longer available.');
            await sendTelegramMessage(
              botToken,
              chatId,
              '⚠️ The selected category was removed or changed. Please choose again:',
              buildCategoryKeyboard((freshCats ?? []) as { id: string; name: string }[], act.id as string, 0),
            );
            return new Response('OK', { status: 200 });
          }
          description = catCheck.name as string;
        }

        const inlineAmount = typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount > 0 ? p.amount : null;

        if (inlineAmount !== null) {
          const negWarning = getTelegramNegativeBalanceWarning({
            txType,
            walletType: wallet.type as string | null,
            walletBalance: wallet.balance as number | string | null,
            amount: inlineAmount,
            currency,
          });

          const { data: updatedAction, error: updateError } = await supabase
            .from('telegram_pending_actions')
            .update({
              payload: {
                step: 'awaiting_confirm',
                type: txType,
                amount: inlineAmount,
                description,
                categoryId,
                categoryName: typeof p.categoryName === 'string' ? p.categoryName : (categoryId ? description : null),
                walletId: wallet.id,
                walletName: wallet.name,
                allowNegative: Boolean(negWarning),
              },
              expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            })
            .eq('id', decodedActionId)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add')
            .contains('payload', { step: 'awaiting_wallet' })
            .gt('expires_at', now)
            .select('id')
            .maybeSingle();

          if (updateError || !updatedAction) {
            await answerCallbackQuery(botToken, cq.id, 'Already selected or session expired.');
            return new Response('OK', { status: 200 });
          }

          const { data: prefRow } = await supabase
            .from('telegram_notification_preferences')
            .select('transaction_confirmation_enabled')
            .eq('user_id', linked.userId)
            .maybeSingle();
          const confirmEnabled = prefRow?.transaction_confirmation_enabled ?? true;

          if (!confirmEnabled && !negWarning) {
            const { data: instantRes, error: instantErr } = await supabase.rpc(
              'save_telegram_transaction_instant',
              {
                p_action_id: decodedActionId,
                p_user_id: linked.userId,
                p_telegram_user_id: tgUserId,
              },
            );
            if (instantErr || !instantRes?.success) {
              await answerCallbackQuery(botToken, cq.id, 'Could not confirm save.');
              await sendTelegramMessage(
                botToken,
                chatId,
                '⚠️ Could not confirm instant save. Please check /recent before retrying, or send /cancel to start over.',
              );
              return new Response('OK', { status: 200 });
            }
            await answerCallbackQuery(botToken, cq.id, 'Saved!');
            await sendTelegramMessage(
              botToken,
              chatId,
              `✅ ${txType === 'income' ? 'Income' : 'Expense'} saved successfully!\n\n<b>${escapeTelegramHtml(description)}</b> · ${formatCurrency(inlineAmount, currency)}\nWallet: <b>${escapeTelegramHtml(String(wallet.name))}</b>`,
              {
                inline_keyboard: [
                  [{ text: '↩ Undo', callback_data: `tx_undo:${instantRes.undo_token}` }],
                ],
              },
            );
            return new Response('OK', { status: 200 });
          }

          await answerCallbackQuery(botToken, cq.id);
          await sendTelegramMessage(
            botToken,
            chatId,
            `Confirm transaction:\n\n${formatTelegramTxSummary({
              txType,
              description,
              categoryName: typeof p.categoryName === 'string' ? p.categoryName : (categoryId ? description : null),
              walletName: String(wallet.name),
              amount: inlineAmount,
              currency,
            })}${negWarning ?? ''}`,
            {
              inline_keyboard: [
                [
                  { text: 'Confirm', callback_data: `act_confirm:${act.id}` },
                  { text: 'Cancel', callback_data: `act_cancel:${act.id}` },
                ],
              ],
            },
          );
          return new Response('OK', { status: 200 });
        }

        const { data: updatedAction, error: updateError } = await supabase
          .from('telegram_pending_actions')
          .update({
            payload: {
              step: 'awaiting_amount',
              type: txType,
              categoryId,
              categoryName: p.categoryName ?? null,
              description,
              walletId: wallet.id,
              walletName: wallet.name,
            },
            expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          })
          .eq('id', decodedActionId)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('action_type', 'add')
          .contains('payload', { step: 'awaiting_wallet' })
          .gt('expires_at', now)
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
          `Enter amount for <b>${escapeTelegramHtml(description)}</b> (${escapeTelegramHtml(String(wallet.name))}):`,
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

    // Handle Telegram voice/audio transaction drafts. No transaction is written here.
    const voiceFile = msg.voice ?? msg.audio;
    if (voiceFile) {
      try {
      const voiceUpdateId=update.update_id??msg.message_id;
      const {data: rateLimit,error: rateLimitError}=await supabase.rpc('claim_telegram_voice_request',{
        p_user_id:linked.userId,p_telegram_user_id:tgUserId,p_telegram_update_id:voiceUpdateId,
      });
      if(rateLimitError||!rateLimit?.allowed){
        const retry=Number(rateLimit?.retry_after_seconds??60);
        await sendTelegramMessage(botToken,chatId,rateLimitError
          ? '⚠️ Voice assistant is temporarily unavailable. Please try again shortly.'
          : `⏳ Voice request limit reached. Please try again in about ${retry} seconds.`);
        return new Response('OK',{status:200});
      }
      const downloaded = await downloadTelegramAudio(botToken,voiceFile.file_id,voiceFile.mime_type);
      if ('error' in downloaded) { await sendTelegramMessage(botToken,chatId,`❌ ${downloaded.error}`); return new Response('OK',{status:200}); }
      const transcript = await transcribeTelegramVoice(downloaded.bytes,downloaded.mimeType);
      const {data: cats}=await supabase.from('categories').select('id,name,type').eq('user_id',linked.userId).order('sort_order').order('name');
      const categoryRows=(cats??[]) as Array<{id:string;name:string;type:string}>;
      const timezone=String(profile?.timezone||'UTC');
      const capturedAt=typeof msg.date==='number'?new Date(msg.date*1000):new Date();
      const localNow=getLocalDateTimeParts(capturedAt,timezone);
      const extracted=await extractVoiceTransaction(transcript.transcription,categoryRows.map(c=>c.name),currency,localNow.date,localNow.time);
      const resolvedDateTime=resolveVoiceDateTime(transcript.transcription,extracted.transaction_date,extracted.transaction_time,capturedAt,timezone);
      extracted.transaction_date=resolvedDateTime.date;
      extracted.transaction_time=resolvedDateTime.time;
      if(extracted.clarification==='What date should I use? Please say the date clearly.')extracted.clarification=null;
      const matched=categoryRows.find(c=>c.name===extracted.category&&c.type===extracted.transaction_type);
      const {data: wallets}=await supabase.from('wallets').select('id,name,currency').eq('user_id',linked.userId).order('sort_order').order('name');
      const walletRows=(wallets??[]) as Array<{id:string;name:string;currency:string}>;
      const selectedWallet=walletRows.length===1&&walletRows[0].currency===extracted.currency?walletRows[0]:null;
      let draft:Record<string,unknown>={...extracted,category_id:matched?.id??null,category_name:matched?.name??null,category_created_by_ai:false,wallet_id:selectedWallet?.id??null,wallet_name:selectedWallet?.name??null};
      // Persist the owned, expiring draft before creating any AI category.
      const {data:pending,error:pendingError}=await supabase.from('telegram_pending_voice_transactions').insert({
        user_id:linked.userId,telegram_user_id:tgUserId,telegram_update_id:update.update_id??msg.message_id,
        telegram_message_id:msg.message_id,original_transcription:transcript.transcription,detected_language:transcript.detectedLanguage,
        draft,status:'pending',expires_at:new Date(Date.now()+30*60*1000).toISOString(),
      }).select('id').single();
      if(pendingError||!pending){console.error('Could not create Telegram voice draft:',pendingError);await sendTelegramMessage(botToken,chatId,'⚠️ I could not create a safe preview. Nothing was saved. Please try again.');return new Response('OK',{status:200});}
      if(extracted.transaction_type){
        const resolved=await resolveOrCreateVoiceCategory(supabase,linked.userId,extracted.transaction_type,{
          amount:extracted.amount,description:extracted.description,transcription:transcript.transcription,
          confidence:extracted.confidence,suggestedCategory:extracted.category,
          proposedNewCategory:extracted.proposed_new_category,
        },categoryRows as CategoryRecord[]);
        if(resolved.categoryId){
          const enrichedDraft={...draft,category_id:resolved.categoryId,category_name:resolved.categoryName,category_created_by_ai:resolved.createdByAi};
          const {data:updated,error:updateError}=await supabase.from('telegram_pending_voice_transactions').update({draft:enrichedDraft,updated_at:new Date().toISOString()})
            .eq('id',pending.id).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','pending').select('id').maybeSingle();
          if(updateError||!updated){
            if(resolved.createdByAi){
              const {error:cleanupError}=await supabase.from('categories').delete().eq('id',resolved.categoryId).eq('user_id',linked.userId).eq('is_ai_created',true);
              if(cleanupError)console.error('Could not clean up orphan AI voice category:',cleanupError);
            }
            console.error('Could not enrich Telegram voice draft with category:',updateError);
          }else{
            draft=enrichedDraft;
          }
        }
      }
      const keyboard=voiceKeyboard(String(pending.id),selectedWallet?[]:walletRows.slice(0,20),0,!selectedWallet&&walletRows.length>20);
      await sendTelegramMessage(botToken,chatId,voicePreview(draft,transcript.transcription,selectedWallet?.name??null),keyboard);
      return new Response('OK',{status:200});
      } catch (voiceError) {
        console.error('Telegram voice processing failed:', voiceError instanceof Error ? voiceError.message : 'Unknown voice processing error');
        await sendTelegramMessage(botToken,chatId,'⚠️ I could not process that voice message right now. Nothing was saved. Please try again in a moment.');
      }
      return new Response('OK',{status:200});
    }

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
        .select('id, name, type')
        .eq('user_id', linked.userId)
        .eq('type', 'expense');
      const catRecords = (cats ?? []) as CategoryRecord[];
      const catNames = catRecords.map((c) => c.name);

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
      const receiptCapturedAt = typeof msg.date === 'number' ? new Date(msg.date * 1000) : new Date();
      const receiptLocalNow = getLocalDateTimeParts(receiptCapturedAt, String(profile?.timezone || 'UTC'));
      extraction.data.date = extraction.data.date && isValidLocalDate(extraction.data.date) ? extraction.data.date : receiptLocalNow.date;
      extraction.data.time = normalizeLocalTime(extraction.data.time) ?? receiptLocalNow.time;
      extraction.data.uncertainFields = extraction.data.uncertainFields.filter((field) => field !== 'date' && field !== 'time');

      const idempotencyKey = `tg-${update.update_id ?? msg.message_id}`;
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      const { data: pending, error: pendingInsertError } = await supabase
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

      if (pendingInsertError || !pending) {
        console.error('Could not create pending Telegram receipt draft:', pendingInsertError?.message ?? 'No pending receipt returned');
        await sendTelegramMessage(
          botToken,
          chatId,
          '⚠️ I read the receipt, but could not save a review draft. No transaction was created. Please try sending the receipt again.',
        );
        return new Response('OK', { status: 200 });
      }

      // Persist the review draft before creating any AI category. A failed insert
      // must never leave an unused category behind.
      const resolvedCat = await resolveOrCreateReceiptCategory(
        supabase,
        linked.userId,
        'expense',
        extraction.data,
        catRecords,
      );
      const enrichedData: ExtractedReceiptData = {
        ...extraction.data,
        suggestedCategory: resolvedCat.categoryName ?? extraction.data.suggestedCategory,
        categoryId: resolvedCat.categoryId,
        categoryName: resolvedCat.categoryName,
        categoryCreatedByAi: resolvedCat.createdByAi,
      };
      const { data: enrichedPending, error: enrichError } = await supabase
        .from('telegram_pending_receipts')
        .update({
          extracted_data: enrichedData,
          uncertain_fields: enrichedData.uncertainFields,
        })
        .eq('id', pending.id)
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle();
      if (enrichError || !enrichedPending) {
        console.error('Could not attach resolved category to pending receipt:', enrichError?.message ?? 'Pending receipt was no longer editable');
        // Best-effort cleanup: never retain a newly-created AI category when its
        // review draft could not be enriched. A concurrently-used category is
        // protected by its transaction foreign key.
        if (resolvedCat.createdByAi && resolvedCat.categoryId) {
          const { error: cleanupError } = await supabase
            .from('categories')
            .delete()
            .eq('id', resolvedCat.categoryId)
            .eq('user_id', linked.userId)
            .eq('is_ai_created', true);
          if (cleanupError) {
            console.error('Could not clean up unused AI receipt category:', cleanupError.message);
          }
        }
        // Keep the persisted receipt reviewable; the user can choose a category manually.
        await sendTelegramMessage(
          botToken,
          chatId,
          formatReceiptPreview(extraction.data),
          receiptKeyboard(pending.id as string),
        );
        return new Response('OK', { status: 200 });
      }
      await sendTelegramMessage(
        botToken,
        chatId,
        formatReceiptPreview(enrichedData),
        receiptKeyboard(pending.id as string),
      );
      return new Response('OK', { status: 200 });
    }

    // Handle conversational edits to a pending voice transaction draft.
    if(text&&!text.startsWith('/')){
      const {data: voiceEditing}=await supabase.from('telegram_pending_voice_transactions').select('*')
        .eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','awaiting_details')
        .gt('expires_at',new Date().toISOString()).order('updated_at',{ascending:false}).limit(1).maybeSingle();
      if(voiceEditing){
        const draft={...(voiceEditing.draft as Record<string,unknown>)};
        const field=String(draft.editing_field??'');
        let valid=true;
        if(field==='amount'){const n=Number(text);valid=/^\d{1,12}(?:\.\d{1,2})?$/.test(text)&&Number.isFinite(n)&&n>0&&n<=999999999999.99;if(valid)draft.amount=n;}
        else if(field==='transaction_type'){const v=text.toLowerCase();valid=v==='income'||v==='expense';if(valid){if(draft.transaction_type!==v){draft.category_id=null;draft.category_name=null;}draft.transaction_type=v;}}
        else if(field==='description'){valid=text.length<=500&&text.trim().length>0;if(valid)draft.description=text.trim();}
        else if(field==='currency'){const v=text.trim().toUpperCase();valid=['INR','USD','EUR','GBP'].includes(v);if(valid){draft.currency=v;if(draft.wallet_id){const {data: oldWallet}=await supabase.from('wallets').select('currency').eq('id',draft.wallet_id).eq('user_id',linked.userId).maybeSingle();if(oldWallet?.currency!==v){draft.wallet_id=null;draft.wallet_name=null;}}}}
        else if(field==='transaction_date'){valid=isValidLocalDate(text);if(valid)draft.transaction_date=text;}
        else if(field==='transaction_time'){const time=normalizeLocalTime(text);valid=Boolean(time);if(valid)draft.transaction_time=time;}
        else valid=false;
        if(!valid){await sendTelegramMessage(botToken,chatId,'⚠️ That value is invalid. Please try again using the requested format.');return new Response('OK',{status:200});}
        delete draft.editing_field;
        draft.user_reviewed = true;
        draft.clarification = !draft.transaction_type ? 'Was this an income or an expense?'
          : !(typeof draft.amount === 'number' && draft.amount > 0) ? 'What amount should I use?'
          : !(typeof draft.description === 'string' && draft.description.trim()) ? 'What was this transaction for?'
          : !(typeof draft.transaction_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(draft.transaction_date)) ? 'What date should I use?'
          : ((typeof draft.confidence !== 'number' || draft.confidence < 0.7) && draft.user_reviewed !== true) ? 'Please review this low-confidence interpretation carefully.'
          : null;
        const {data: wallet}=draft.wallet_id?await supabase.from('wallets').select('id,name,currency').eq('id',draft.wallet_id).eq('user_id',linked.userId).maybeSingle():{data:null};
        if(wallet&&wallet.currency!==draft.currency)draft.clarification='Selected account currency does not match. Choose a compatible account.';
        const {data: updated}=await supabase.from('telegram_pending_voice_transactions').update({draft,status:'pending',updated_at:new Date().toISOString()})
          .eq('id',voiceEditing.id).eq('user_id',linked.userId).eq('telegram_user_id',tgUserId).eq('status','awaiting_details').select('id').maybeSingle();
        if(updated)await sendTelegramMessage(botToken,chatId,voicePreview(draft,String(voiceEditing.original_transcription),wallet?.name??null),voiceKeyboard(String(voiceEditing.id)));
        else await sendTelegramMessage(botToken,chatId,'⚠️ This draft is no longer editable.');
        return new Response('OK',{status:200});
      }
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
        const now = new Date().toISOString();

        if (new Date(editingReceipt.expires_at).getTime() <= Date.now()) {
          await supabase
            .from('telegram_pending_receipts')
            .update({ status: 'expired', editing_field: null })
            .eq('id', editingReceipt.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('status', 'editing');

          await sendTelegramMessage(botToken, chatId, '⌛ This receipt has expired. Please upload it again.');
          return new Response('OK', { status: 200 });
        }

        const d = { ...(editingReceipt.extracted_data as ExtractedReceiptData) };
        const field = editingReceipt.editing_field as string;
        const allowedFields = ['amount', 'merchant', 'category', 'date', 'time', 'payment', 'notes'];

        if (!allowedFields.includes(field)) {
          await sendTelegramMessage(botToken, chatId, '⚠️ Invalid receipt field. Please reopen receipt editing.');
          return new Response('OK', { status: 200 });
        }

        if (field === 'amount') {
          const value = text.trim();
          if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(value)) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Enter a positive amount with up to 2 decimal places.');
            return new Response('OK', { status: 200 });
          }
          const val = Number(value);
          if (!Number.isFinite(val) || val <= 0 || val > 999999999999.99) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Amount is outside the allowed range.');
            return new Response('OK', { status: 200 });
          }
          d.amount = val;
        } else if (field === 'merchant') {
          const value = text.trim();
          if (!value || value.length > 120) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Merchant must contain 1–120 characters.');
            return new Response('OK', { status: 200 });
          }
          d.merchant = value;
        } else if (field === 'category') {
          const value = text.trim();
          if (!value || value.length > 80) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Category must contain 1–80 characters.');
            return new Response('OK', { status: 200 });
          }
          d.suggestedCategory = value;
        } else if (field === 'date') {
          const value = text.trim();
          const validFormat = /^\d{4}-\d{2}-\d{2}$/.test(value);
          const [year, month, day] = value.split('-').map(Number);
          const date = validFormat ? new Date(Date.UTC(year, month - 1, day)) : null;
          const validDate = !!date
            && date.getUTCFullYear() === year
            && date.getUTCMonth() === month - 1
            && date.getUTCDate() === day;

          if (!validDate) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Enter a real calendar date as YYYY-MM-DD.');
            return new Response('OK', { status: 200 });
          }
          d.date = value;
        } else if (field === 'time') {
          const value = normalizeLocalTime(text.trim());
          if (!value) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Enter a valid time as HH:mm (24-hour format).');
            return new Response('OK', { status: 200 });
          }
          d.time = value;
        } else if (field === 'payment') {
          const value = text.trim();
          if (!value || value.length > 80) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Payment method must contain 1–80 characters.');
            return new Response('OK', { status: 200 });
          }
          d.paymentMethod = value;
        } else if (field === 'notes') {
          const value = text.trim();
          if (value.length > 500) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Notes cannot exceed 500 characters.');
            return new Response('OK', { status: 200 });
          }
          d.notes = value;
        }

        d.uncertainFields = Array.isArray(d.uncertainFields)
          ? d.uncertainFields.filter((f) => f !== field)
          : [];

        const { data: updatedReceipt } = await supabase
          .from('telegram_pending_receipts')
          .update({
            extracted_data: d,
            uncertain_fields: d.uncertainFields,
            status: 'pending',
            editing_field: null,
          })
          .eq('id', editingReceipt.id)
          .eq('user_id', linked.userId)
          .eq('telegram_user_id', tgUserId)
          .eq('status', 'editing')
          .gt('expires_at', now)
          .select('id')
          .maybeSingle();

        if (!updatedReceipt) {
          await sendTelegramMessage(botToken, chatId, '⌛ Receipt expired or changed. Please upload it again.');
          return new Response('OK', { status: 200 });
        }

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
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', activeAdd.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await sendTelegramMessage(botToken, chatId, '⏱️ This transaction session expired. Send /add or /income to start again.');
          return new Response('OK', { status: 200 });
        }

        if (!isPlainObjectPayload(activeAdd.payload)) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', activeAdd.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await sendTelegramMessage(botToken, chatId, '⚠️ Invalid transaction state. Send /add or /income to start again.');
          return new Response('OK', { status: 200 });
        }

        const p = activeAdd.payload;
        const txType = parseTransactionType(p.type);
        if (!txType) {
          await supabase
            .from('telegram_pending_actions')
            .delete()
            .eq('id', activeAdd.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add');
          await sendTelegramMessage(botToken, chatId, '⚠️ Invalid transaction state. Send /add or /income to start again.');
          return new Response('OK', { status: 200 });
        }
        const currentNow = new Date().toISOString();

        if (p.step === 'awaiting_custom_desc') {
          const desc = text.slice(0, 120).trim();
          if (!desc) {
            await sendTelegramMessage(botToken, chatId, '⚠️ Please type a valid description.');
            return new Response('OK', { status: 200 });
          }

          const { data: wallets } = await supabase
            .from('wallets')
            .select('id, name')
            .eq('user_id', linked.userId)
            .order('sort_order')
            .order('name');

          if (!wallets || wallets.length === 0) {
            await supabase
              .from('telegram_pending_actions')
              .delete()
              .eq('id', activeAdd.id)
              .eq('user_id', linked.userId)
              .eq('telegram_user_id', tgUserId)
              .eq('action_type', 'add');
            await sendTelegramMessage(
              botToken,
              chatId,
              '⚠️ No wallet found. Create a wallet in EXPENSA before adding transactions.',
            );
            return new Response('OK', { status: 200 });
          }

          const { data: updatedDescAction, error: descUpdateError } = await supabase
            .from('telegram_pending_actions')
            .update({
              payload: { step: 'awaiting_wallet', type: txType, categoryId: null, description: desc },
              expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            })
            .eq('id', activeAdd.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add')
            .contains('payload', { step: 'awaiting_custom_desc' })
            .gt('expires_at', currentNow)
            .select('id')
            .maybeSingle();

          if (descUpdateError || !updatedDescAction) {
            await sendTelegramMessage(botToken, chatId, '⏱️ Session expired or already updated. Send /add or /income to start again.');
            return new Response('OK', { status: 200 });
          }

          await sendTelegramMessage(
            botToken,
            chatId,
            `Choose a wallet for <b>${escapeTelegramHtml(desc)}</b>:`,
            buildWalletKeyboard(wallets as { id: string; name: string }[], activeAdd.id as string, 0),
          );
          return new Response('OK', { status: 200 });
        }

        if (p.step === 'awaiting_amount') {
          const parsedAmt = validateTransactionAmount(text);
          if (!parsedAmt.ok) {
            await sendTelegramMessage(botToken, chatId, `⚠️ ${parsedAmt.error}`);
            return new Response('OK', { status: 200 });
          }

          const categoryId = typeof p.categoryId === 'string' && p.categoryId ? p.categoryId : null;
          const walletId = typeof p.walletId === 'string' && p.walletId ? p.walletId : null;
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
              const { data: resetCatAction, error: resetCatErr } = await supabase
                .from('telegram_pending_actions')
                .update({ payload: { step: 'awaiting_category', type: txType } })
                .eq('id', activeAdd.id)
                .eq('user_id', linked.userId)
                .eq('telegram_user_id', tgUserId)
                .eq('action_type', 'add')
                .contains('payload', { step: 'awaiting_amount' })
                .gt('expires_at', currentNow)
                .select('id')
                .maybeSingle();
              if (resetCatErr || !resetCatAction) {
                return new Response('OK', { status: 200 });
              }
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

          const { data: walletCheck } = walletId
            ? await supabase
                .from('wallets')
                .select('id, name, type, balance')
                .eq('id', walletId)
                .eq('user_id', linked.userId)
                .maybeSingle()
            : { data: null };

          if (!walletCheck) {
            const { data: freshWallets } = await supabase
              .from('wallets')
              .select('id, name')
              .eq('user_id', linked.userId)
              .order('sort_order')
              .order('name');
            if (!freshWallets || freshWallets.length === 0) {
              await supabase
                .from('telegram_pending_actions')
                .delete()
                .eq('id', activeAdd.id)
                .eq('user_id', linked.userId)
                .eq('telegram_user_id', tgUserId)
                .eq('action_type', 'add');
              await sendTelegramMessage(botToken, chatId, '⚠️ No wallet found. Create a wallet in EXPENSA first.');
              return new Response('OK', { status: 200 });
            }
            const { data: resetWalAction, error: resetWalErr } = await supabase
              .from('telegram_pending_actions')
              .update({
                payload: {
                  step: 'awaiting_wallet',
                  type: txType,
                  categoryId,
                  description,
                  amount: parsedAmt.amount,
                },
                expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
              })
              .eq('id', activeAdd.id)
              .eq('user_id', linked.userId)
              .eq('telegram_user_id', tgUserId)
              .eq('action_type', 'add')
              .contains('payload', { step: 'awaiting_amount' })
              .gt('expires_at', currentNow)
              .select('id')
              .maybeSingle();
            if (resetWalErr || !resetWalAction) {
              return new Response('OK', { status: 200 });
            }
            await sendTelegramMessage(
              botToken,
              chatId,
              '⚠️ The selected wallet is no longer available. Please choose a wallet:',
              buildWalletKeyboard(freshWallets as { id: string; name: string }[], activeAdd.id as string, 0),
            );
            return new Response('OK', { status: 200 });
          }

          const negWarning = getTelegramNegativeBalanceWarning({
            txType,
            walletType: walletCheck.type as string | null,
            walletBalance: walletCheck.balance as number | string | null,
            amount: parsedAmt.amount,
            currency,
          });

          const { data: updatedConfirmAction, error: confirmUpdateErr } = await supabase
            .from('telegram_pending_actions')
            .update({
              payload: {
                step: 'awaiting_confirm',
                type: txType,
                amount: parsedAmt.amount,
                description,
                categoryId,
                categoryName: typeof p.categoryName === 'string' ? p.categoryName : (categoryId ? description : null),
                walletId: walletCheck.id,
                walletName: walletCheck.name,
                allowNegative: Boolean(negWarning),
              },
              expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
            })
            .eq('id', activeAdd.id)
            .eq('user_id', linked.userId)
            .eq('telegram_user_id', tgUserId)
            .eq('action_type', 'add')
            .contains('payload', { step: 'awaiting_amount' })
            .gt('expires_at', currentNow)
            .select('id')
            .maybeSingle();

          if (confirmUpdateErr || !updatedConfirmAction) {
            await sendTelegramMessage(botToken, chatId, '⏱️ Session expired or already updated. Send /add or /income to start again.');
            return new Response('OK', { status: 200 });
          }

          const { data: prefRow } = await supabase
            .from('telegram_notification_preferences')
            .select('transaction_confirmation_enabled')
            .eq('user_id', linked.userId)
            .maybeSingle();
          const confirmEnabled = prefRow?.transaction_confirmation_enabled ?? true;

          if (!confirmEnabled && !negWarning) {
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
                '⚠️ Could not confirm instant save. Please check /recent before retrying, or send /cancel to start over.',
              );
              return new Response('OK', { status: 200 });
            }
            await sendTelegramMessage(
              botToken,
              chatId,
              `✅ ${txType === 'income' ? 'Income' : 'Expense'} saved successfully!\n\n<b>${escapeTelegramHtml(description)}</b> · ${formatCurrency(parsedAmt.amount, currency)}\nWallet: <b>${escapeTelegramHtml(String(walletCheck.name))}</b>`,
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
            `Confirm transaction:\n\n${formatTelegramTxSummary({
              txType,
              description,
              categoryName: typeof p.categoryName === 'string' ? p.categoryName : (categoryId ? description : null),
              walletName: String(walletCheck.name),
              amount: parsedAmt.amount,
              currency,
            })}${negWarning ?? ''}`,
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
        .map((w) => `• ${escapeTelegramHtml(String(w.name))}: ${formatCurrency(Number(w.balance), currency)}`)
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
        .eq('is_reversed', false)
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
    } else if (cmd === '/add' || cmd === '/income' || cmd === '/incom') {
      const isIncome = cmd === '/income' || cmd === '/incom';
      const txType = isIncome ? 'income' : 'expense';

      // Clear any stale pending add action to prevent duplicate interactions
      await supabase
        .from('telegram_pending_actions')
        .delete()
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId)
        .eq('action_type', 'add');

      // Fetch fresh user categories (all types for validation) and wallets
      const [{ data: allRawCategories }, { data: userWallets }] = await Promise.all([
        supabase
          .from('categories')
          .select('id, name, type')
          .eq('user_id', linked.userId)
          .order('sort_order')
          .order('name'),
        supabase
          .from('wallets')
          .select('id, name, type, balance')
          .eq('user_id', linked.userId)
          .order('sort_order')
          .order('name'),
      ]);

      const typedCategories = (allRawCategories ?? []) as TelegramTypedCategoryOption[];
      const scopedCategories = typedCategories.filter((c) => c.type === txType);
      const { categories: uniqueCats, duplicateNames } = deduplicateCategories(scopedCategories);
      if (duplicateNames.length > 0) {
        console.warn('Duplicate category names detected for user', linked.userId, duplicateNames);
      }

      const parsedCmd = parseTelegramTransactionCommand(
        txType,
        args,
        typedCategories,
        (userWallets ?? []) as { id: string; name: string }[],
      );

      if (parsedCmd.mode === 'error') {
        await sendTelegramMessage(
          botToken,
          chatId,
          `⚠️ ${escapeTelegramHtml(parsedCmd.error)}`,
        );
        return new Response('OK', { status: 200 });
      }

      if (parsedCmd.mode === 'interactive') {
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
            buildCategoryKeyboard(uniqueCats, act.id as string, 0),
          );
        }
        return new Response('OK', { status: 200 });
      }

      if (parsedCmd.mode === 'direct_confirm') {
        const matchedWallet = (userWallets ?? []).find((w) => w.id === parsedCmd.wallet.id);
        const negWarning = getTelegramNegativeBalanceWarning({
          txType,
          walletType: (matchedWallet?.type as string | null) ?? null,
          walletBalance: (matchedWallet?.balance as number | string | null) ?? null,
          amount: parsedCmd.amount,
          currency,
        });
        const { data: act, error: actionError } = await supabase
          .from('telegram_pending_actions')
          .insert({
            user_id: linked.userId,
            telegram_user_id: tgUserId,
            action_type: 'add',
            payload: {
              step: 'awaiting_confirm',
              type: txType,
              amount: parsedCmd.amount,
              description: parsedCmd.description,
              categoryId: parsedCmd.category.id,
              categoryName: parsedCmd.category.name,
              walletId: parsedCmd.wallet.id,
              walletName: parsedCmd.wallet.name,
              allowNegative: Boolean(negWarning),
            },
            expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          })
          .select()
          .single();

        if (actionError) throw actionError;

        if (act) {
          await sendTelegramMessage(
            botToken,
            chatId,
            `Confirm transaction:\n\n${formatTelegramTxSummary({
              txType,
              description: parsedCmd.description,
              categoryName: parsedCmd.category.name,
              walletName: parsedCmd.wallet.name,
              amount: parsedCmd.amount,
              currency,
            })}${negWarning ?? ''}`,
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
        return new Response('OK', { status: 200 });
      }

      // Shorthand flow: /add 43 tea, /income 5000 Freelance payment
      const { data: act, error: actionError } = await supabase
        .from('telegram_pending_actions')
        .insert({
          user_id: linked.userId,
          telegram_user_id: tgUserId,
          action_type: 'add',
          payload: {
            step: 'awaiting_category',
            type: txType,
            amount: parsedCmd.amount,
            description: parsedCmd.description,
          },
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        })
        .select()
        .single();

      if (actionError) throw actionError;

      if (act) {
        await sendTelegramMessage(
          botToken,
          chatId,
          `Choose ${isIncome ? 'an income' : 'an expense'} category for <b>${escapeTelegramHtml(parsedCmd.description)}</b> (${formatCurrency(parsedCmd.amount, currency)}):`,
          buildCategoryKeyboard(uniqueCats, act.id as string, 0),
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
      await supabase
        .from('telegram_pending_voice_transactions')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('user_id', linked.userId)
        .eq('telegram_user_id', tgUserId)
        .in('status', ['pending', 'awaiting_details'])
        .gt('expires_at', new Date().toISOString());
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
