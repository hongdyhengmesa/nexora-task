import { useState } from 'react';
import { X } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { UsersApi, apiError, type UserUpdate } from '../api';
import type { Department, Role, User } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { jobTitlesForDepartment } from '../lib/jobTitles';
import ConfirmDialog from './ConfirmDialog';

export type PersonAction = { person: User; kind: 'edit' | 'deactivate' | 'restore' };

interface Props {
  action: PersonAction;
  departments: Department[];
  onClose: () => void;
}

export default function PersonModal({ action, departments, onClose }: Props) {
  const { user, refresh } = useAuth();
  const { person, kind } = action;
  const isAdmin = user?.role === 'ADMIN';
  const isSelf = person.id === user?.id;
  const [name, setName] = useState(person.fullName);
  const [title, setTitle] = useState(person.jobTitle ?? '');
  const [role, setRole] = useState(person.role);
  const [department, setDepartment] = useState(person.departmentId ?? '');
  const selectedDepartment = departments.find((dept) => dept.id === department) ?? null;
  const titleOptions = jobTitlesForDepartment(selectedDepartment);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (changes: UserUpdate) => kind === 'deactivate'
      ? UsersApi.deactivate(person.id)
      : UsersApi.update(person.id, changes),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['users'] }),
        client.invalidateQueries({ queryKey: ['departments'] }),
        client.invalidateQueries({ queryKey: ['projects'] }),
        client.invalidateQueries({ queryKey: ['tasks'] }),
        client.invalidateQueries({ queryKey: ['task'] }),
        client.invalidateQueries({ queryKey: ['stats'] }),
        isSelf && refresh(),
      ]);
      onClose();
    },
  });
  const error = save.isError ? apiError(save.error, 'Could not update this person.') : '';
  const close = () => { if (!save.isPending) onClose(); };

  if (kind !== 'edit') {
    const removing = kind === 'deactivate';
    return (
      <ConfirmDialog
        open
        title={removing ? 'Deactivate account?' : 'Restore account?'}
        message={removing
          ? `${person.fullName} (${person.email}) will lose access. Their tasks and history will stay in the workspace. You can restore access from the Inactive list.`
          : `${person.fullName} (${person.email}) will regain access as ${person.role.toLowerCase()}.`}
        error={error}
        confirmLabel={removing ? 'Deactivate' : 'Restore access'}
        danger={removing}
        busy={save.isPending}
        onCancel={close}
        onConfirm={() => save.mutate(removing ? {} : { isActive: true })}
      />
    );
  }

  const changes: UserUpdate = {};
  if (name.trim() !== person.fullName) changes.fullName = name.trim();
  if (title.trim() !== (person.jobTitle ?? '')) changes.jobTitle = title.trim() || null;
  if (isAdmin && !isSelf && role !== person.role) changes.role = role;
  if (isAdmin && department !== (person.departmentId ?? '')) changes.departmentId = department || null;
  const canSave = name.trim().length >= 2 && Object.keys(changes).length > 0 && !save.isPending;

  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <form className="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="person-heading"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) save.mutate(changes);
        }}>
        <div className="modal-header">
          <h2 id="person-heading">{isSelf ? 'Edit my profile' : 'Edit person'}</h2>
          <button type="button" className="btn-icon" aria-label="Close" onClick={close}><X size={18} /></button>
        </div>
        <div className="modal-body">
          {error && <div role="alert" className="alert alert-error">{error}</div>}
          <div className="field">
            <label htmlFor="person-name">Full name</label>
            <input id="person-name" autoFocus required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="person-email">Email</label>
            <input id="person-email" value={person.email} readOnly className="muted" />
          </div>
          <div className="field">
            <label htmlFor="person-title">Job title</label>
            <input
              id="person-title"
              list="person-title-options"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={titleOptions[0] ?? 'e.g. Frontend Developer'}
            />
            <datalist id="person-title-options">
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
                  className={`title-chip${title === option ? ' selected' : ''}`}
                  onClick={() => setTitle(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
          {isAdmin && (
            <div className="field">
              <label htmlFor="person-department">Department</label>
              <select id="person-department" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">No department</option>
                {departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
              </select>
            </div>
          )}
          {isAdmin && !isSelf && (
            <div className="field">
              <label htmlFor="person-role">Role</label>
              <select id="person-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="EMPLOYEE">Employee</option>
                <option value="MANAGER">Manager</option>
              </select>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={close} disabled={save.isPending}>Cancel</button>
          <button className="btn btn-primary" disabled={!canSave}>{save.isPending ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </div>
  );
}
