import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { DepartmentsApi, ProjectsApi, UsersApi, apiError } from '../api';
import type { Project, ProjectInput } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { fromDateTimeInput, toDateTimeInput } from '../lib/format';

interface Props {
  open: boolean;
  project?: Project | null;
  defaultDepartmentId?: string;
  onClose: () => void;
}

const empty = {
  name: '',
  description: '',
  departmentId: '',
  managerId: '',
  startDate: '',
  dueDate: '',
};

export default function ProjectModal({
  open,
  project,
  defaultDepartmentId,
  onClose,
}: Props) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isEdit = Boolean(project);
  const isAdmin = user?.role === 'ADMIN';

  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: DepartmentsApi.list,
    enabled: open,
  });
  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: () => UsersApi.list(),
    enabled: open,
  });

  const allowedDepartments = useMemo(() => {
    if (isAdmin) return departments;
    const ids = new Set([
      ...(user?.managedDepartments?.map((d) => d.id) ?? []),
      ...(user?.departmentId ? [user.departmentId] : []),
    ]);
    return departments.filter((d) => ids.has(d.id));
  }, [departments, isAdmin, user]);

  const fallbackDepartmentId = isAdmin
    ? ''
    : user?.departmentId ?? user?.managedDepartments?.[0]?.id ?? '';

  useEffect(() => {
    if (!open) return;
    setError('');
    if (project) {
      setForm({
        name: project.name,
        description: project.description ?? '',
        departmentId: project.department?.id ?? project.departmentId,
        managerId: project.manager?.id ?? '',
        startDate: toDateTimeInput(project.startDate),
        dueDate: toDateTimeInput(project.dueDate),
      });
    } else {
      setForm({
        ...empty,
        departmentId: defaultDepartmentId ?? fallbackDepartmentId,
      });
    }
  }, [open, project, defaultDepartmentId, fallbackDepartmentId]);

  const mutation = useMutation({
    mutationFn: () => {
      const payload: ProjectInput = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        departmentId: form.departmentId,
        managerId: form.managerId || (isEdit ? null : undefined),
        startDate: fromDateTimeInput(form.startDate),
        dueDate: fromDateTimeInput(form.dueDate),
      };
      return isEdit
        ? ProjectsApi.update(project!.id, payload)
        : ProjectsApi.create(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      onClose();
    },
    onError: (err) =>
      setError(
        apiError(
          err,
          isEdit ? 'Could not update project' : 'Could not create project',
        ),
      ),
  });

  if (!open) return null;

  const set = (key: keyof typeof form, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Project name is required');
    if (!form.departmentId) return setError('Choose a department for the project');
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) {
      return setError('The deadline cannot be before the start date');
    }
    mutation.mutate();
  };

  const managerOptions = users.filter((u) => u.isActive);

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal modal-sm"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <h2>{isEdit ? 'Edit project' : 'New project'}</h2>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit}>
          <div className="modal-body">
            {error && <div className="alert alert-error">{error}</div>}

            <div className="field">
              <label htmlFor="project-name">Project name</label>
              <input
                id="project-name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="e.g. Website redesign"
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="project-description">
                Description (optional)
              </label>
              <textarea
                id="project-description"
                rows={3}
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                placeholder="What is this project about?"
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="project-department">Department</label>
                <select
                  id="project-department"
                  value={form.departmentId}
                  onChange={(e) => set('departmentId', e.target.value)}
                >
                  <option value="">Select a department</option>
                  {allowedDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="project-manager">Project lead (optional)</label>
                <select
                  id="project-manager"
                  value={form.managerId}
                  onChange={(e) => set('managerId', e.target.value)}
                >
                  <option value="">No lead</option>
                  {managerOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="project-start">Start date</label>
                <input
                  id="project-start"
                  type="datetime-local"
                  value={form.startDate}
                  onChange={(e) => set('startDate', e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="project-due">Deadline</label>
                <input
                  id="project-due"
                  type="datetime-local"
                  value={form.dueDate}
                  onChange={(e) => set('dueDate', e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={
                mutation.isPending || !form.name.trim() || !form.departmentId
              }
            >
              {mutation.isPending
                ? 'Saving…'
                : isEdit
                  ? 'Save changes'
                  : 'Create project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
