import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { Check, Eye, EyeOff } from 'lucide-react';
import { apiError } from '../api';
import { useAuth } from '../auth/AuthContext';

const MIN_PASSWORD = 8;

export default function SignupPage() {
  const { register } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const checks = useMemo(
    () => [
      { label: `At least ${MIN_PASSWORD} characters`, ok: password.length >= MIN_PASSWORD },
      { label: 'Passwords match', ok: password.length > 0 && password === confirm },
    ],
    [password, confirm],
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (fullName.trim().length < 2) {
      setError('Enter your full name');
      return;
    }
    if (!email.trim()) {
      setError('Enter your email address');
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters for your password`);
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match');
      return;
    }

    setLoading(true);
    try {
      await register({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
      });
    } catch (err) {
      setError(apiError(err, 'Could not create your account'));
    } finally {
      setLoading(false);
    }
  };

  const valid =
    fullName.trim().length >= 2 &&
    email.trim().length > 0 &&
    password.length >= MIN_PASSWORD &&
    password === confirm;

  return (
    <form className="login-card" onSubmit={submit}>
      <div className="auth-heading">
        <h1>Create your account</h1>
        <p className="muted small">Sign up for an employee account.</p>
      </div>

      {error && <div role="alert" className="alert alert-error">{error}</div>}

      <div className="field">
        <label htmlFor="signup-name">Full name</label>
        <input
          id="signup-name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Jane Doe"
          autoComplete="name"
          autoFocus
        />
      </div>

      <div className="field">
        <label htmlFor="signup-email">Email</label>
        <input
          id="signup-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="jane@company.com"
          autoComplete="email"
        />
      </div>

      <div className="field">
        <label htmlFor="signup-password">Password</label>
        <div className="password-field">
          <input
            id="signup-password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            placeholder={`At least ${MIN_PASSWORD} characters`}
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
        <ul className="password-hints">
          {checks.map((c) => (
            <li key={c.label} className={c.ok ? 'ok' : ''}>
              <Check size={13} /> {c.label}
            </li>
          ))}
        </ul>
      </div>

      <div className="field">
        <label htmlFor="signup-confirm">Confirm password</label>
        <div className="password-field">
          <input
            id="signup-confirm"
            type={showConfirm ? 'text' : 'password'}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            placeholder="Repeat your password"
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() => setShowConfirm((v) => !v)}
            aria-label={showConfirm ? 'Hide password' : 'Show password'}
          >
            {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </div>

      <button
        className="btn btn-primary btn-block"
        disabled={loading || !valid}
      >
        {loading ? 'Creating your account…' : 'Create account'}
      </button>
      <div className="auth-switch">
        <span className="muted small">Already registered?</span>
        <Link to="/forgot-password" state={{ email }}>Forgot password?</Link>
      </div>
    </form>
  );
}
