import { useEffect, useRef, useState } from 'react';
import { Calculator, Delete, Equal, X, RotateCcw } from 'lucide-react';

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
        <div
          className="mt-2 rounded-xl border p-3 space-y-3"
          style={{ borderColor: 'var(--edge)', background: 'var(--panel)' }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setOpen(false);
            }
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg" style={{ color: 'var(--accent)', background: 'var(--accent-soft)' }}>
                <Calculator size={16} />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold leading-tight" style={{ color: 'var(--text)' }}>Calculator</div>
                <div className="text-[10px] leading-tight" style={{ color: 'var(--muted)' }}>Quick amount calculation</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExpression('')}
              disabled={!expression}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 min-h-8 text-xs font-medium disabled:opacity-35"
              style={{ color: 'var(--muted)', background: 'var(--field)' }}
            >
              <RotateCcw size={12} /> Clear
            </button>
          </div>
          <div className="rounded-xl border px-3 py-2.5 space-y-1.5" style={{ borderColor: 'var(--edge)', background: 'var(--field)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold tracking-wider" style={{ color: 'var(--muted)' }}>EXPRESSION</span>
              <span className="text-[10px] font-medium" style={{ color: 'var(--muted)' }}>INR</span>
            </div>
            <input
              ref={expressionInputRef}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  applyResult();
                }
              }}
              id={id ? `${id}-expression` : undefined}
              aria-label="Calculator expression"
              aria-describedby={id ? `${id}-calculator-result` : undefined}
              value={expression}
              onChange={(event) => setExpression(event.target.value)}
              placeholder="0"
              autoComplete="off"
              spellCheck={false}
              className="w-full min-h-7 bg-transparent text-right text-xl font-semibold tabular-nums outline-none"
              style={{ color: 'var(--text)' }}
            />
            <div className="flex min-h-7 items-center justify-between gap-2 border-t pt-1.5" style={{ borderColor: 'var(--edge)' }}>
              <span className="text-[10px] font-semibold tracking-wider" style={{ color: 'var(--muted)' }}>RESULT</span>
              <span id={id ? `${id}-calculator-result` : undefined} className="text-lg font-bold tabular-nums" aria-live="polite" aria-atomic="true" style={{ color: result === null && expression ? 'var(--neg)' : 'var(--accent)' }}>
                {result !== null ? result.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : expression ? 'Check expression' : '—'}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {keys.map((key) => {
              const operator = '+−×÷'.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={key === '÷' ? 'Divide' : key === '×' ? 'Multiply' : key === '−' ? 'Subtract' : key === '+' ? 'Add' : key}
                  onClick={() => appendKey(key)}
                  className="min-h-10 rounded-lg text-sm font-semibold transition active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                  style={{ background: operator ? 'var(--accent-soft)' : 'var(--field)', color: operator ? 'var(--accent)' : 'var(--text)', border: '1px solid var(--edge)' }}
                >
                  {key}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setExpression((previous) => previous.slice(0, -1))}
              disabled={!expression}
              className="min-h-10 rounded-lg flex items-center justify-center disabled:opacity-35"
              style={{ background: 'var(--field)', color: 'var(--text)', border: '1px solid var(--edge)' }}
              aria-label="Delete last character"
            >
              <Delete size={16} />
            </button>
            <button
              type="button"
              onClick={applyResult}
              disabled={result === null}
              className="col-span-3 min-h-10 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: 'var(--accent-solid)', color: '#fff' }}
            >
              <Equal size={15} /> Use result
            </button>
          </div>
          <p className="text-[10px] leading-relaxed" style={{ color: 'var(--muted)' }}>
            Supports +, −, ×, ÷ and brackets · Enter to apply · Esc to close
          </p>
        </div>
      )}
    </div>
  );
}
