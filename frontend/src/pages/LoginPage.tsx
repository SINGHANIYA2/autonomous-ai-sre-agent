import { useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { OtpChallenge, sreApi, setStoredRefreshToken, setStoredToken } from '../services/api';
import { User } from '../types/api';

interface LoginPageProps {
  onSuccess: (user: User) => void;
}

type AuthView = 'login' | 'register' | 'forgot-password' | 'forgot-tenant';

export function LoginPage({ onSuccess }: LoginPageProps) {
  const [mode, setMode] = useState<AuthView>('login');
  const [tenantName, setTenantName] = useState('');
  const [tenantSlug, setTenantSlug] = useState('demo-org-2');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('admin@demo2.local');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpChallenge, setOtpChallenge] = useState<OtpChallenge | null>(null);
  const [recoveryOtpSent, setRecoveryOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function switchView(next: AuthView) {
    setMode(next);
    setOtpChallenge(null);
    setRecoveryOtpSent(false);
    setOtpCode('');
    setError(null);
    setInfo(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await sreApi.login({ tenantSlug, email, password });
        setStoredToken(res.accessToken);
        if (res.refreshToken) setStoredRefreshToken(res.refreshToken);
        onSuccess(res.user);
      } else {
        const challenge = await sreApi.register({ tenantName, tenantSlug, fullName, email, password });
        setOtpChallenge(challenge);
        setInfo(challenge.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!otpChallenge) return;
    setError(null);
    setLoading(true);
    try {
      const res = await sreApi.verifyOtp({
        tenantSlug: otpChallenge.tenantSlug,
        email: otpChallenge.email,
        code: otpCode.trim(),
        purpose: otpChallenge.purpose,
      });
      setStoredToken(res.accessToken);
      if (res.refreshToken) setStoredRefreshToken(res.refreshToken);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (!otpChallenge) return;
    setError(null);
    setInfo(null);
    try {
      const res = await sreApi.resendOtp({
        tenantSlug: otpChallenge.tenantSlug,
        email: otpChallenge.email,
        purpose: otpChallenge.purpose,
      });
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend OTP');
    }
  }

  async function handleForgotPasswordRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await sreApi.forgotPassword({ tenantSlug, email });
      setRecoveryOtpSent(true);
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reset OTP');
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await sreApi.resetPassword({
        tenantSlug,
        email,
        code: otpCode.trim(),
        newPassword,
      });
      switchView('login');
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotTenantRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await sreApi.forgotTenant({ email });
      setRecoveryOtpSent(true);
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send tenant recovery OTP');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyForgotTenant(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await sreApi.verifyForgotTenant({ email, code: otpCode.trim() });
      switchView('login');
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4 relative overflow-hidden">
      <div className="absolute -top-32 -left-32 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-sky-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-slate-900/90 backdrop-blur border border-slate-800 rounded-2xl p-7 space-y-5 shadow-2xl relative">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30">
            <ShieldCheck className="w-7 h-7 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">Autonomous AI SRE Agent</h1>
            <p className="text-xs text-slate-400">GraphRAG Incident & Controlled Remediation</p>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}
        {info && (
          <div className="p-3 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-200 text-xs">
            {info}
          </div>
        )}

        {otpChallenge ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <KeyRound className="w-4 h-4" />
              Verify 6-Digit Email OTP
            </div>
            <p className="text-xs text-slate-400">
              Verifying <span className="text-slate-200 font-medium">{otpChallenge.email}</span> ({otpChallenge.purpose})
            </p>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">6-Digit OTP Code</label>
              <input
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-center text-lg tracking-[0.4em] font-mono"
                placeholder="123456"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                required
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-sm transition disabled:opacity-50"
            >
              {loading ? 'Verifying...' : 'Verify OTP & Continue'}
            </button>
            <div className="flex items-center justify-between text-xs pt-1">
              <button type="button" onClick={handleResend} className="text-sky-400 hover:underline">
                Resend OTP
              </button>
              <button
                type="button"
                onClick={() => switchView(mode)}
                className="text-slate-400 hover:text-slate-200"
              >
                ← Back
              </button>
            </div>
          </form>
        ) : mode === 'forgot-password' ? (
          <form
            onSubmit={recoveryOtpSent ? handleResetPassword : handleForgotPasswordRequest}
            className="space-y-3.5"
          >
            <div className="text-sm font-semibold text-emerald-300">Reset Password via Email OTP</div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Tenant Slug</label>
              <input
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                value={tenantSlug}
                onChange={(e) => setTenantSlug(e.target.value)}
                disabled={recoveryOtpSent}
                required
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Email Address</label>
              <input
                type="email"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={recoveryOtpSent}
                required
              />
            </div>

            {recoveryOtpSent && (
              <>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">6-Digit OTP Code</label>
                  <input
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-center text-lg tracking-[0.4em] font-mono"
                    placeholder="123456"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">New Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                      placeholder="Min 8 characters"
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-sm transition disabled:opacity-50"
            >
              {loading ? 'Processing...' : recoveryOtpSent ? 'Verify OTP & Reset Password' : 'Send Reset OTP'}
            </button>
            <button
              type="button"
              onClick={() => switchView('login')}
              className="w-full text-xs text-slate-400 hover:text-slate-200 pt-1"
            >
              ← Back to Sign In
            </button>
          </form>
        ) : mode === 'forgot-tenant' ? (
          <form
            onSubmit={recoveryOtpSent ? handleVerifyForgotTenant : handleForgotTenantRequest}
            className="space-y-3.5"
          >
            <div className="text-sm font-semibold text-emerald-300">Recover Tenant Name & Slug</div>
            <p className="text-xs text-slate-400">
              Verify your email with a 6-digit OTP and we will email your Tenant Name and Tenant Slug.
            </p>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Registered Email Address</label>
              <input
                type="email"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={recoveryOtpSent}
                required
              />
            </div>

            {recoveryOtpSent && (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">6-Digit OTP Code</label>
                <input
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-center text-lg tracking-[0.4em] font-mono"
                  placeholder="123456"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  required
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-sm transition disabled:opacity-50"
            >
              {loading ? 'Processing...' : recoveryOtpSent ? 'Verify OTP & Email My Tenant' : 'Send Verification OTP'}
            </button>
            <button
              type="button"
              onClick={() => switchView('login')}
              className="w-full text-xs text-slate-400 hover:text-slate-200 pt-1"
            >
              ← Back to Sign In
            </button>
          </form>
        ) : (
          <>
            <div className="flex gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => switchView('login')}
                className={`flex-1 py-2 text-xs rounded-lg transition ${
                  mode === 'login' ? 'bg-emerald-600 text-white font-semibold shadow' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchView('register')}
                className={`flex-1 py-2 text-xs rounded-lg transition ${
                  mode === 'register' ? 'bg-emerald-600 text-white font-semibold shadow' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Register Tenant
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Organization Name</label>
                    <input
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                      placeholder="Acme Engineering"
                      value={tenantName}
                      onChange={(e) => setTenantName(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Full Name</label>
                    <input
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                      placeholder="Jane Doe"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Tenant Slug</label>
                <input
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                  placeholder="demo-org-2"
                  value={tenantSlug}
                  onChange={(e) => setTenantSlug(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Email Address</label>
                <input
                  type="email"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                  placeholder="admin@demo2.local"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-sm"
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 transition"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-semibold text-sm transition shadow-lg shadow-emerald-950/50 disabled:opacity-50"
              >
                {loading
                  ? mode === 'login'
                    ? 'Signing In...'
                    : 'Sending OTP...'
                  : mode === 'login'
                    ? 'Sign In to Control Plane'
                    : 'Register & Send OTP'}
              </button>
            </form>

            {mode === 'login' && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => switchView('forgot-password')}
                    className="text-sky-400 hover:underline"
                  >
                    Forgot Password?
                  </button>
                  <button
                    type="button"
                    onClick={() => switchView('forgot-tenant')}
                    className="text-sky-400 hover:underline"
                  >
                    Forgot Tenant Slug?
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTenantSlug('demo-org-2');
                    setEmail('admin@demo2.local');
                    setPassword('StrongPassword123!');
                  }}
                  className="w-full py-2 rounded-xl border border-slate-800 hover:border-slate-700 text-xs text-slate-400 hover:text-slate-200 transition"
                >
                  Fill Demo Credentials
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
