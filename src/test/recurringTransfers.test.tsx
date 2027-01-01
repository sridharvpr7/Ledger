import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '../App';

describe('recurring wallet transfers', () => {
  it('creates a wallet-to-wallet schedule and records a due execution', async () => {
    localStorage.clear();
    render(<App skipSplash />);
    fireEvent.click(await screen.findByRole('button', { name: /explore demo/i }));
    fireEvent.click((await screen.findAllByText('Recurring transfers'))[0]);
    await screen.findByRole('heading', { name: 'Recurring wallet transfers' });
    fireEvent.click(screen.getByRole('button', { name: 'New schedule' }));

    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0], { target: { value: 'wal-hdfc' } });
    fireEvent.change(selects[1], { target: { value: 'wal-cash' } });
    fireEvent.change(selects[2], { target: { value: 'monthly' } });

    const amount = screen.getByRole('spinbutton');
    fireEvent.change(amount, { target: { value: '500' } });
    const dateInputs = screen.getAllByDisplayValue(/2027|2026/);
    const startInput = dateInputs.find(input => (input as HTMLInputElement).type === 'datetime-local') as HTMLInputElement;
    fireEvent.change(startInput, { target: { value: '2026-12-30T10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule' }));

    expect(await screen.findByText('Recurring wallet transfer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Run due/ }));
    expect(await screen.findByText('executed')).toBeInTheDocument();
  }, 30000);
});
