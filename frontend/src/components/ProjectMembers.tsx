import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, UserPlus, Users } from 'lucide-react';
import type { InviteRole, Project } from '../api/types';
import { ProjectsApi, apiError } from '../api';
import { useAuth } from '../auth/AuthContext';
import { formatDate } from '../lib/format';
import { Avatar } from './ui';
import ConfirmDialog from './ConfirmDialog';

const roles = {
  MEMBER: 'Create tasks and update your assigned work.',
  MANAGER: 'Manage members, assign tasks and approve work.',
  VIEWER: 'Read project tasks and discussions without making changes.',
};
const options = Object.keys(roles).map(value =>
  <option key={value} value={value}>{value[0] + value.slice(1).toLowerCase()}</option>);

function InviteForm({ project }: { project: Project }) {
  const client = useQueryClient();
  const [role, setRole] = useState<InviteRole>('MEMBER');
  const [email, setEmail] = useState('');
  const [copy, setCopy] = useState('');
  const invite = useMutation({
    mutationFn: () => ProjectsApi.invite(project.id, email.trim(), role),
    onSuccess: () => {
      setEmail('');
      setCopy('');
      void client.invalidateQueries({ queryKey: ['projects', 'summary', project.id] });
    },
  });
  const result = invite.data;
  return (
    <form className="card card-body member-invite" onSubmit={event => {
      event.preventDefault();
      if (!invite.isPending) invite.mutate();
    }}>
      <h2>Invite to {project.name}</h2>
      <div className="invite-fields">
        <label>Email address
          <input type="email" required maxLength={254} value={email} placeholder="name@example.com"
            disabled={invite.isPending} onChange={event => { setEmail(event.target.value); invite.reset(); }} />
        </label>
        <label>Project role
          <select value={role} disabled={invite.isPending} onChange={event => setRole(event.target.value as InviteRole)}>
            {options}
          </select>
        </label>
        <button className="btn btn-primary" disabled={invite.isPending || !email.trim()}>
          <UserPlus size={16} /> {invite.isPending ? 'Inviting…' : 'Invite member'}
        </button>
      </div>
      <p className="small muted">{roles[role]} This role applies only to this project.</p>
      {invite.isError && <div role="alert" className="alert alert-error">{apiError(invite.error)}</div>}
      {result && <div className="invite-response" role="status">
        <p>{result.inApp && 'Invitation added to their Nexora notifications. '}
          {result.emailDelivered ? `Email sent to ${result.email}.` : 'Email was not sent.'}</p>
        {!result.inApp && <>
          <p>Share this private sign-up link only with {result.email}.</p>
          <div className="invite-link-row">
            <input aria-label="Project invitation link" readOnly value={result.inviteUrl} onFocus={e => e.target.select()} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={async () => {
              try { await navigator.clipboard.writeText(result.inviteUrl); setCopy('Copied'); }
              catch { setCopy('Select the link to copy it'); }
            }}><Copy size={14} /> {copy || 'Copy'}</button>
          </div>
        </>}
        {new URL(result.inviteUrl).hostname.match(/^(localhost|127\.0\.0\.1)$/) && !result.inApp &&
          <p className="small">This local link works only on the computer running Nexora.</p>}
      </div>}
    </form>
  );
}

export default function ProjectMembers({ project }: { project: Project }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [remove, setRemove] = useState<{ id: string; name: string; viewer?: boolean }>();
  const [revoked, setRevoked] = useState(0);
  const manage = project.access.canManage;
  const change = useMutation({
    mutationFn: (action: { revoke: string } | { id: string; role: InviteRole | null }) =>
      'revoke' in action ? ProjectsApi.revoke(project.id, action.revoke)
        : ProjectsApi.changeMember(project.id, action.id, action.role),
    onSuccess: (_, action) => { if ('revoke' in action) setRevoked(n => n + 1); },
    onSettled: async () => {
      setRemove(undefined);
      await Promise.all(['projects', 'tasks', 'task'].map(key => client.invalidateQueries({ queryKey: [key] })));
    },
  });
  return (
    <div className="member-page">
      {manage && <InviteForm key={project.id + revoked} project={project} />}
      {change.isError && <div className="alert alert-error" role="alert">{apiError(change.error)}</div>}
      <section className="card card-body project-members">
        <h2>Members</h2>
        <p className="muted">Project roles apply here only. Task assignees without a project role keep their existing access.</p>
        {project.members?.map(member => (
          <div key={member.id} className="member-line">
            <Avatar name={member.fullName} />
            <strong>{member.fullName}{user?.id === member.id && ' (you)'}</strong>
            {manage && member.role && member.role !== 'OWNER' && member.id !== user?.id ? (
              <div className="member-controls">
                <select aria-label={`Role for ${member.fullName}`} value={member.role} disabled={change.isPending}
                  onChange={e => e.target.value === 'VIEWER'
                    ? setRemove({ id: member.id, name: member.fullName, viewer: true })
                    : change.mutate({ id: member.id, role: e.target.value as InviteRole })}>{options}</select>
                <button className="btn btn-ghost btn-sm" disabled={change.isPending}
                  onClick={() => setRemove({ id: member.id, name: member.fullName })}>Remove</button>
              </div>
            ) : <span className="muted">{member.role?.toLowerCase() ??
              (project.manager?.id === member.id ? 'Project lead' : 'Task assignee')}</span>}
          </div>
        ))}
        {!project.members?.length && <p>No individual members yet.</p>}
        {!!project.teams?.length && <>
          <h2>Assigned teams</h2>
          {project.teams.map(team => <div key={team.id}><Users size={18} /> {team.name}</div>)}
        </>}
      </section>
      {!!project.pendingInvites?.length && (
        <section className="card card-body project-members">
          <h2>Pending invitations</h2>
          {project.pendingInvites.map(invite => (
            <div className="member-line" key={invite.id}>
              <div><strong>{invite.email}</strong>
                <div className="small muted">{invite.projectRole.toLowerCase()} · Expires {formatDate(invite.expiresAt)}</div>
              </div>
              <button className="btn btn-ghost btn-sm" disabled={change.isPending}
                onClick={() => change.mutate({ revoke: invite.id })}>Revoke</button>
            </div>
          ))}
        </section>
      )}
      <ConfirmDialog open={!!remove} title={remove?.viewer ? 'Change to viewer?' : 'Remove project member?'} danger
        confirmLabel={remove?.viewer ? 'Change to viewer' : 'Remove member'}
        message={`${remove?.name} will ${remove?.viewer ? 'have read-only access' : 'lose access'} to this project. Their direct assignments and pending invitations they sent will be removed.`}
        onCancel={() => setRemove(undefined)} busy={change.isPending}
        onConfirm={() => remove && change.mutate({ id: remove.id, role: remove.viewer ? 'VIEWER' : null })} />
    </div>
  );
}
