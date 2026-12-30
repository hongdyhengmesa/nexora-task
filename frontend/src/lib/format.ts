import type { TaskPriority, TaskStatus } from '../api/types';

export const PRIORITY_META: Record<
  TaskPriority,
  { label: string; color: string; bg: string }
> = {
  LOW: { label: 'Low', color: 'light-dark(#047857, #68dfba)', bg: 'light-dark(#d1fae5, #113b36)' },
  MEDIUM: { label: 'Medium', color: 'light-dark(#1d4ed8, #8bbcff)', bg: 'light-dark(#dbeafe, #203c61)' },
  HIGH: { label: 'High', color: 'light-dark(#b45309, #ffc873)', bg: 'light-dark(#fef3c7, #42311f)' },
  URGENT: { label: 'Urgent', color: 'light-dark(#b91c1c, #ff979d)', bg: 'light-dark(#fee2e2, #492530)' },
};

export const STATUS_META: Record<
  TaskStatus,
  { label: string; color: string; bg: string }
> = {
  TODO: { label: 'To do', color: 'light-dark(#475569, #bed0ea)', bg: 'light-dark(#e2e8f0, #30415b)' },
  IN_PROGRESS: { label: 'In progress', color: 'light-dark(#1d4ed8, #8bbcff)', bg: 'light-dark(#dbeafe, #203c61)' },
  IN_REVIEW: { label: 'In review', color: 'light-dark(#7c3aed, #c3a5ff)', bg: 'light-dark(#ede9fe, #38285c)' },
  BLOCKED: { label: 'Blocked', color: 'light-dark(#b45309, #ffc873)', bg: 'light-dark(#fef3c7, #42311f)' },
  COMPLETED: { label: 'Completed', color: 'light-dark(#047857, #68dfba)', bg: 'light-dark(#d1fae5, #113b36)' },
  CANCELLED: { label: 'Cancelled', color: 'light-dark(#64748b, #b3bfd1)', bg: 'light-dark(#f1f5f9, #29344a)' },
};

export const STATUS_ORDER: TaskStatus[] = [
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'BLOCKED',
  'COMPLETED',
  'CANCELLED',
];

export const PRIORITY_ORDER: TaskPriority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];

export function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function timeAgo(value?: string | null) {
  if (!value) return '';
  const diff = Date.now() - new Date(value).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
}

export function initials(name?: string | null) {
  if (!name) return '?';
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}

export function isOverdue(task: { dueDate?: string | null; status: TaskStatus }) {
  if (!task.dueDate) return false;
  if (task.status === 'COMPLETED' || task.status === 'CANCELLED') return false;
  return new Date(task.dueDate).getTime() < Date.now();
}

/** ISO -> value for <input type="datetime-local"> */
export function toDateTimeInput(value?: string | null) {
  if (!value) return '';
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

export function fromDateTimeInput(value: string): string | null {
  if (!value) return null;
  return new Date(value).toISOString();
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
