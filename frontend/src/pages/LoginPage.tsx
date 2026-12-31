import { Link, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { apiError } from '../api';

export default function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState<string>(location.state?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [challenge, setChallenge] = useState(false);
  const [factor, setFactor] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (!await login(email.trim(), password, challenge ? factor.trim() : undefined)) setChallenge(true);
    } catch (err) {
      setError(apiError(err, 'Unable to sign in'));
    } finally {
      setLoading(false);
    }
  };

  if (challenge) return (
    <form className="login-card" onSubmit={submit}>
      <div className="auth-heading">
        <h1>Verify your sign-in</h1>
        <p className="muted">Enter the six-digit code from your authenticator app or a single-use recovery code.</p>
      </div>
      {error && <div role="alert" className="alert alert-error">{error}</div>}
      <div className="field">
        <label htmlFor="factor">Verification code</label>
        <input autoFocus id="factor" autoComplete="one-time-code" autoCapitalize="none" value={factor}
          onChange={e => setFactor(e.target.value)} maxLength={16} required />
      </div>
      <button className="btn btn-primary btn-block" disabled={loading || !/^(\d{6}|[a-f0-9]{16})$/i.test(factor)}>Verify</button>
      <button type="button" className="btn" disabled={loading}
        onClick={() => { setChallenge(false); setFactor(''); setError(''); setPassword(''); }}>Back to sign in</button>
    </form>
  );

  return (
    <form className="login-card" onSubmit={submit}>
      <div className="auth-heading">
        <h1>Welcome back</h1>
        <p className="muted">Sign in to your Nexora workspace.</p>
      </div>

      {error && <div role="alert" className="alert alert-error">{error}</div>}

      <div className="field">
        <label htmlFor="email">Email address</label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
          autoComplete="username"
          autoFocus
        />
      </div>

      <div className="field">
        <div className="auth-label-row">
          <label htmlFor="password">Password</label>
          <Link to="/forgot-password" state={{ email }}>Forgot password?</Link>
        </div>
        <div className="password-field">
          <input
            id="password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            autoComplete="current-password"
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>

      <button
        className="btn btn-primary btn-block login-submit"
        disabled={loading || !email.trim() || !password}
      >
        {loading ? 'Signing in…' : 'Sign in'}
        {!loading && <ArrowRight size={17} />}
      </button>
    </form>
  );
}
