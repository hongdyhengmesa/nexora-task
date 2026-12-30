import { useAuth } from '../auth/AuthContext';
import { isAxiosError } from 'axios';
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  Download,
  Paperclip,
  Pencil,
  MessageCircle,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  TasksApi,
  UsersApi,
  apiError,
} from '../api';
import type { Attachment } from '../api/types';
import ConfirmDialog from '../components/ConfirmDialog';
import TaskWorkflow from '../components/TaskWorkflow';
import TaskChat from '../components/TaskChat';
import TaskModal from '../components/TaskModal';
import { PriorityBadge, StatusBadge } from '../components/badges';
import { Avatar, Spinner } from '../components/ui';
import {
  formatBytes,
  formatDate,
  timeAgo,
} from '../lib/format';
import { assigneeNames } from '../components/TaskCard';

const ACTIVITY_LABEL: Record<string, string> = {
  CREATED: 'created the task',
  UPDATED: 'updated the task',
  STATUS_CHANGED: 'changed the status',
  ASSIGNED: 'updated assignments',
  UNASSIGNED: 'removed an assignment',
  COMMENTED: 'commented',
  ATTACHMENT_ADDED: 'added an attachment',
  ATTACHMENT_REMOVED: 'removed an attachment',
  DELETED: 'deleted the task',
  EDIT_GRANTED: 'granted edit access',
  EDIT_REVOKED: 'revoked edit access',
};

