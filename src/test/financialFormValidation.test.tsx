import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App';

describe('financial form native validation', () => {
  beforeEach(() => localStorage.clear());

  it('blocks an empty transaction and rejects zero or negative amounts', () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /add transaction/i })[0]);

    const dialog = screen.getByRole('dialog', { name: 'Add transaction' });
    const form = dialog.querySelector('form');
    expect(form).not.toBeNull();
    const amount = within(dialog).getByPlaceholderText('0') as HTMLInputElement;
    const date = dialog.querySelector('input[type="date"]') as HTMLInputElement;
    const wallet = dialog.querySelector('select') as HTMLSelectElement;

    expect(amount.required).toBe(true);
    expect(amount.min).toBe('0.01');
    expect(date.required).toBe(true);
    expect(wallet.required).toBe(true);
    expect(form?.checkValidity()).toBe(false);

    fireEvent.change(amount, { target: { value: '0' } });
    expect(amount.checkValidity()).toBe(false);
    fireEvent.change(amount, { target: { value: '-1' } });
    expect(amount.checkValidity()).toBe(false);
    fireEvent.change(amount, { target: { value: '12.50' } });
    expect(amount.checkValidity()).toBe(true);
  });

  it('requires bill name, positive amount, due date, and wallet before submit', async () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Bills & reminders' })[0]);
    const addBillButtons = await screen.findAllByRole('button', { name: 'Add bill' });
    fireEvent.click(addBillButtons[addBillButtons.length - 1]);

    const dialog = await screen.findByRole('dialog', { name: 'Add bill' });
    const form = dialog.querySelector('form');
    expect(form).not.toBeNull();
    const name = within(dialog).getByPlaceholderText('e.g. Water bill') as HTMLInputElement;
    const amount = dialog.querySelector('input[type="number"]') as HTMLInputElement;
    const date = dialog.querySelector('input[type="date"]') as HTMLInputElement;
    const wallet = dialog.querySelector('select') as HTMLSelectElement;

    expect(name.required).toBe(true);
    expect(amount.required).toBe(true);
    expect(amount.min).toBe('0.01');
    expect(date.required).toBe(true);
    expect(wallet.required).toBe(true);
    expect(form?.checkValidity()).toBe(false);

    fireEvent.change(name, { target: { value: 'Electricity' } });
    fireEvent.change(amount, { target: { value: '0' } });
    expect(amount.checkValidity()).toBe(false);
    fireEvent.change(amount, { target: { value: '1500.25' } });
    expect(amount.checkValidity()).toBe(true);
  });
  it('requires a bill name and positive amount when editing a bill', async () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Bills & reminders' })[0]);
    const editButtons = await screen.findAllByRole('button', { name: /^Edit /i });
    fireEvent.click(editButtons[0]);

    const dialog = await screen.findByRole('dialog', { name: 'Edit bill' });
    const form = dialog.querySelector('form');
    const name = dialog.querySelector('input[type="text"]') as HTMLInputElement;
    const amount = dialog.querySelector('input[type="number"]') as HTMLInputElement;
    const date = dialog.querySelector('input[type="date"]') as HTMLInputElement;

    expect(name.required).toBe(true);
    expect(amount.required).toBe(true);
    expect(amount.min).toBe('0.01');
    expect(date.required).toBe(true);
    expect(form?.checkValidity()).toBe(true);

    fireEvent.change(name, { target: { value: '' } });
    expect(name.checkValidity()).toBe(false);
    fireEvent.change(name, { target: { value: 'Updated bill' } });
    fireEvent.change(amount, { target: { value: '0' } });
    expect(amount.checkValidity()).toBe(false);
    fireEvent.change(amount, { target: { value: '25.50' } });
    expect(amount.checkValidity()).toBe(true);
  });

});