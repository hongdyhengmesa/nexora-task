import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { DepartmentsApi, UsersApi, apiError } from '../api';
import type { DepartmentInput } from '../api';
import type { Department, User } from '../api/types';

interface Props {
  open: boolean;
  onClose: () => void;
  department?: Department | null;
}

const empty = {
  name: '',
  code: '',
  description: '',
  managerId: '',
  jobTitles: [] as string[],
};

export default function DepartmentModal({ open, onClose, department }: Props) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(department);

  const [form, setForm] = useState(empty);
  const [newTitle, setNewTitle] = useState('');
  const [error, setError] = useState('');

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: () => UsersApi.list(),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setError('');
    setNewTitle('');
    if (department) {
      setForm({
        name: department.name,
        code: department.code,
        description: department.description ?? '',
        managerId: department.manager?.id ?? '',
        jobTitles: department.jobTitles ?? [],
      });
    } else {
      setForm(empty);
    }
  }, [open, department]);

  const mutation = useMutation({
    mutationFn: () => {
      const payload: DepartmentInput = {
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        description: form.description.trim() || null,
        managerId: form.managerId || (isEdit ? null : undefined),
        jobTitles: form.jobTitles,
      };
      return isEdit
        ? DepartmentsApi.update(department!.id, payload)
        : DepartmentsApi.create(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
    onError: (err) =>
      setError(
        apiError(err, isEdit ? 'Could not update department' : 'Could not create department'),
      ),
  });

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Department name is required');
    if (!form.code.trim()) return setError('Department code is required');
    mutation.mutate();
  };

  type Form = typeof empty;
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const addJobTitle = () => {
    const value = newTitle.trim();
    if (!value || form.jobTitles.length >= 50) return;
    if (form.jobTitles.some((title) => title.toLowerCase() === value.toLowerCase())) {
      setNewTitle('');
      return;
    }
    setForm((prev) => ({ ...prev, jobTitles: [...prev.jobTitles, value] }));
    setNewTitle('');
  };

  const removeJobTitle = (title: string) =>
    setForm((prev) => ({
      ...prev,
      jobTitles: prev.jobTitles.filter((item) => item !== title),
    }));

  const managerOptions = users.filter((u: User) => u.isActive && u.role !== 'EMPLOYEE');

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal modal-sm"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <h2>{isEdit ? 'Edit department' : 'New department'}</h2>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit}>
          <div className="modal-body">
            {error && <div className="alert alert-error">{error}</div>}

            <div className="field">
              <label htmlFor="dept-name">Department name</label>
              <input
                id="dept-name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="e.g. Engineering"
                autoFocus
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="dept-code">Code</label>
                <input
                  id="dept-code"
                  value={form.code}
                  onChange={(e) => set('code', e.target.value.toUpperCase())}
                  placeholder="e.g. ENG"
                  maxLength={20}
                />
              </div>

              <div className="field">
                <label htmlFor="dept-manager">Manager (optional)</label>
                <select
                  id="dept-manager"
                  value={form.managerId}
                  onChange={(e) => set('managerId', e.target.value)}
                >
                  <option value="">No manager</option>
                  {managerOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="dept-desc">Description (optional)</label>
              <textarea
                id="dept-desc"
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                placeholder="What this department is responsible for"
                rows={3}
              />
            </div>

            <div className="field">
              <label htmlFor="dept-job-titles">Suggested job titles (optional)</label>
              {form.jobTitles.length > 0 && (
                <div className="job-title-chips" aria-label="Configured job titles">
                  {form.jobTitles.map((title) => (
                    <span key={title} className="title-chip selected">
                      {title}
                      <button
                        type="button"
                        className="chip-remove"
                        aria-label={`Remove ${title}`}
                        onClick={() => removeJobTitle(title)}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="job-title-add">
                <input
                  id="dept-job-titles"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addJobTitle();
                    }
                  }}
                  placeholder="e.g. Frontend Developer"
                  maxLength={120}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={addJobTitle}
                  disabled={!newTitle.trim() || form.jobTitles.length >= 50}
                >
                  Add
                </button>
              </div>
              <span className="muted small">
                Offered when setting a job title in this department. Leave empty to use built-in suggestions.
              </span>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={mutation.isPending || !form.name.trim() || !form.code.trim()}
            >
              {mutation.isPending
                ? 'Saving…'
                : isEdit
                  ? 'Save changes'
                  : 'Create department'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
