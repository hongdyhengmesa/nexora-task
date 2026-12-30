import Brand from '../components/Brand';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { InvitationsApi, apiError } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Spinner } from '../components/ui';

export default function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, acceptInvite } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const {
    data: invite,
    isLoading,
    error: verifyError,
  } = useQuery({
    queryKey: ['invitation-verify', token],
    queryFn: () => InvitationsApi.verify(token),
    enabled: !!token,
    retry: false,
  });

  const destination = invite?.project ? `/projects/${invite.project.id}` : '/';
  if (user) return <Navigate to={destination} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (fullName.trim().length < 2) {
      setError('Enter your full name');
      return;
    }
    if (password.length < 8) {
      setError('Use at least 8 characters for your password');
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match');
      return;
    }
    setLoading(true);
    try {
      await acceptInvite(token, fullName.trim(), password);
      navigate(destination, { replace: true });
    } catch (err) {
      setError(apiError(err, 'Could not accept the invitation'));
    } finally {
      setLoading(false);
    }
  };

  const invalid = !token || !!verifyError;

  return (
    <div className="login-page">
      <div className="login-panel">
        <div className="login-brand">
          <h1><Brand /></h1>
          <p className="muted">
            Set up your account and start collaborating on tasks.
          </p>
        </div>

        {isLoading ? (
          <div className="login-card">
            <Spinner />
          </div>
        ) : invalid ? (
          <div className="login-card">
            <h2>Invitation unavailable</h2>
            <div className="alert alert-error">
              {token
                ? apiError(
                    verifyError,
                    'This invitation is invalid or has expired',
                  )
                : 'This link is missing its invitation token.'}
            </div>
            <p className="muted small">
              Ask an admin or manager to send you a new invitation, or sign in
              if you already have an account.
            </p>
            <Link className="btn btn-primary btn-block" to="/login">
              Go to sign in
            </Link>
          </div>
        ) : (
          <form className="login-card" onSubmit={submit}>
            <h2>Join {invite?.project?.name ?? 'Nexora'}</h2>
            {error && <div className="alert alert-error">{error}</div>}

            <div className="invite-summary">
              <div>
                <span className="muted small">
                  <Mail size={13} /> Invited email
                </span>
                <strong>{invite?.email}</strong>
              </div>
              <div>
                <span className="muted small">Role</span>
                <strong>{invite?.projectRole ?? invite?.role}</strong>
              </div>
              {invite?.jobTitle && (
                <div>
                  <span className="muted small">Job title</span>
                  <strong>{invite.jobTitle}</strong>
                </div>
              )}
              <div>
                <span className="muted small">{invite?.project ? 'Project' : 'Department'}</span>
                <strong>{invite?.project?.name ?? invite?.department?.name ?? 'No department'}</strong>
              </div>
              <p className="muted small invite-summary-foot">
                Invited by {invite?.invitedByName}. Expires{' '}
                {invite ? new Date(invite.expiresAt).toLocaleString() : ''}.
              </p>
            </div>

            <div className="field">
              <label htmlFor="fullName">Full name</label>
              <input
                id="fullName"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jane Doe"
                autoComplete="name"
                autoFocus
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="At least 8 characters"
              />
            </div>
            <div className="field">
              <label htmlFor="confirm">Confirm password</label>
              <input
                id="confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
              />
            </div>

            <button className="btn btn-primary btn-block" disabled={loading}>
              {loading ? 'Creating your account…' : 'Accept invitation'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
