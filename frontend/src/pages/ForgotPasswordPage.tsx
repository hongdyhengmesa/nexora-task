import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Mail } from 'lucide-react';
import { AuthApi, apiError } from '../api';

export default function ForgotPasswordPage() {
  const location = useLocation();
  const [email, setEmail] = useState<string>(location.state?.email ?? '');
  const [step, setStep] = useState<'request' | 'verify' | 'reset' | 'done'>('request');
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const fields = useRef<HTMLInputElement[]>([]);
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issued, setIssued] = useState(0);
  const [now, setNow] = useState(Date.now);
  const address = email.trim().toLowerCase();
  const elapsed = Math.floor((now - issued) / 1000);
  const resend = Math.max(0, 60 - elapsed);
  const remaining = Math.max(0, 600 - elapsed);

  useEffect(() => {
    if (step !== 'verify') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  useLayoutEffect(() => {
    if (step === 'verify' && !busy) fields.current[0]?.focus();
  }, [step, busy]);

  function clearCode() {
    setDigits(Array(6).fill(''));
  }

  async function requestCode() {
    if (busy || resend) return;
    setError('');
    setBusy(true);
    try {
      await AuthApi.forgotPassword(address);
      const time = Date.now();
      setIssued(time);
      setNow(time);
      setStep('verify');
      clearCode();
    } catch (err) {
      setError(apiError(err, 'Could not request a code. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function verify(code: string) {
    if (busy || !remaining || code.length !== 6) return;
    setBusy(true);
    setError('');
    try {
      const result = await AuthApi.verifyResetCode(address, code);
      setResetToken(result.resetToken);
      setDigits(Array(6).fill(''));
      setStep('reset');
    } catch (err) {
      setError(apiError(err, 'Could not verify your code. Please try again.'));
      clearCode();
    } finally {
      setBusy(false);
    }
  }

  function enterDigits(index: number, raw: string) {
    if (busy || !remaining) return;
    const numbers = raw.replace(/\D/g, '').slice(0, 6);
    if (raw && !numbers) return;
    const next = [...digits];
    const start = numbers.length === 6 ? 0 : index;
    if (!numbers) next[index] = '';
    for (let i = 0; i < numbers.length && start + i < 6; i++) next[start + i] = numbers[i];
    setError('');
    setDigits(next);
    if (next.every(Boolean)) {
      void verify(next.join(''));
    } else if (numbers) {
      fields.current[start + numbers.length < 6 ? start + numbers.length : next.indexOf('')]?.focus();
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step === 'request') return requestCode();
    if (step === 'verify') return verify(digits.join(''));
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await AuthApi.resetPassword(address, resetToken, password);
      setResetToken('');
      setPassword('');
      setConfirm('');
      setIssued(0);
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
        <h1>{step === 'request' ? 'Forgot password?' : step === 'verify' ? 'Check your email' : 'Set a new password'}</h1>
        {step === 'request' ? (
          <p className="muted">Enter your Nexora email to request a one-time code.</p>
        ) : step === 'verify' ? (
          <p className="muted" role="status">
            If <strong>{address}</strong> is registered, check your inbox for a six-digit code.
          </p>
        ) : (
          <p className="muted">Email verified. Choose a new password for <strong>{address}</strong>.</p>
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
      ) : step === 'verify' ? (
        <div className="otp-panel">
          <div className="otp-digits" role="group" aria-label="Six-digit email code" aria-busy={busy}>
            {digits.map((digit, index) => (
              <input key={index} ref={node => { if (node) fields.current[index] = node; }}
                aria-label={`Digit ${index + 1} of 6`} aria-invalid={!!error}
                type="text" inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'}
                readOnly={busy || !remaining} value={digit} autoFocus={index === 0}
                onFocus={e => e.target.select()} onClick={e => e.currentTarget.select()}
                onPaste={e => { e.preventDefault(); enterDigits(index, e.clipboardData.getData('text')); }}
                onChange={e => enterDigits(index, e.target.value)}
                onKeyDown={e => {
                  if (busy || !remaining) return;
                  if (e.key === 'Backspace' && !digit && index > 0) {
                    e.preventDefault();
                    enterDigits(index - 1, '');
                    fields.current[index - 1]?.focus();
                  }
                  if (e.key === 'ArrowLeft') fields.current[index - 1]?.focus();
                  if (e.key === 'ArrowRight') fields.current[index + 1]?.focus();
                }} />
            ))}
          </div>
          <p className="muted" role="timer">{remaining ?
            `Code expires in ${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`
            : 'Code expired. Request a new code.'}</p>
          <button type="button" disabled={busy || resend > 0} onClick={requestCode}>
            {resend ? `Resend code in ${resend}s` : 'Resend code'}
          </button>
        </div>
      ) : (
        <>
          <input type="hidden" autoComplete="username" value={address} />
          <div className="field">
            <label htmlFor="new-password">New password</label>
            <div className="password-field">
              <input id="new-password" autoFocus required type={visible ? 'text' : 'password'} autoComplete="new-password"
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
        (step === 'verify' && (!remaining || !digits.every(Boolean))) ||
        (step === 'reset' && (!resetToken || password.length < 8 || !confirm))}>
        {busy ? 'Please wait…' : step === 'request' ? <><Mail size={17} /> Send code</> : step === 'verify' ? 'Verify code' : 'Reset password'}
      </button>
      <div className="auth-switch">
        {step === 'request' ? (
          <Link to="/login" state={{ email }}><ArrowLeft size={14} /> Back to sign in</Link>
        ) : (
          <button type="button" disabled={busy} onClick={() => {
            setResetToken(''); setPassword(''); setConfirm(''); setVisible(false);
            setIssued(0); setError(''); setStep('request');
          }}>{step === 'reset' ? 'Request a new code' : 'Use a different email'}</button>
        )}
      </div>
    </form>
  );
}
