import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '../App';

describe('LEDGER application integration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders Welcome screen, enters demo mode, and navigates across modules', () => {
    render(<App skipSplash />);

    // Welcome screen
    expect(screen.getByText('Welcome Back')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));

    // Overview dashboard with real demo balance
    expect(screen.getByText('Total balance')).toBeInTheDocument();
    expect(screen.getByText('₹2,48,550')).toBeInTheDocument();
    expect(screen.getByText('Savings goals')).toBeInTheDocument();

    // Navigate to Transactions and filter
    fireEvent.click(screen.getAllByRole('button', { name: 'Transactions' })[0]);
    expect(screen.getByPlaceholderText('Search transactions')).toBeInTheDocument();
    expect(screen.getByText('Swiggy')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search transactions'), {
      target: { value: 'Netflix' },
    });
    expect(screen.getByText('Netflix')).toBeInTheDocument();
    expect(screen.queryByText('Swiggy')).not.toBeInTheDocument();

    // Navigate across Planning & Intelligence modules
    fireEvent.click(screen.getAllByRole('button', { name: 'Statistics' })[0]);
    expect(screen.getByText('Financial health')).toBeInTheDocument();
    expect(screen.getByText('Activity history')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Budgets' })[0]);
    expect(screen.getByText('Monthly budget')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Goals' })[0]);
    expect(screen.getByText('Japan trip')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Net worth' })[0]);
    expect(screen.getByText('Net worth history')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Investments' })[0]);
    expect(screen.getAllByText('Nifty 50 Index').length).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Subscriptions' })[0]);
    expect(screen.getByText('Renewal calendar')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Bills & reminders' })[0]);
    expect(screen.getByText('Payment calendar')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Loans & debts' })[0]);
    expect(screen.getByText('Car loan')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Categories' })[0]);
    expect(screen.getByText('Food & Dining')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'AI financial insights' })[0]);
    expect(screen.getByText('Ask Ledger')).toBeInTheDocument();

    // Navigate to Settings and toggle theme
    fireEvent.click(screen.getAllByRole('button', { name: 'Settings' })[0]);
    expect(screen.getByText('Preferences')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Appearance'), { target: { value: 'light' } });
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  }, 15000);

  it('adds an expense transaction and updates total balance', () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));

    fireEvent.click(screen.getByRole('button', { name: /add expense/i }));
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '550' } });
    fireEvent.change(screen.getByPlaceholderText('Description'), { target: { value: 'Coffee' } });
    fireEvent.click(screen.getByRole('button', { name: /save transaction/i }));

    // 2,48,550 - 550 = 2,48,000
    expect(screen.getByText('₹2,48,000')).toBeInTheDocument();
    expect(screen.getByText('Coffee')).toBeInTheDocument();
  });
});
