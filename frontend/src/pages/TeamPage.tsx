import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Check,
  Copy,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { DepartmentsApi, InvitationsApi, UsersApi, apiError } from '../api';
import type { CreatedInvitation, Department } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import TeamDirectory from '../components/TeamDirectory';
import ConfirmDialog from '../components/ConfirmDialog';
import DepartmentModal from '../components/DepartmentModal';
import InviteModal from '../components/InviteModal';
import { EmptyState, Spinner } from '../components/ui';
import { formatDateTime } from '../lib/format';

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  ACCEPTED: 'Accepted',
  REVOKED: 'Revoked',
  EXPIRED: 'Expired',
};

export default function TeamPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canInvite = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const canManageDepartments = user?.role === 'ADMIN';
  const isAdmin = user?.role === 'ADMIN';

  const [params, setParams] = useSearchParams();
  const selected = params.get('section');
  const section = selected === 'Departments' || selected === 'Invitations' ? selected : 'People';
  const [departmentId, setDepartmentId] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteDepartmentId, setInviteDepartmentId] = useState<string | undefined>(undefined);
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [notice, setNotice] = useState<CreatedInvitation | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [pendingRevoke, setPendingRevoke] = useState<{ id: string; email: string } | null>(null);
  const [pendingDeptDelete, setPendingDeptDelete] = useState<Department | null>(null);
  const [pendingDeptEdit, setPendingDeptEdit] = useState<Department | null>(null);

  const { data: departments = [], isLoading: loadingDepts, isError: deptsFailed } = useQuery({
    queryKey: ['departments'],
    queryFn: DepartmentsApi.list,
  });
  const { data: users = [], isLoading: loadingUsers, isError: usersFailed } = useQuery({
    queryKey: ['users'],
    queryFn: () => UsersApi.list(),
  });
  const { data: invitations = [], isLoading: loadingInvites, isError: invitesFailed } = useQuery({
    queryKey: ['invitations'],
    queryFn: InvitationsApi.list,
    enabled: canInvite,
  });

  const invalidateInvites = () => {
    void queryClient.invalidateQueries({ queryKey: ['invitations'] });
  };

  const resend = useMutation({
    mutationFn: (id: string) => InvitationsApi.resend(id),
    onSuccess: (created) => {
      setError('');
      setNotice(created);
      setCopied(false);
      invalidateInvites();
    },
    onError: (e) => setError(apiError(e, 'Could not create a new link')),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => InvitationsApi.revoke(id),
    onSuccess: (_, id) => {
      setError('');
      setNotice((current) => current?.id === id ? null : current);
      invalidateInvites();
    },
    onError: (e) => setError(apiError(e, 'Could not revoke the invitation')),
    onSettled: () => setPendingRevoke(null),
  });

  const deleteDept = useMutation({
    mutationFn: (id: string) => DepartmentsApi.remove(id),
    onSuccess: (_, id) => {
      setError('');
      setDepartmentId((current) => current === id ? '' : current);
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (e) => setError(apiError(e, 'Could not delete department')),
    onSettled: () => setPendingDeptDelete(null),
  });

  const copyNotice = async () => {
    if (!notice) return;
    try {
      await navigator.clipboard.writeText(notice.inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Copy failed — select the link and copy it manually.');
    }
  };

  const openCreateDept = () => {
    setEditingDept(null);
    setDeptModalOpen(true);
  };

  const openEditDept = (dept: Department) => {
    setPendingDeptEdit(dept);
  };

  const openInvite = (departmentId?: string) => {
    setInviteDepartmentId(departmentId);
    setInviteOpen(true);
  };


  const canInviteToDept = (dept: Department) =>
    isAdmin ||
    (user?.role === 'MANAGER' &&
      (dept.manager?.id === user.id || user.departmentId === dept.id));

  if (loadingDepts || loadingUsers) {
    return (
      <div className="full-center">
        <Spinner />
      </div>
    );
  }

  if (usersFailed || deptsFailed) {
    return <div className="alert alert-error" role="alert">Could not load team data. Please refresh the page.</div>;
  }

  const activeUsers = users.filter((person) => person.isActive);
  const pendingInvites = invitations.filter((i) => i.status === 'PENDING').length;
  const sections = [
    { name: 'People', count: activeUsers.length },
    { name: 'Departments', count: departments.length },
    { name: 'Invitations', count: pendingInvites },
  ] as const;

  return (
    <div className="team-page">
      <div className="page-header">
        <h1>Team</h1>
        {section === 'Departments' ? canManageDepartments && (
          <button className="btn btn-primary" onClick={openCreateDept}>
            <Plus size={16} /> New department
          </button>
        ) : canInvite && (
          <button className="btn btn-primary" onClick={() => openInvite()}>
            <UserPlus size={16} /> Invite people
          </button>
        )}
      </div>

      <nav className="team-nav" aria-label="Team sections">
        {sections.map(({ name, count }) => {
          if (name === 'Invitations' && !canInvite) return null;
          return (
            <button
              key={name}
              aria-current={section === name ? 'page' : undefined}
              onClick={() => {
                setParams(name === 'People' ? {} : { section: name });
                setError('');
              }}
            >
              {name}
              <span title={name === 'Invitations' ? 'Pending invitations' : undefined}>
                {name === 'Invitations' && loadingInvites ? '…' : count}
              </span>
            </button>
          );
        })}
      </nav>

      {error && <div role="alert" className="alert alert-error">{error}</div>}

      {section === 'People' && (
        <TeamDirectory
          users={users}
          departments={departments}
          departmentId={departmentId}
          onDepartmentChange={setDepartmentId}
        />
      )}

      {section === 'Departments' && (
        <section className="dept-grid" aria-label="Departments">
          {departments.map((dept) => {
            const count = activeUsers.filter((u) => u.departmentId === dept.id).length;
            return (
              <article key={dept.id} className="card team-department">
                <div className="team-identity">
                  <span className="department-icon"><Building2 size={19} /></span>
                  <div>
                    <h2>{dept.name}</h2>
                    <div className="muted small">{dept.code}</div>
                  </div>
                  <div className="row-actions">
                    {canInviteToDept(dept) && (
                      <button className="btn-icon" title="Invite to department" onClick={() => openInvite(dept.id)}>
                        <UserPlus size={16} />
                      </button>
                    )}
                    {isAdmin && (
                      <button className="btn-icon" title="Edit department" onClick={() => openEditDept(dept)}>
                        <Pencil size={15} />
                      </button>
                    )}
                    {isAdmin && (
                      <button className="btn-icon danger" title="Delete department" disabled={deleteDept.isPending}
                        onClick={() => setPendingDeptDelete(dept)}>
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
                {dept.description && <p className="muted">{dept.description}</p>}
                <div className="department-manager">
                  <span className="muted">Manager</span>
                  <strong>{dept.manager?.fullName ?? 'Unassigned'}</strong>
                </div>
                <div className="department-footer">
                  <button className="link" onClick={() => {
                    setDepartmentId(dept.id);
                    setParams({});
                    setError('');
                  }}>
                    <Users size={15} /> {count} {count === 1 ? 'member' : 'members'} <ChevronRight size={14} />
                  </button>
                  <span className="muted">{dept._count?.tasks ?? 0} tasks</span>
                </div>
              </article>
            );
          })}
          {!departments.length && (
            <EmptyState title="No departments yet">
              {canManageDepartments ? 'Create a department to organize the team.' : 'An admin can create departments.'}
            </EmptyState>
          )}
        </section>
      )}

      {canInvite && section === 'Invitations' && (
        <section aria-label="Invitations">
          {notice && (
            <div className="alert alert-info invite-notice">
              <div>
                <strong>
                  {notice.emailDelivered ? 'Email sent' : 'New invitation link'} for{' '}
                  {notice.email}
                </strong>
                <div className="invite-link-row">
                  <input
                    readOnly
                    value={notice.inviteUrl}
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={copyNotice}
                  >
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                {!notice.emailDelivered && (
                  <span className="muted small">
                    SMTP is not configured, so share this link directly.
                  </span>
                )}
              </div>
              <button
                className="btn-icon"
                onClick={() => setNotice(null)}
                aria-label="Dismiss"
              >
                <X size={16} />
              </button>
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <h2>Invitation history</h2>
              <span className="muted small">{pendingInvites} pending</span>
            </div>
            {loadingInvites ? (
              <div className="card-body"><Spinner /></div>
            ) : invitesFailed ? (
              <div className="card-body" role="alert">Could not load invitations.</div>
            ) : invitations.length === 0 ? (
              <EmptyState title="No invitations yet">Invite a teammate by email to get started.</EmptyState>
            ) : (
              <ul className="team-invites">
                {invitations.map((inv) => (
                  <li key={inv.id}>
                    <div>
                      <strong>{inv.email}</strong>
                      <div className="muted small">
                        <span className="invite-role">{inv.role.toLowerCase()}</span>
                        {inv.jobTitle && <> · {inv.jobTitle}</>}
                        {' · '}{inv.department?.name ?? 'No department'}
                      </div>
                    </div>
                    <div className="muted small">
                      Invited by {inv.invitedBy?.fullName ?? '—'}
                      <div>Expires {formatDateTime(inv.expiresAt)}</div>
                    </div>
                    <span className={`status-pill status-${inv.status.toLowerCase()}`}>
                      {STATUS_LABEL[inv.status] ?? inv.status}
                    </span>
                    {(inv.status === 'PENDING' || inv.status === 'EXPIRED') && (
                      <div className="row-actions">
                        <button className="btn-icon" title="Generate a new link" disabled={resend.isPending}
                          onClick={() => resend.mutate(inv.id)}>
                          <RefreshCw size={16} />
                        </button>
                        <button className="btn-icon danger" title="Revoke invitation" disabled={revoke.isPending}
                          onClick={() => setPendingRevoke({ id: inv.id, email: inv.email })}>
                          <XCircle size={16} />
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      <InviteModal
        open={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setInviteDepartmentId(undefined);
        }}
        defaultDepartmentId={inviteDepartmentId}
      />
      <DepartmentModal
        open={deptModalOpen}
        onClose={() => {
          setDeptModalOpen(false);
          setEditingDept(null);
        }}
        department={editingDept}
      />

      <ConfirmDialog
        open={Boolean(pendingDeptEdit)}
        title="Edit department?"
        message={
          pendingDeptEdit
            ? `You are about to edit "${pendingDeptEdit.name}". Continue to the edit form?`
            : ''
        }
        confirmLabel="Continue"
        onConfirm={() => {
          if (pendingDeptEdit) {
            setEditingDept(pendingDeptEdit);
            setPendingDeptEdit(null);
            setDeptModalOpen(true);
          }
        }}
        onCancel={() => setPendingDeptEdit(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeptDelete)}
        title="Delete department?"
        message={
          pendingDeptDelete
            ? `Delete "${pendingDeptDelete.name}"? Its projects will be deleted, and members and tasks will be unassigned from it. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete department"
        danger
        busy={deleteDept.isPending}
        onConfirm={() => {
          if (pendingDeptDelete) deleteDept.mutate(pendingDeptDelete.id);
        }}
        onCancel={() => setPendingDeptDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingRevoke)}
        title="Revoke invitation?"
        message={
          pendingRevoke
            ? `Revoke the invitation for ${pendingRevoke.email}? The invite link will stop working.`
            : ''
        }
        confirmLabel="Revoke"
        danger
        busy={revoke.isPending}
        onConfirm={() => {
          if (pendingRevoke) revoke.mutate(pendingRevoke.id);
        }}
        onCancel={() => setPendingRevoke(null)}
      />
    </div>
  );
}
