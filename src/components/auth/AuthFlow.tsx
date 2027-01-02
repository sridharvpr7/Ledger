import { useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useLedger } from '../../store/LedgerContext';
import { FinanceHero } from './FinanceHero';
import { Moon, Sun } from 'lucide-react';
import './auth.css';

function GoogleButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="ledger-btn-secondary w-full font-medium"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        />
        <path
          fill="#34A853"
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        />
        <path
          fill="#EA4335"
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        />
      </svg>
      <span>Continue with Google</span>
    </button>
  );
}

export function AuthFlow() {
  const {
    authScreen,
    setAuthScreen,
    enterDemoMode,
    signIn,
    signInWithGoogle,
    signUp,
    sendPasswordReset,
    loading,
    oauthError,
  } = useLedger();

  const [, setThemeTick] = useState(0);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await signIn(email, password);
    if (res.error) setError(res.error);
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await signUp(fullName, email, password);
    if (res.error) setError(res.error);
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    const res = await sendPasswordReset(email);
    if (res.error) setError(res.error);
    else setInfoMsg('Check your email for a password reset link.');
  };

  const handleGoogleAuth = async () => {
    setError(null);
    const res = await signInWithGoogle();
    if (res.error) setError(res.error);
  };

  return (
    <main className="auth-experience">
      <button type="button" className="auth-theme" aria-label="Toggle theme" onClick={() => {
        const root = document.documentElement;
        root.setAttribute('data-theme', root.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
        setThemeTick(v => v + 1);
      }}>{document.documentElement.getAttribute('data-theme') === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
      <div className="auth-layout">
        <FinanceHero />
        <section className="auth-panel" aria-label="Account access">
          <header className="auth-heading">
            <div className="auth-kicker"><span /> EXPENSA ACCOUNT</div>
            <h1>{authScreen === 'signup' ? 'Create Account' : authScreen === 'forgot' ? 'Reset Password' : 'Welcome Back'}</h1>
            <p>{authScreen === 'signup' ? 'Start your smarter financial journey.' : authScreen === 'forgot' ? 'Recover access to your account.' : 'Sign in to continue your financial journey.'}</p>
          </header>
          {authScreen !== 'forgot' && <div className="auth-tabs" aria-label="Account options">
            <button type="button" className={authScreen !== 'signup' ? 'selected' : ''} onClick={() => { setError(null); setAuthScreen('login'); }}>Login</button>
            <button type="button" className={authScreen === 'signup' ? 'selected' : ''} onClick={() => { setError(null); setAuthScreen('signup'); }}>Sign Up</button>
          </div>}
          {(authScreen === 'login' || authScreen === 'welcome') && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="auth-field-1" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Email Address
                </label>
                <input id="auth-field-1"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="ledger-field"
                />
              </div>

              <div>
                <label htmlFor="auth-field-2" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Password
                </label>
                <div className="relative">
                  <input id="auth-field-2"
                    autoComplete="current-password"
                    autoFocus
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="ledger-field pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-1 top-0 h-11 w-10 min-h-0"
                    style={{ color: 'var(--muted)' }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              {(error || oauthError) && (
                <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
                  {error || oauthError}
                </p>
              )}

              <button type="submit" disabled={loading} className="ledger-btn-primary w-full">
                {loading ? 'Signing in...' : 'Sign In'}
              </button>

              <div className="auth-divider"><span>or continue with</span></div>
              <GoogleButton onClick={handleGoogleAuth} disabled={loading} />

              <div className="flex items-center justify-between text-[13px] pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthScreen('forgot');
                  }}
                  className="min-h-0 px-0"
                  style={{ color: 'var(--accent)' }}
                >
                  Forgot password?
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthScreen('signup');
                  }}
                  className="min-h-0 px-0"
                  style={{ color: 'var(--muted)' }}
                >
                  Create account
                </button>
              </div>
              <button type="button" className="auth-demo" onClick={enterDemoMode}>Explore demo workspace</button>
            </form>
          )}

          {authScreen === 'signup' && (
            <form onSubmit={handleSignup} className="space-y-4">
              <div>
                <label htmlFor="auth-field-3" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Full name
                </label>
                <input id="auth-field-3"
                  type="text"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your name"
                  className="ledger-field"
                />
              </div>

              <div>
                <label htmlFor="auth-field-4" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Email Address
                </label>
                <input id="auth-field-4"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="ledger-field"
                />
              </div>

              <div>
                <label htmlFor="auth-field-5" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Password
                </label>
                <input id="auth-field-5"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="ledger-field"
                />
              </div>

              {(error || oauthError) && (
                <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
                  {error || oauthError}
                </p>
              )}

              <button type="submit" disabled={loading} className="ledger-btn-primary w-full">
                {loading ? 'Creating account...' : 'Create account'}
              </button>

              <GoogleButton onClick={handleGoogleAuth} disabled={loading} />
            </form>
          )}

          {authScreen === 'forgot' && (
            <form onSubmit={handleReset} className="space-y-4">
              <button
                type="button"
                onClick={() => setAuthScreen('login')}
                className="min-h-0 px-0 text-[13px] justify-start"
                style={{ color: 'var(--muted)' }}
              >
                <ArrowLeft size={16} /> Back to login
              </button>
              <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
                Enter your email and we will send a recovery link.
              </p>

              <div>
                <label htmlFor="auth-field-6" className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Email Address
                </label>
                <input id="auth-field-6"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="ledger-field"
                />
              </div>

              {error && (
                <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
                  {error}
                </p>
              )}
              {infoMsg && (
                <p className="text-[13px]" style={{ color: 'var(--pos)' }}>
                  {infoMsg}
                </p>
              )}

              <button type="submit" className="ledger-btn-primary w-full">
                Send reset link
              </button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
