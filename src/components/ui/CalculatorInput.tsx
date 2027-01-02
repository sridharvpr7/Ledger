import { useEffect, useRef, useState } from 'react';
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
  const normalized = source.replace(/\s+/g, '');
  const tokens = normalized.match(/(?:\d+(?:\.\d*)?|\.\d+)|[()+\-*/]/g);
  if (!tokens || tokens.join('') !== normalized || tokens.length > 100) return null;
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
    return index === tokens.length && Number.isFinite(result) && result >= 0
      ? Number(result.toFixed(2))
      : null;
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
  const expressionInputRef = useRef<HTMLInputElement>(null);
  const current = String(value ?? '');
  const result = evaluateExpression(expression);
  const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '00', '.', '+', '(', ')'];
  const appendKey = (key: string) => {
    const valueToAppend = ({ '×': '*', '÷': '/', '−': '-' } as Record<string, string>)[key] ?? key;
    setExpression((previous) => previous + valueToAppend);
  };
  const applyResult = () => {
    if (result === null) return;
    onChange(String(result));
    setExpression('');
    setOpen(false);
  };

  useEffect(() => {
    if (open) expressionInputRef.current?.focus();
  }, [open]);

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
        <form
          className="mt-2 rounded-xl border p-3 space-y-3"
          style={{ borderColor: 'var(--edge)', background: 'var(--panel)' }}
          onSubmit={(event) => { event.preventDefault(); applyResult(); }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setOpen(false);
            }
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={id ? `${id}-expression` : undefined} className="text-xs font-semibold tracking-wide" style={{ color: 'var(--muted)' }}>
              QUICK CALCULATOR
            </label>
            <button type="button" onClick={() => setExpression('')} className="text-xs font-medium min-h-8 px-2 rounded-md" style={{ color: 'var(--muted)' }}>
              Clear
            </button>
          </div>
          <div className="rounded-xl px-3 py-3 space-y-1" style={{ background: 'var(--field)' }}>
            <input
              ref={expressionInputRef}
              id={id ? `${id}-expression` : undefined}
              aria-label="Calculator expression"
              value={expression}
              onChange={(event) => setExpression(event.target.value)}
              placeholder="Enter an expression"
              autoComplete="off"
              spellCheck={false}
              className="w-full bg-transparent text-right text-lg font-semibold tabular-nums outline-none"
              style={{ color: 'var(--text)' }}
            />
            <div className="min-h-5 text-right text-xs tabular-nums" aria-live="polite" aria-atomic="true" style={{ color: result === null && expression ? 'var(--neg)' : 'var(--muted)' }}>
              {expression
                ? result !== null
                  ? `= ${result.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
                  : 'Complete a valid expression'
                : 'Result appears here'}
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {keys.map((key) => {
              const operator = '+−×÷'.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={key === '÷' ? 'Divide' : key === '×' ? 'Multiply' : key === '−' ? 'Subtract' : key === '+' ? 'Add' : key}
                  onClick={() => appendKey(key)}
                  className="min-h-11 rounded-xl text-sm font-semibold transition-colors active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                  style={{ background: operator ? 'var(--accent-soft)' : 'var(--field)', color: operator ? 'var(--accent)' : 'var(--text)' }}
                >
                  {key}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setExpression((previous) => previous.slice(0, -1))}
              className="min-h-11 rounded-xl flex items-center justify-center"
              style={{ background: 'var(--field)', color: 'var(--text)' }}
              aria-label="Delete last character"
            >
              <Delete size={17} />
            </button>
            <button
              type="submit"
              disabled={result === null}
              className="col-span-3 min-h-11 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: 'var(--accent-solid)', color: '#fff' }}
            >
              <Equal size={16} /> Use result
            </button>
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--muted)' }}>
            Type with your keyboard or use the keypad. Supports +, −, ×, ÷ and parentheses. Press Enter to apply or Esc to close.
          </p>
        </form>
      )}
    </div>
  );
}
