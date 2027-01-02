import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalculatorInput } from '../components/ui/CalculatorInput';

describe('CalculatorInput', () => {
  it('supports keyboard expressions and applies the calculated amount with Enter', () => {
    const onChange = vi.fn();
    render(<CalculatorInput value="" onChange={onChange} aria-label="Amount" />);

    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    const expression = screen.getByRole('textbox', { name: 'Calculator expression' });
    fireEvent.change(expression, { target: { value: '2+3*4' } });

    expect(screen.getByText('14', { exact: true })).toBeInTheDocument();
    fireEvent.submit(expression.closest('form')!);

    expect(onChange).toHaveBeenCalledWith('14');
    expect(screen.queryByRole('textbox', { name: 'Calculator expression' })).not.toBeInTheDocument();
  });

  it('does not allow an invalid expression to be applied', () => {
    render(<CalculatorInput value="25" onChange={vi.fn()} aria-label="Amount" />);

    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    const expression = screen.getByRole('textbox', { name: 'Calculator expression' });
    fireEvent.change(expression, { target: { value: '8/0' } });

    expect(screen.getByText('Check expression')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Use result/ })).toBeDisabled();
  });

  it('clears the expression and closes on Escape', () => {
    render(<CalculatorInput value="10" onChange={vi.fn()} aria-label="Amount" />);

    fireEvent.click(screen.getByRole('button', { name: 'Open calculator' }));
    const expression = screen.getByRole('textbox', { name: 'Calculator expression' });
    fireEvent.change(expression, { target: { value: '10+5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(expression).toHaveValue('');

    fireEvent.keyDown(expression, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'Calculator expression' })).not.toBeInTheDocument();
  });
});