export default function TaskDetailPage() {
  const { user } = useAuth();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { state } = useLocation();
  const backTo = state?.projectPath?.startsWith('/projects/') ? state.projectPath : '/tasks';
  const backLabel = backTo === '/tasks' ? 'Back to tasks' : 'Back to project';
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [editOpen, setEditOpen] = useState(false);
  const { connected } = useOutletContext<{ connected: boolean }>();
  const [grantUserId, setGrantUserId] = useState('');
  const [error, setError] = useState('');
  async function download(event: React.MouseEvent, file: Attachment) {
    if (!file.fileUrl.startsWith('/api/attachments/')) return;
    event.preventDefault();
    try {
      const blob = await TasksApi.downloadAttachment(file.id);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = file.fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      setError('Could not download the attachment.');
    }
  }
  const [confirmDeleteTask, setConfirmDeleteTask] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<Attachment | null>(null);

  const { data: task, isLoading, error: loadError } = useQuery({
    queryKey: ['task', id],
    queryFn: () => TasksApi.get(id!),
    enabled: !!id,
    refetchInterval: connected ? false : 10000,
  });

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: () => UsersApi.list(),
    enabled: !!task?.permissions?.canManageGrants && user?.role !== 'EMPLOYEE',
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['task', id] });
    void queryClient.invalidateQueries({ queryKey: ['projects', 'summary'] });
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['stats'] });
  };

  const deleteMutation = useMutation({
    mutationFn: () => TasksApi.remove(id!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects', 'summary'] });
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['stats'] });
      navigate(backTo);
    },
    onError: (e) => setError(apiError(e, 'Could not delete task')),
    onSettled: () => setConfirmDeleteTask(false),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => TasksApi.uploadAttachment(id!, file),
    onSuccess: refresh,
    onError: (e) => setError(apiError(e, 'Could not upload file')),
  });

  const removeAttachmentMutation = useMutation({
    mutationFn: (attachmentId: string) => TasksApi.removeAttachment(attachmentId),
    onSuccess: refresh,
    onError: (e) => setError(apiError(e, 'Could not delete attachment')),
    onSettled: () => setPendingAttachment(null),
  });

  const grantMutation = useMutation({
    mutationFn: (userId: string) => TasksApi.grantEdit(id!, userId),
    onSuccess: () => {
      setGrantUserId('');
      refresh();
    },
    onError: (e) => setError(apiError(e, 'Could not grant access')),
  });

  const revokeMutation = useMutation({
    mutationFn: (userId: string) => TasksApi.revokeEdit(id!, userId),
    onSuccess: refresh,
    onError: (e) => setError(apiError(e, 'Could not revoke access')),
  });

  const status = isAxiosError(loadError) ? loadError.response?.status : undefined;
  if (loadError && (!task || status === 403 || status === 404)) {
    return (
      <div role="alert" className="alert alert-error">
        {apiError(loadError, 'Could not load this task')} <Link to={backTo}>{backLabel}</Link>
      </div>
    );
  }

  if (isLoading || !task) {
    return (
      <div className="full-center">
        <Spinner />
      </div>
    );
  }

  const perms = task.permissions;
  const primary = task.assignments.find((a) => a.isPrimary && a.user)?.user;
  const userAssignees = task.assignments.filter((a) => a.type === 'USER');
  const deptAssignees = task.assignments.filter((a) => a.type === 'DEPARTMENT');
  const grantedIds = new Set((task.editGrants ?? []).map((g) => g.user.id));
  const grantOptions = users.filter(
    (u) => !grantedIds.has(u.id) && u.isActive,
  );

  const handleDelete = () => {
    setConfirmDeleteTask(true);
  };

  return (
    <div>
      <Link to={backTo} className="back-link">
        <ArrowLeft size={15} /> {backLabel}
      </Link>

      <div className="page-header detail-header">
        <div>
          <div className="task-card-top">
            {task.category ? (
              <span
                className="category-chip"
                style={{
                  color: task.category.color,
                  background: `${task.category.color}18`,
                }}
              >
                <span
                  className="dot"
                  style={{ background: task.category.color }}
                />
                {task.category.name}
              </span>
            ) : (
              <span className="category-chip category-none">Uncategorized</span>
            )}
            <PriorityBadge priority={task.priority} />
            <StatusBadge status={task.status} dueDate={task.dueDate} />
          </div>
          <h1>{task.title}</h1>
          <p className="muted">
            Created by {task.createdBy.fullName} · {timeAgo(task.createdAt)}
          </p>
        </div>
        <div className="header-actions">
          <button className="btn btn-ghost" onClick={() => {
            document.getElementById('task-chat')?.scrollIntoView({ block: 'center' });
            document.getElementById('chat-message')?.focus({ preventScroll: true });
          }}>
            <MessageCircle size={16} /> Chat ({task.comments?.length ?? 0})
          </button>
          {perms?.canEdit && (
            <button className="btn btn-ghost" onClick={() => setEditOpen(true)}>
              <Pencil size={15} /> Edit
            </button>
          )}
          {perms?.canDelete && (
            <button className="btn btn-danger" onClick={handleDelete}>
              <Trash2 size={15} /> Delete
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <TaskWorkflow key={task.id + task.status} task={task} />

      <div className="detail-grid">
        <div className="detail-main">
          <section className="card">
            <div className="card-header">
              <h2>Description</h2>
            </div>
            <div className="card-body">
              {task.description ? (
                <p className="description">{task.description}</p>
              ) : (
                <p className="muted">No description provided.</p>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>
                Attachments{' '}
                <span className="muted">
                  ({task.attachments?.length ?? 0})
                </span>
              </h2>
              {perms?.canEdit && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) uploadMutation.mutate(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploadMutation.isPending}
                  >
                    <Upload size={14} />
                    {uploadMutation.isPending ? 'Uploading…' : 'Upload'}
                  </button>
                </>
              )}
            </div>
            <div className="card-body">
              {task.attachments && task.attachments.length > 0 ? (
                <ul className="attachment-list">
                  {task.attachments.map((a) => (
                    <li key={a.id}>
                      <span className="file-icon">
                        <Paperclip size={16} />
                      </span>
                      <div className="attachment-info">
                        <a href={a.fileUrl} onClick={event => download(event, a)} download={a.fileName}>
                          {a.fileName}
                        </a>
                        <span className="muted small">
                          {formatBytes(a.fileSize)} · {a.uploadedBy?.fullName} ·{' '}
                          {timeAgo(a.createdAt)}
                        </span>
                      </div>
                      <a
                        className="btn-icon"
                        href={a.fileUrl} onClick={event => download(event, a)}
                        download={a.fileName}
                        title="Download"
                      >
                        <Download size={16} />
                      </a>
                      {perms?.canEdit && (
                        <button
                          className="btn-icon danger"
                          title="Delete"
                          onClick={() => setPendingAttachment(a)}
                        >
                          <X size={16} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No attachments yet.</p>
              )}
            </div>
          </section>

          <TaskChat key={task.id} task={task} connected={connected} />
        </div>

        <aside className="detail-side">
          <section className="card">
            <div className="card-header">
              <h2>Details</h2>
            </div>
            <div className="card-body">
              <dl className="kv">
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusBadge status={task.status} dueDate={task.dueDate} />
                  </dd>
                </div>
                <div>
                  <dt>Priority</dt>
                  <dd>
                    <PriorityBadge priority={task.priority} />
                  </dd>
                </div>
                <div>
                  <dt>Category</dt>
                  <dd>{task.category?.name ?? '—'}</dd>
                </div>
                <div>
                  <dt>Project</dt>
                  <dd>{task.project
                    ? <Link to={`/projects/${task.project.id}`}>{task.project.name}</Link>
                    : 'No project'}</dd>
                </div>
                <div>
                  <dt>Department</dt>
                  <dd>
                    {task.department
                      ? `${task.department.name} (${task.department.code})`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt>Start date</dt>
                  <dd>{formatDate(task.startDate)}</dd>
                </div>
                <div>
                  <dt>Deadline</dt>
                  <dd className="inline-icon">
                    <CalendarDays size={14} />
                    {formatDate(task.dueDate)}
                  </dd>
                </div>
                <div>
                  <dt>Primary responsible</dt>
                  <dd>{primary?.fullName ?? '—'}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>{formatDate(task.createdAt)}</dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>Responsible</h2>
            </div>
            <div className="card-body">
              <ul className="people-list">
                {userAssignees.map((a) => (
                  <li key={a.id}>
                    <Avatar name={a.user?.fullName} size={30} />
                    <div>
                      <div className="person-name">
                        {a.user?.fullName}
                        {a.isPrimary && (
                          <span className="primary-tag">Primary</span>
                        )}
                      </div>
                      <div className="muted small">
                        {a.user?.jobTitle ?? a.user?.role}
                      </div>
                    </div>
                  </li>
                ))}
                {deptAssignees.map((a) => (
                  <li key={a.id}>
                    <span className="dept-avatar">
                      {a.department?.code}
                    </span>
                    <div>
                      <div className="person-name">{a.department?.name}</div>
                      <div className="muted small">Whole department</div>
                    </div>
                  </li>
                ))}
                {task.assignments.length === 0 && (
                  <li className="muted">Unassigned</li>
                )}
              </ul>
              {assigneeNames(task).length > 0 && (
                <p className="muted small">
                  {assigneeNames(task).join(', ')}
                </p>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>
                <ShieldCheck size={16} /> Edit access
              </h2>
            </div>
            <div className="card-body">
              <ul className="people-list">
                {(task.editGrants ?? []).map((g) => (
                  <li key={g.id}>
                    <Avatar name={g.user.fullName} size={28} />
                    <div className="person-name">{g.user.fullName}</div>
                    {perms?.canManageGrants && (
                      <button
                        className="btn-icon danger"
                        title="Revoke"
                        onClick={() => revokeMutation.mutate(g.user.id)}
                      >
                        <X size={15} />
                      </button>
                    )}
                  </li>
                ))}
                {(task.editGrants ?? []).length === 0 && (
                  <li className="muted">
                    Creator, managers and admins can edit. No extra grants.
                  </li>
                )}
              </ul>
              {perms?.canManageGrants && user?.role !== 'EMPLOYEE' && (
                <form
                  className="grant-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (grantUserId) grantMutation.mutate(grantUserId);
                  }}
                >
                  <select
                    value={grantUserId}
                    onChange={(e) => setGrantUserId(e.target.value)}
                  >
                    <option value="">Choose a person…</option>
                    {grantOptions.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn btn-ghost btn-sm"
                    disabled={!grantUserId || grantMutation.isPending}
                  >
                    <UserPlus size={14} /> Grant
                  </button>
                </form>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2>Activity</h2>
            </div>
            <div className="card-body">
              <ul className="timeline">
                {(task.activityLogs ?? []).map((log) => (
                  <li key={log.id}>
                    <span className="timeline-dot" />
                    <div>
                      <div>
                        <strong>{log.actor.fullName}</strong>{' '}
                        {ACTIVITY_LABEL[log.action] ?? log.action.toLowerCase()}
                        {log.action === 'STATUS_CHANGED' && log.metadata ? (
                          <span className="muted">
                            {' '}
                            to {String(log.metadata.to).replace('_', ' ')}
                          </span>
                        ) : null}
                      </div>
                      <div className="muted small">
                        {timeAgo(log.createdAt)}
                      </div>
                    </div>
                  </li>
                ))}
                {(!task.activityLogs || task.activityLogs.length === 0) && (
                  <li className="muted">No activity yet.</li>
                )}
              </ul>
            </div>
          </section>
        </aside>
      </div>

      <TaskModal
        open={editOpen}
        task={task}
        onClose={() => setEditOpen(false)}
        onSaved={refresh}
      />

      <ConfirmDialog
        open={confirmDeleteTask}
        title="Delete task?"
        message={`Delete "${task.title}"? It will be removed from all views. This cannot be undone.`}
        confirmLabel="Delete task"
        danger
        busy={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
        onCancel={() => setConfirmDeleteTask(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingAttachment)}
        title="Delete attachment?"
        message={
          pendingAttachment
            ? `Delete "${pendingAttachment.fileName}"? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete attachment"
        danger
        busy={removeAttachmentMutation.isPending}
        onConfirm={() => {
          if (pendingAttachment) removeAttachmentMutation.mutate(pendingAttachment.id);
        }}
        onCancel={() => setPendingAttachment(null)}
      />
    </div>
  );
}
