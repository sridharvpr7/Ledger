import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '../App';

describe('LEDGER application integration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders Welcome screen, enters demo mode, and navigates across modules', async () => {
    render(<App skipSplash />);

    // Welcome screen
    expect(screen.getByText('Welcome Back')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));

    // Overview dashboard with real demo cash+bank balance (credit card excluded)
    expect(screen.getByText('Total balance')).toBeInTheDocument();
    expect(screen.getByText('₹2,04,950')).toBeInTheDocument();
    expect(screen.getByText('Savings goals')).toBeInTheDocument();

    // Navigate to Transactions and filter
    fireEvent.click(screen.getAllByRole('button', { name: 'Transactions' })[0]);
    expect(screen.getByPlaceholderText('Search all activity')).toBeInTheDocument();
    expect(screen.getByText('Swiggy')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search all activity'), {
      target: { value: 'Netflix' },
    });
    expect(screen.getByText('Netflix')).toBeInTheDocument();
    expect(screen.queryByText('Swiggy')).not.toBeInTheDocument();

    // Navigate across Planning & Intelligence modules
    fireEvent.click(screen.getAllByRole('button', { name: 'Statistics' })[0]);
    expect(await screen.findByText('Financial health', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(await screen.findByText('Activity history', {}, { timeout: 10000 })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Budgets' })[0]);
    expect(await screen.findByText('Monthly budget', {}, { timeout: 10000 })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Goals' })[0]);
    expect(await screen.findByText('Japan trip', {}, { timeout: 10000 })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Net worth' })[0]);
    expect(await screen.findByText('Net worth history', {}, { timeout: 10000 })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Investments' })[0]);
    expect((await screen.findAllByText('Nifty 50 Index', {}, { timeout: 10000 })).length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Subscriptions' })[0]);
    expect(await screen.findByText('Renewal calendar', {}, { timeout: 10000 })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Bills & reminders' })[0]);
    expect(await screen.findByText('Payment calendar', {}, { timeout: 10000 })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Loans & debts' })[0]);
    expect(await screen.findByText('Car loan', {}, { timeout: 10000 })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Categories' })[0]);
    expect(await screen.findByText('Food & Dining', {}, { timeout: 10000 })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'AI financial insights' })[0]);
    expect(await screen.findByText('Ask Ledger', {}, { timeout: 10000 })).toBeInTheDocument();

    // Navigate to Settings and toggle theme
    fireEvent.click(screen.getAllByRole('button', { name: 'Settings' })[0]);
    expect(await screen.findByText('Preferences', {}, { timeout: 10000 })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Appearance'), { target: { value: 'light' } });
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  }, 30000);

  it('opens a dedicated money-to-collect view and defaults new records to receivables', async () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));

    fireEvent.click(screen.getByRole('button', { name: 'Money to collect' }));
    expect(await screen.findByText('Personal loan', {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.queryByText('Car loan')).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /add amount to collect/i })[0]);
    expect(screen.getByRole('heading', { name: 'Add amount to collect' })).toBeInTheDocument();
    expect(screen.getByText('What is the money for?')).toBeInTheDocument();
    expect(screen.getByText('Who owes you?')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I owe' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save amount to collect' })).toBeInTheDocument();
  });

  it('tracks partial and full payments received from a person', async () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Money to collect' }));

    fireEvent.click(screen.getByRole('button', { name: 'Record received' }));
    expect(screen.getByRole('heading', { name: 'Record received payment' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm received' }));
    expect((await screen.findAllByText('₹3,000')).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Record received' }));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm received' }));
    expect(await screen.findByRole('button', { name: 'Settled' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /View Transactions for/i }));
    expect(await screen.findByRole('heading', { name: /Transactions —/ })).toBeInTheDocument();
    expect((await screen.findAllByText(/Received ·/)).length).toBe(2);
  });

  it('adds an expense transaction and updates total balance', () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));

    fireEvent.click(screen.getByRole('button', { name: /add expense/i }));
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '550' } });
    fireEvent.change(screen.getByPlaceholderText('Description'), { target: { value: 'Coffee' } });
    fireEvent.click(screen.getByRole('button', { name: /save transaction/i }));

    // 2,04,950 - 550 = 2,04,400
    expect(screen.getByText('₹2,04,400')).toBeInTheDocument();
    expect(screen.getByText('Coffee')).toBeInTheDocument();
  });
});
