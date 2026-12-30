import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Mail, X } from 'lucide-react';
import { DepartmentsApi, InvitationsApi, apiError } from '../api';
import type { CreatedInvitation, Role } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { jobTitlesForDepartment } from '../lib/jobTitles';

interface Props {
  open: boolean;
  onClose: () => void;
  defaultDepartmentId?: string;
}

export default function InviteModal({ open, onClose, defaultDepartmentId }: Props) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('EMPLOYEE');
  const [departmentId, setDepartmentId] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<CreatedInvitation | null>(null);
  const [copied, setCopied] = useState(false);

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: DepartmentsApi.list,
    enabled: open,
  });

  const allowedDepartments = useMemo(() => {
    if (isAdmin) return departments;
    const ids = new Set([
      ...(user?.managedDepartments?.map((d) => d.id) ?? []),
      ...(user?.departmentId ? [user.departmentId] : []),
      ...(defaultDepartmentId ? [defaultDepartmentId] : []),
    ]);
    return departments.filter((d) => ids.has(d.id));
  }, [departments, isAdmin, user, defaultDepartmentId]);

  const fallbackDepartmentId = isAdmin
    ? ''
    : user?.departmentId ?? user?.managedDepartments?.[0]?.id ?? '';

  const selectedDepartment = departments.find((d) => d.id === departmentId) ?? null;
  const titleOptions = jobTitlesForDepartment(selectedDepartment);

  useEffect(() => {
    if (!open) return;
    setEmail('');
    setRole('EMPLOYEE');
    setJobTitle('');
    setDepartmentId(defaultDepartmentId ?? fallbackDepartmentId);
    setError('');
    setResult(null);
    setCopied(false);
  }, [open, defaultDepartmentId, fallbackDepartmentId]);

  const mutation = useMutation({
    mutationFn: () =>
      InvitationsApi.create({
        email: email.trim(),
        role,
        departmentId: departmentId || null,
        jobTitle: jobTitle.trim() || null,
      }),
    onSuccess: (created) => {
      setResult(created);
      setCopied(false);
      void queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (err) => setError(apiError(err, 'Could not send the invitation')),
  });

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim()) {
      setError('An email address is required');
      return;
    }
    if (!isAdmin && !departmentId) {
      setError('Choose a department for this person');
      return;
    }
    mutation.mutate();
  };

  const copyLink = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Copy failed — select the link and copy it manually.');
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal modal-sm"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <h2>{result ? 'Invitation ready' : 'Invite someone'}</h2>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {result ? (
          <>
            <div className="modal-body">
              <div className="invite-success">
                <span className="invite-success-icon">
                  <Check size={20} />
                </span>
                <div>
                  <div className="invite-success-title">
                    {result.emailDelivered
                      ? 'Invitation email sent'
                      : 'Invitation created'}
                  </div>
                  <p className="muted small">
                    {result.emailDelivered
                      ? `We emailed a join link to ${result.email}.`
                      : `SMTP is not configured, so no email was sent. Share this link with ${result.email}.`}
                  </p>
                </div>
              </div>

              <div className="field">
                <label>Invitation link</label>
                <div className="invite-link-row">
                  <input readOnly value={result.inviteUrl} onFocus={(e) => e.target.select()} />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={copyLink}
                  >
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="invite-hint">
                  Expires {new Date(result.expiresAt).toLocaleString()}. You can
                  generate a fresh link from the invitations table at any time.
                </p>
              </div>
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setResult(null);
                  setEmail('');
                  setError('');
                }}
              >
                Invite another
              </button>
              <button className="btn btn-primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={submit}>
            <div className="modal-body">
              {error && <div className="alert alert-error">{error}</div>}

              <div className="field">
                <label htmlFor="invite-email">Email address</label>
                <input
                  id="invite-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="new.hire@company.com"
                  autoFocus
                />
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="invite-role">Role</label>
                  {isAdmin ? (
                    <select
                      id="invite-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as Role)}
                    >
                      <option value="EMPLOYEE">Employee</option>
                      <option value="MANAGER">Manager</option>
                    </select>
                  ) : (
                    <input value="Employee" readOnly />
                  )}
                </div>

                <div className="field">
                  <label htmlFor="invite-dept">Department</label>
                  <select
                    id="invite-dept"
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                  >
                    <option value="">
                      {isAdmin ? 'No department' : 'Select a department'}
                    </option>
                    {allowedDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="invite-job-title">Job title (optional)</label>
                <input
                  id="invite-job-title"
                  list="invite-job-title-options"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder={titleOptions[0] ?? 'e.g. Frontend Developer'}
                />
                <datalist id="invite-job-title-options">
                  {titleOptions.map((option) => <option key={option} value={option} />)}
                </datalist>
                <span className="muted small">
                  {selectedDepartment
                    ? `Suggested for ${selectedDepartment.name} — or enter a custom title.`
                    : 'Pick a department to see suggested specialties, or enter a custom title.'}
                </span>
                <div className="title-suggestions" aria-label="Suggested job titles">
                  {titleOptions.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={`title-chip${jobTitle === option ? ' selected' : ''}`}
                      onClick={() => setJobTitle(option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>

              <p className="invite-hint">
                <Mail size={14} /> The person receives a one-time link to set
                their name and password. Links expire automatically.
              </p>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={mutation.isPending || !email.trim()}
              >
                {mutation.isPending ? 'Sending…' : 'Send invitation'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
