import {
  PRIORITY_META,
  STATUS_META,
  isOverdue,
} from '../lib/format';
import type { TaskPriority, TaskStatus } from '../api/types';

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const meta = PRIORITY_META[priority];
  return (
    <span className="badge" style={{ color: meta.color, background: meta.bg }}>
      <span className="dot" style={{ background: meta.color }} />
      {meta.label}
    </span>
  );
}

export function StatusBadge({
  status,
  dueDate,
}: {
  status: TaskStatus;
  dueDate?: string | null;
}) {
  const meta = STATUS_META[status];
  const overdue = isOverdue({ status, dueDate });
  return (
    <span className="badge-row">
      <span className="badge" style={{ color: meta.color, background: meta.bg }}>
        <span className="dot" style={{ background: meta.color }} />
        {meta.label}
      </span>
      {overdue && <span className="badge badge-overdue">Overdue</span>}
    </span>
  );
}
