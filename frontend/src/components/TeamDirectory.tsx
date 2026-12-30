import { Pencil, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Department, User } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { jobTitlesForDepartment } from '../lib/jobTitles';
import PersonModal, { type PersonAction } from './PersonModal';
import { Avatar, EmptyState } from './ui';

interface Props {
  users: User[];
  departments: Department[];
  departmentId: string;
  onDepartmentChange: (id: string) => void;
}

export default function TeamDirectory({ users, departments, departmentId, onDepartmentChange }: Props) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [action, setAction] = useState<PersonAction | null>(null);
  const [inactive, setInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const query = search.trim().toLowerCase();
  const selectedDepartment = departments.find((dept) => dept.id === departmentId) ?? null;
  const titleOptions = useMemo(() => {
    const suggestions = selectedDepartment
      ? jobTitlesForDepartment(selectedDepartment)
      : departments.flatMap(jobTitlesForDepartment);
    const existing = users
      .map((person) => person.jobTitle?.trim())
      .filter((title): title is string => Boolean(title));
    const all = [...new Set([...suggestions, ...existing])].sort((a, b) => a.localeCompare(b));
    return jobTitle && !all.includes(jobTitle) ? [jobTitle, ...all] : all;
  }, [departments, selectedDepartment, users, jobTitle]);
  const people = users.filter((person) =>
    person.isActive === !(isAdmin && inactive) &&
    (!role || role === person.role) &&
    (!jobTitle || jobTitle === (person.jobTitle ?? '')) &&
    (!departmentId || departmentId === (person.departmentId ?? 'none')) &&
    [person.fullName, person.email, person.jobTitle].some((text) => text?.toLowerCase().includes(query)),
  );

  return (
    <section className="card" aria-label="People directory">
      <div className="directory-filters">
        <label className="search-box">
          <Search size={17} />
          <input
            type="search"
            aria-label="Search by name, email or job title"
            placeholder="Search by name, email or job title"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select aria-label="Department" value={departmentId} onChange={(e) => onDepartmentChange(e.target.value)}>
          <option value="">All departments</option>
          {departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
          <option value="none">No department</option>
        </select>
        <select aria-label="Job title" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)}>
          <option value="">All job titles</option>
          {titleOptions.map((title) => <option key={title} value={title}>{title}</option>)}
        </select>
        <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          <option value="ADMIN">Admin</option>
          <option value="MANAGER">Manager</option>
          <option value="EMPLOYEE">Employee</option>
        </select>
        {isAdmin && (
          <select className="account-status" aria-label="Account status" value={inactive ? 'inactive' : 'active'}
            onChange={(e) => setInactive(e.target.value === 'inactive')}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        )}
      </div>
      {people.length > 0 ? (
        <table className="table directory-table">
          <thead>
            <tr><th>Member</th><th>Job title</th><th>Department</th><th>Role</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {people.map((person) => (
              <tr key={person.id}>
                <td>
                  <div className="team-identity">
                    <Avatar name={person.fullName} size={36} />
                    <div>
                      <strong>{person.fullName}</strong>
                      <div className="muted small">{person.email}</div>
                    </div>
                  </div>
                </td>
                <td data-label="Job title">{person.jobTitle || '—'}</td>
                <td data-label="Department">{person.department?.name ?? 'Unassigned'}</td>
                <td className="directory-role"><span className={`role-pill role-${person.role.toLowerCase()}`}>{person.role.toLowerCase()}</span></td>
                <td className="directory-actions">
                  <div className="row-actions">
                    {((isAdmin && person.role !== 'ADMIN') || user?.id === person.id) && (
                      <button className="btn-icon" title="Edit person" aria-label={`Edit ${person.fullName}`}
                        onClick={() => setAction({ kind: 'edit', person })}>
                        <Pencil size={16} />
                      </button>
                    )}
                    {isAdmin && person.role !== 'ADMIN' && user.id !== person.id && (
                      <button className={person.isActive ? 'btn-icon danger' : 'btn-icon'}
                        title={person.isActive ? 'Deactivate account' : 'Restore access'}
                        aria-label={`${person.isActive ? 'Deactivate' : 'Restore'} ${person.fullName}`}
                        onClick={() => setAction({ kind: person.isActive ? 'deactivate' : 'restore', person })}>
                        {person.isActive ? <Trash2 size={16} /> : <RotateCcw size={16} />}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : users.length ? (
        <EmptyState title="No matching people">
          <button className="btn btn-ghost btn-sm" onClick={() => {
            setSearch('');
            setRole('');
            setJobTitle('');
            onDepartmentChange('');
            setInactive(false);
          }}>Clear filters</button>
        </EmptyState>
      ) : <EmptyState title="No people yet" />}
      {action && <PersonModal action={action} departments={departments} onClose={() => setAction(null)} />}
    </section>
  );
}
