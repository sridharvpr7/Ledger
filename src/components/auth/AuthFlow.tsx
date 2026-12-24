import { useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useLedger } from '../../store/LedgerContext';
import { ExpensaLogo } from '../ui/Logo';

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
    <div
      className="min-h-screen flex items-center justify-center p-4 md:p-8"
      style={{ background: 'var(--bg)' }}
    >
      <div className="w-full max-w-[760px] grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left Brand Gradient Panel */}
        <div
          className="rounded-[24px] p-8 flex flex-col justify-between min-h-[280px] md:min-h-[420px] relative overflow-hidden text-white"
          style={{
            background: 'linear-gradient(135deg, #432B9E 0%, #24165E 55%, #19123B 100%)',
          }}
        >
          {/* Decorative wave SVG */}
          <svg
            viewBox="0 0 400 400"
            className="absolute -right-12 -bottom-10 w-[340px] h-[340px] opacity-30 pointer-events-none"
            fill="none"
          >
            {Array.from({ length: 18 }).map((_, i) => (
              <path
                key={i}
                d={`M ${20 + i * 8} 380 Q ${160 + i * 5} ${120 + i * 6}, 390 ${40 + i * 14}`}
                stroke="#C4B5FD"
                strokeWidth="1.2"
              />
            ))}
          </svg>

          <div className="relative z-10 mt-auto mb-auto">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-5 bg-white/10 backdrop-blur-sm">
              <ExpensaLogo size="md" compact />
            </div>
            <div className="text-[28px] font-bold tracking-[0.04em]">EXPENSA</div>
            <p className="text-white/80 text-[15px] mt-2">Every Rupee, Smarter.</p>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="ledger-card p-7 md:p-8 flex flex-col justify-center">
          {authScreen === 'welcome' && (
            <div className="space-y-4">
              <h1 className="text-[26px] font-semibold">Welcome</h1>
              <div className="space-y-3 pt-2">
                <GoogleButton onClick={handleGoogleAuth} disabled={loading} />
                <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                  <div className="h-px flex-1" style={{ background: 'var(--edge)' }} />
                  <span>or</span>
                  <div className="h-px flex-1" style={{ background: 'var(--edge)' }} />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthScreen('login');
                  }}
                  className="ledger-btn-primary w-full"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthScreen('signup');
                  }}
                  className="ledger-btn-secondary w-full"
                >
                  Create an account
                </button>
              </div>
              {(error || oauthError) && (
                <p className="text-[13px]" style={{ color: 'var(--neg)' }}>
                  {error || oauthError}
                </p>
              )}
              <p className="text-[12px] pt-1" style={{ color: 'var(--muted)' }}>
                Sign in with Google or email for multi-device cloud sync, or explore the demo workspace.
              </p>
              <button
                type="button"
                onClick={enterDemoMode}
                className="w-full text-[13px] font-medium hover:underline"
                style={{ color: 'var(--text)' }}
              >
                Explore demo
              </button>
            </div>
          )}

          {authScreen === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <button
                type="button"
                onClick={() => setAuthScreen('welcome')}
                className="min-h-0 px-0 text-[13px] justify-start"
                style={{ color: 'var(--muted)' }}
              >
                <ArrowLeft size={16} /> Back
              </button>
              <h1 className="text-[24px] font-semibold">Log in</h1>

              <div>
                <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="ledger-field"
                />
              </div>

              <div>
                <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Password
                </label>
                <div className="relative">
                  <input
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
                {loading ? 'Signing in...' : 'Log in'}
              </button>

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
            </form>
          )}

          {authScreen === 'signup' && (
            <form onSubmit={handleSignup} className="space-y-4">
              <button
                type="button"
                onClick={() => setAuthScreen('welcome')}
                className="min-h-0 px-0 text-[13px] justify-start"
                style={{ color: 'var(--muted)' }}
              >
                <ArrowLeft size={16} /> Back
              </button>
              <h1 className="text-[24px] font-semibold">Create an account</h1>

              <div>
                <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Full name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Sridhar"
                  className="ledger-field"
                />
              </div>

              <div>
                <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="ledger-field"
                />
              </div>

              <div>
                <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Password
                </label>
                <input
                  type="password"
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
              <h1 className="text-[24px] font-semibold">Reset password</h1>
              <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
                Enter your email and we will send a recovery link.
              </p>

              <div>
                <label className="block text-[12px] mb-1.5" style={{ color: 'var(--muted)' }}>
                  Email
                </label>
                <input
                  type="email"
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
        </div>
      </div>
    </div>
  );
}
