import { useLayoutEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { CategoriesApi, DepartmentsApi, ProjectsApi, TasksApi, UsersApi, apiError } from '../api';
import type {
  Task,
  TaskInput,
  TaskPriority,
  TaskStatus,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { PRIORITY_ORDER, STATUS_META, STATUS_ORDER, fromDateTimeInput, toDateTimeInput } from '../lib/format';

interface Props {
  open: boolean;
  task?: Task | null;
  defaultProjectId?: string;
  defaultDepartmentId?: string;
  onClose: () => void;
  onSaved?: (task: Task) => void;
}

const emptyForm = {
  title: '',
  description: '',
  priority: 'MEDIUM' as TaskPriority,
  status: 'TODO' as TaskStatus,
  categoryId: '',
  departmentId: '',
  projectId: '',
  startDate: '',
  dueDate: '',
  assigneeIds: [] as string[],
  departmentIds: [] as string[],
  primaryAssigneeId: '',
};

export default function TaskModal({
  open,
  task,
  defaultProjectId,
  defaultDepartmentId,
  onClose,
  onSaved,
}: Props) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ ...emptyForm });
  const [assignmentsChanged, setAssignmentsChanged] = useState(false);
  const [error, setError] = useState('');

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: () => UsersApi.list(),
    enabled: open && user?.role !== 'EMPLOYEE',
  });
  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: DepartmentsApi.list,
    enabled: open,
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: CategoriesApi.list,
    enabled: open,
  });
  const { data: projects = [] } = useQuery({
    queryKey: ['projects', 'brief'],
    queryFn: ProjectsApi.brief,
    enabled: open,
  });

  useLayoutEffect(() => {
    if (!open) return;
    setError('');
    setAssignmentsChanged(false);
    if (task) {
      const assigneeIds = task.assignments
        .filter((a) => a.type === 'USER' && a.user)
        .map((a) => a.user!.id);
      const departmentIds = task.assignments
        .filter((a) => a.type === 'DEPARTMENT' && a.department)
        .map((a) => a.department!.id);
      const primary = task.assignments.find((a) => a.isPrimary && a.user)?.user?.id;
      setForm({
        title: task.title,
        description: task.description ?? '',
        priority: task.priority,
        status: task.status,
        categoryId: task.category?.id ?? '',
        departmentId: task.department?.id ?? '',
        projectId: task.project?.id ?? '',
        startDate: toDateTimeInput(task.startDate),
        dueDate: toDateTimeInput(task.dueDate),
        assigneeIds,
        departmentIds,
        primaryAssigneeId: primary ?? '',
      });
    } else {
      setForm({
        ...emptyForm,
        projectId: defaultProjectId ?? '',
        departmentId: defaultDepartmentId ?? user?.departmentId ?? '',
      });
    }
  }, [
    open,
    // Live chat refreshes the task object. Keep unsaved edits for this task.
    task?.id,
    user?.departmentId,
    defaultProjectId,
    defaultDepartmentId,
  ]);

  // A task's owning department always follows its project.
  useLayoutEffect(() => {
    if (!open || !form.projectId) return;
    const project = projects.find((p) => p.id === form.projectId);
    if (project && project.departmentId !== form.departmentId) {
      setForm((prev) =>
        prev.projectId === form.projectId
          ? { ...prev, departmentId: project.departmentId }
          : prev,
      );
    }
  }, [open, form.projectId, form.departmentId, projects]);

  const { data: project } = useQuery({
    queryKey: ['projects', 'summary', form.projectId],
    queryFn: () => ProjectsApi.get(form.projectId),
    enabled: open && !!form.projectId,
  });
  const scoped = !!project && !project.access.canEdit;
  const canAssign = task ? !!task.permissions?.canAssign
    : form.projectId ? !!project?.access.canManage : user?.role !== 'EMPLOYEE';
  const activeUsers = useMemo(() => {
    const choices = new Map<string, { id: string; fullName: string; jobTitle?: string | null; role?: string }>();
    if (!scoped) for (const person of users) {
      if (person.isActive) choices.set(person.id, person);
    }
    for (const member of project?.members ?? []) {
      if (member.role === 'VIEWER') choices.delete(member.id);
      else if (member.role) choices.set(member.id, member);
    }
    return [...choices.values()];
  }, [users, project, scoped]);
  const primaryOptions = activeUsers.filter((u) =>
    form.assigneeIds.includes(u.id),
  );

  const mutation = useMutation({
    mutationFn: async (input: TaskInput) => {
      if (task) return TasksApi.update(task.id, input);
      return TasksApi.create(input);
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['projects', 'summary'] });
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      void queryClient.invalidateQueries({ queryKey: ['task', saved.id] });
      onSaved?.(saved);
      onClose();
    },
    onError: (err) => setError(apiError(err, 'Could not save the task')),
  });

  if (!open) return null;

  const toggle = (key: 'assigneeIds' | 'departmentIds', id: string) => {
    setAssignmentsChanged(true);
    setForm((f) => {
      const next = f[key].includes(id)
        ? f[key].filter((x) => x !== id)
        : [...f[key], id];
      let primary = f.primaryAssigneeId;
      if (key === 'assigneeIds' && !next.includes(primary)) primary = '';
      return { ...f, [key]: next, primaryAssigneeId: primary };
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setError('A task title is required');
      return;
    }
    const input: TaskInput = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      priority: form.priority,
      ...(!task && { status: form.status }),
      categoryId: form.categoryId || null,
      ...((canAssign || !task) && {
        departmentId: form.departmentId || null,
        projectId: form.projectId || null,
      }),
      startDate: fromDateTimeInput(form.startDate),
      dueDate: fromDateTimeInput(form.dueDate),
    };
    if (canAssign && (!task || assignmentsChanged)) {
      input.assigneeIds = form.assigneeIds;
      input.departmentIds = form.departmentIds;
      input.primaryAssigneeId = form.primaryAssigneeId || null;
    }
    if (task && canAssign && !assignmentsChanged &&
        form.primaryAssigneeId !== (task.assignments.find(a => a.isPrimary)?.user?.id ?? '')) {
      input.primaryAssigneeId = form.primaryAssigneeId || null;
    }
    mutation.mutate(input);
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <h2>{task ? 'Edit task' : 'New task'}</h2>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit}>
          <div className="modal-body">
            {error && <div className="alert alert-error">{error}</div>}

            <div className="field">
              <label htmlFor="title">Title</label>
              <input
                id="title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Ship the onboarding flow"
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="description">Description</label>
              <textarea
                id="description"
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="What needs to be done?"
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label>Priority</label>
                <select
                  value={form.priority}
                  onChange={(e) =>
                    setForm({ ...form, priority: e.target.value as TaskPriority })
                  }
                >
                  {PRIORITY_ORDER.map((p) => (
                    <option key={p} value={p}>
                      {p.charAt(0) + p.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Status</label>
                <select
                  disabled={!!task}
                  value={form.status}
                  onChange={(e) =>
                    setForm({ ...form, status: e.target.value as TaskStatus })
                  }
                >
                  {STATUS_ORDER.filter(s => task || ['TODO', 'IN_PROGRESS', 'BLOCKED'].includes(s)).map((s) => (
                    <option key={s} value={s}>
                      {STATUS_META[s].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Category</label>
                <select
                  value={form.categoryId}
                  onChange={(e) =>
                    setForm({ ...form, categoryId: e.target.value })
                  }
                >
                  <option value="">No category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Project</label>
                <select
                  disabled={user?.role === 'EMPLOYEE' || !!defaultProjectId || (!!task && !canAssign)}
                  value={form.projectId}
                  onChange={(e) =>
                    setForm({ ...form, projectId: e.target.value })
                  }
                >
                  <option value="">No project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Owning department</label>
                <select
                  value={form.departmentId}
                  disabled={!canAssign || Boolean(form.projectId)}
                  onChange={(e) =>
                    setForm({ ...form, departmentId: e.target.value })
                  }
                >
                  <option value="">None</option>
                  {project && !departments.some(d => d.id === project.departmentId) &&
                    <option value={project.departmentId}>{project.department?.name}</option>}
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Start date</label>
                <input
                  type="datetime-local"
                  value={form.startDate}
                  onChange={(e) =>
                    setForm({ ...form, startDate: e.target.value })
                  }
                />
              </div>
              <div className="field">
                <label>Deadline</label>
                <input
                  type="datetime-local"
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                />
              </div>
            </div>

            {!task && project?.access.role === 'MEMBER' &&
              <p className="muted small">This task will be assigned to you.</p>}
            {canAssign && (
              <>
                <div className="section-label">Assign to people</div>
                <div className="check-list">
                  {activeUsers.map((u) => (
                    <label key={u.id} className="check-item">
                      <input
                        type="checkbox"
                        checked={form.assigneeIds.includes(u.id)}
                        onChange={() => toggle('assigneeIds', u.id)}
                      />
                      <span>
                        {u.fullName}
                        <span className="muted small">
                          {' '}
                          · {u.jobTitle ?? u.role}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>

                {!scoped && <>
                <div className="section-label">Assign to departments</div>
                <div className="check-list">
                  {departments.map((d) => (
                    <label key={d.id} className="check-item">
                      <input
                        type="checkbox"
                        checked={form.departmentIds.includes(d.id)}
                        onChange={() => toggle('departmentIds', d.id)}
                      />
                      <span>
                        {d.name} <span className="muted small">· {d.code}</span>
                      </span>
                    </label>
                  ))}
                </div>

                </>}
                {primaryOptions.length > 0 && (
                  <div className="field">
                    <label>Primary responsible person</label>
                    <select
                      value={form.primaryAssigneeId}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          primaryAssigneeId: e.target.value,
                        })
                      }
                    >
                      <option value="">No primary</option>
                      {primaryOptions.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={mutation.isPending || (!task && !!form.projectId && !project?.access.canCreateTask)}
            >
              {mutation.isPending
                ? 'Saving…'
                : task
                  ? 'Save changes'
                  : 'Create task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
