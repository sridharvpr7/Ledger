import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App';

describe('unified transactions feed', () => {
  it('offers every persisted feature source in the feature filter', async () => {
    localStorage.clear();
    render(<App skipSplash />);
    fireEvent.click(await screen.findByRole('button', { name: /explore demo/i }));
    fireEvent.click((await screen.findAllByText('Transactions'))[0]);
    await screen.findByRole('textbox', { name: 'Search all activity' });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));

    const featureFilter = screen.getByRole('combobox', { name: 'Filter by feature' });
    expect(within(featureFilter).getByRole('option', { name: 'Wallet transactions' })).toBeInTheDocument();
    expect(within(featureFilter).getByRole('option', { name: 'Loans' })).toBeInTheDocument();
    expect(within(featureFilter).getByRole('option', { name: 'Goals' })).toBeInTheDocument();
    expect(within(featureFilter).getByRole('option', { name: 'Savings challenges' })).toBeInTheDocument();
    expect(within(featureFilter).getByRole('option', { name: 'Investments' })).toBeInTheDocument();
    expect(within(featureFilter).getByRole('option', { name: 'Bills' })).toBeInTheDocument();
    expect(within(featureFilter).getByRole('option', { name: 'Subscriptions' })).toBeInTheDocument();
    expect(within(featureFilter).getByRole('option', { name: 'Recurring transfers' })).toBeInTheDocument();
  });
});
