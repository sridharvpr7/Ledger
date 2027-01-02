import { useState } from 'react';
import { Calculator, Delete, Equal, X } from 'lucide-react';

type CalculatorInputProps = {
  value: string | number;
  onChange: (value: string) => void;
  className?: string;
  id?: string;
  placeholder?: string;
  required?: boolean;
  min?: number | string;
  step?: number | string;
  disabled?: boolean;
  'aria-label'?: string;
};

function evaluateExpression(source: string): number | null {
  const tokens = source.replace(/\s+/g, '').match(/(?:\d+(?:\.\d*)?|\.\d+)|[()+\-*/]/g);
  if (!tokens || tokens.join('') !== source.replace(/\s+/g, '') || tokens.length > 100) return null;
  let index = 0;
  const factor = (): number => {
    const token = tokens[index++];
    if (token === '+') return factor();
    if (token === '-') return -factor();
    if (token === '(') {
      const value = expression();
      if (tokens[index++] !== ')') throw new Error(')');
      return value;
    }
    if (!token || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) throw new Error('number');
    return Number(token);
  };
  const term = (): number => {
    let value = factor();
    while (tokens[index] === '*' || tokens[index] === '/') {
      const op = tokens[index++];
      const rhs = factor();
      if (op === '/' && rhs === 0) throw new Error('zero');
      value = op === '*' ? value * rhs : value / rhs;
    }
    return value;
  };
  const expression = (): number => {
    let value = term();
    while (tokens[index] === '+' || tokens[index] === '-') {
      const op = tokens[index++];
      const rhs = term();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  };
  try {
    const result = expression();
    return index === tokens.length && Number.isFinite(result) && result >= 0 ? Number(result.toFixed(2)) : null;
  } catch {
    return null;
  }
}

export function CalculatorInput({
  value, onChange, className = 'ledger-field', id, placeholder = '0',
  required, min, step = '0.01', disabled, 'aria-label': ariaLabel,
}: CalculatorInputProps) {
  const [open, setOpen] = useState(false);
  const [expression, setExpression] = useState('');
  const current = String(value ?? '');
  const result = evaluateExpression(expression);
  const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '00', '.', '+', '(', ')'];

  return (
    <div className="relative w-full">
      <div className="relative">
        <input
          id={id}
          type="text"
          step={step}
          role="spinbutton"
          aria-valuemin={min !== undefined && Number.isFinite(Number(min)) ? Number(min) : undefined}
          aria-valuenow={Number.isFinite(Number(current)) && current.trim() !== '' ? Number(current) : undefined}
          inputMode="decimal"
          autoComplete="off"
          value={current}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-label={ariaLabel}
          className={className + ' pr-12'}
        />
        <button
          type="button"
          aria-label={open ? 'Close calculator' : 'Open calculator'}
          aria-expanded={open}
          disabled={disabled}
          onClick={() => {
            if (!open) setExpression(current);
            setOpen((shown) => !shown);
          }}
          className="absolute right-1 top-1/2 -translate-y-1/2 grid place-items-center rounded-lg min-h-9 min-w-9"
          style={{ color: 'var(--accent)', background: 'var(--accent-soft)' }}
        >
          {open ? <X size={17} /> : <Calculator size={17} />}
        </button>
      </div>
      {open && (
        <div className="mt-2 rounded-xl border p-3 space-y-2" style={{ borderColor: 'var(--edge)', background: 'var(--panel)' }}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>QUICK CALCULATOR</span>
            <button type="button" onClick={() => setExpression('')} className="text-xs" style={{ color: 'var(--muted)' }}>Clear</button>
          </div>
          <div className="rounded-lg px-3 py-2 text-right text-lg font-semibold tabular-nums overflow-hidden" style={{ background: 'var(--field)', color: 'var(--text)' }}>
            {expression || '0'}
            {result !== null && expression && <div className="text-xs font-normal" style={{ color: 'var(--muted)' }}>= {result.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {keys.map((key, index) => (
              <button key={index} type="button" onClick={() => setExpression((previous) => previous + (({ '×': '*', '÷': '/', '−': '-' } as Record<string, string>)[key] ?? key))}
                className="min-h-10 rounded-lg text-sm font-semibold" style={{ background: '+−×÷'.includes(key) ? 'var(--accent-soft)' : 'var(--field)', color: '+−×÷'.includes(key) ? 'var(--accent)' : 'var(--text)' }}>
                {key}
              </button>
            ))}
            <button type="button" onClick={() => setExpression((previous) => previous.slice(0, -1))} className="min-h-10 rounded-lg" style={{ background: 'var(--field)', color: 'var(--text)' }} aria-label="Delete last character"><Delete size={17} className="mx-auto" /></button>
            <button type="button" onClick={() => { if (result !== null) { onChange(String(result)); setOpen(false); } }} className="col-span-3 min-h-10 rounded-lg font-semibold flex items-center justify-center gap-2" style={{ background: 'var(--accent-solid)', color: '#fff' }}><Equal size={16} /> Use result</button>
          </div>
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Supports +, −, ×, ÷ and parentheses. Tap “Use result” to fill the amount.</p>
        </div>
      )}
    </div>
  );
}
