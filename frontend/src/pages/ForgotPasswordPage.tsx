import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Mail } from 'lucide-react';
import { AuthApi, apiError } from '../api';

export default function ForgotPasswordPage() {
  const location = useLocation();
  const [email, setEmail] = useState<string>(location.state?.email ?? '');
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const address = email.trim().toLowerCase();

  useEffect(() => {
    if (!seconds) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  async function requestCode() {
    if (busy || seconds) return;
    setError('');
    setBusy(true);
    try {
      await AuthApi.forgotPassword(address);
      setCode('');
      setStep('reset');
      setSeconds(60);
    } catch (err) {
      setError(apiError(err, 'Could not request a code. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step === 'request') return requestCode();
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await AuthApi.resetPassword(address, code, password);
      setCode('');
      setPassword('');
      setConfirm('');
      setSeconds(0);
      setStep('done');
    } catch (err) {
      setError(apiError(err, 'Could not reset your password. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'done') {
    return (
      <section className="login-card" role="status">
        <CheckCircle2 size={32} color="var(--green)" />
        <div className="auth-heading">
          <h1>Password reset</h1>
          <p className="muted">Sign in with your new password. Your previous sessions have ended.</p>
        </div>
        <Link className="btn btn-primary btn-block login-submit" to="/login" state={{ email: address }} replace>
          Sign in <ArrowRight size={17} />
        </Link>
      </section>
    );
  }

  return (
    <form className="login-card recovery" onSubmit={submit}>
      <div className="auth-heading">
        <h1>{step === 'request' ? 'Forgot password?' : 'Reset password'}</h1>
        {step === 'request' ? (
          <p className="muted">Enter your Nexora email to request a one-time code.</p>
        ) : (
          <p className="muted" role="status">
            If <strong>{address}</strong> is registered, check your inbox for a six-digit code.
            Use the latest code within 10 minutes. After five incorrect attempts, wait until it expires before requesting another.
          </p>
        )}
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {step === 'request' ? (
        <div className="field">
          <label htmlFor="reset-email">Email address</label>
          <input id="reset-email" type="email" required autoFocus autoComplete="username"
            readOnly={busy} value={email} placeholder="you@company.com"
            onChange={e => setEmail(e.target.value)} />
        </div>
      ) : (
        <>
          <input type="hidden" autoComplete="username" value={address} />
          <div className="field">
            <div className="auth-label-row">
              <label htmlFor="reset-code">One-time code</label>
              <button type="button" disabled={busy || seconds > 0} onClick={requestCode}>
                {seconds ? `Resend in ${seconds}s` : 'Resend code'}
              </button>
            </div>
            <input id="reset-code" autoComplete="one-time-code" inputMode="numeric"
              autoFocus required pattern="[0-9]{6}" placeholder="000000" value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </div>
          <div className="field">
            <label htmlFor="new-password">New password</label>
            <div className="password-field">
              <input id="new-password" required type={visible ? 'text' : 'password'} autoComplete="new-password"
                minLength={8} placeholder="At least 8 characters" value={password}
                onChange={e => setPassword(e.target.value)} />
              <button type="button" className="password-toggle" aria-label={visible ? 'Hide passwords' : 'Show passwords'}
                onClick={() => setVisible(!visible)}>
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="repeat-password">Confirm new password</label>
            <input id="repeat-password" required type={visible ? 'text' : 'password'} autoComplete="new-password"
              placeholder="Repeat your new password" value={confirm} onChange={e => setConfirm(e.target.value)} />
          </div>
        </>
      )}
      <button className="btn btn-primary btn-block login-submit" disabled={busy || !address ||
        (step === 'reset' && (code.length !== 6 || password.length < 8 || !confirm))}>
        {busy ? 'Please wait…' : step === 'request' ? <><Mail size={17} /> Send code</> : 'Reset password'}
      </button>
      <div className="auth-switch">
        {step === 'request' ? (
          <Link to="/login" state={{ email }}><ArrowLeft size={14} /> Back to sign in</Link>
        ) : (
          <button type="button" disabled={busy} onClick={() => {
            setCode(''); setPassword(''); setConfirm(''); setVisible(false);
            setSeconds(0); setError(''); setStep('request');
          }}>Use a different email</button>
        )}
      </div>
    </form>
  );
}
