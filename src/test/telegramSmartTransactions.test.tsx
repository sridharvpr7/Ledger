
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '../App';
import {
  buildCategoryKeyboard,
  validateTransactionAmount,
  encodeUuid,
  decodeUuid,
} from '../../supabase/functions/_shared/telegramFlow';

describe('Telegram Smart Transactions — Dynamic Categories & Validation', () => {
  const actionId = '123e4567-e89b-12d3-a456-426614174000';

  const cats = Array.from({ length: 10 }, (_, i) => ({
    id: `550e8400-e29b-41d4-a716-44665544000${i}`,
    name: `Category ${i + 1}`,
  }));

  it('builds dynamic category buttons with Other, Cancel, and pagination', () => {
    const encodedAction = encodeUuid(actionId);

    const page0 = buildCategoryKeyboard(cats, actionId, 0, 8);

    expect(page0.inline_keyboard[0]).toEqual([
      {
        text: 'Category 1',
        callback_data: `tx_cat:${encodedAction}:${encodeUuid(cats[0].id)}`,
      },
      {
        text: 'Category 2',
        callback_data: `tx_cat:${encodedAction}:${encodeUuid(cats[1].id)}`,
      },
    ]);

    // Page 0: 4 category rows + Next + Other/Cancel
    expect(page0.inline_keyboard[4]).toEqual([
      { text: 'Next ➡️', callback_data: `tx_cat_page:${actionId}:1` },
    ]);

    expect(page0.inline_keyboard[5]).toEqual([
      { text: 'Other', callback_data: `tx_cat_other:${actionId}` },
      { text: 'Cancel', callback_data: `act_cancel:${actionId}` },
    ]);

    const page1 = buildCategoryKeyboard(cats, actionId, 1, 8);

    expect(page1.inline_keyboard[0]).toEqual([
      {
        text: 'Category 9',
        callback_data: `tx_cat:${encodedAction}:${encodeUuid(cats[8].id)}`,
      },
      {
        text: 'Category 10',
        callback_data: `tx_cat:${encodedAction}:${encodeUuid(cats[9].id)}`,
      },
    ]);

    expect(page1.inline_keyboard[1]).toEqual([
      { text: '⬅️ Prev', callback_data: `tx_cat_page:${actionId}:0` },
    ]);
  });

  it('encodes UUID category callbacks within Telegram 64-byte limit', () => {
    const categoryId = '550e8400-e29b-41d4-a716-446655440000';

    const encodedAction = encodeUuid(actionId);
    const encodedCategory = encodeUuid(categoryId);

    const callback = `tx_cat:${encodedAction}:${encodedCategory}`;

    expect(new TextEncoder().encode(callback).length).toBeLessThanOrEqual(64);
    expect(decodeUuid(encodedAction)).toBe(actionId);
    expect(decodeUuid(encodedCategory)).toBe(categoryId);
  });

  it('rejects malformed UUID callback values', () => {
    expect(decodeUuid('invalid')).toBeNull();
    expect(decodeUuid('123456789012345678901')).toBeNull();
    expect(() => encodeUuid('invalid-id')).toThrow('Invalid UUID');
  });

  it('validates transaction amounts strictly (positive, <= 2 decimals, within bounds)', () => {
    expect(validateTransactionAmount('50')).toEqual({ ok: true, amount: 50 });
    expect(validateTransactionAmount('₹1,250.75')).toEqual({ ok: true, amount: 1250.75 });

    expect(validateTransactionAmount('0').ok).toBe(false);
    expect(validateTransactionAmount('-25').ok).toBe(false);
    expect(validateTransactionAmount('12.345').ok).toBe(false);
    expect(validateTransactionAmount('abc').ok).toBe(false);
    expect(validateTransactionAmount('1000000000000').ok).toBe(false);
  });
});

describe('Telegram Smart Transactions — Settings UI Confirmation Toggle', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults Transaction Confirmation ON and toggles to OFF with 30-second Undo description', () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Settings' })[0]);

    const toggle = screen.getByRole('checkbox', { name: /transaction confirmation/i });
    expect(toggle).toBeChecked();

    expect(
      screen.getByText('Ask for confirmation before saving Telegram transactions.'),
    ).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();

    expect(
      screen.getByText('Save Telegram transactions immediately with a 30-second Undo option.'),
    ).toBeInTheDocument();
  });
});
