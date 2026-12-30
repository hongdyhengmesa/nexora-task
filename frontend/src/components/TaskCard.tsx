import { useInbox } from '../lib/useInbox';
import { Link, useLocation } from 'react-router-dom';
import { CalendarDays, MessageSquare, Paperclip } from 'lucide-react';
import type { Task } from '../api/types';
import { PriorityBadge, StatusBadge } from './badges';
import { AvatarStack } from './ui';
import { formatDate, isOverdue } from '../lib/format';

export function assigneeNames(task: Task) {
  const names: string[] = [];
  for (const a of task.assignments ?? []) {
    if (a.type === 'USER' && a.user) names.push(a.user.fullName);
    if (a.type === 'DEPARTMENT' && a.department)
      names.push(`${a.department.name} team`);
  }
  return names;
}

export default function TaskCard({ task }: { task: Task }) {
  const location = useLocation();
  const { data } = useInbox();
  const unread = data?.chats.find(c => c.id === task.id)?.unread;
  const names = assigneeNames(task);
  const overdue = isOverdue(task);

  return (
    <Link
      to={`/tasks/${task.id}`}
      state={location.pathname.startsWith('/projects/') ? { projectPath: location.pathname + location.search } : undefined}
      className="task-card"
      draggable={false}
    >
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
      </div>

      {task.project && !location.pathname.startsWith('/projects/') && (
        <span className="small muted">{task.project.name}</span>
      )}
      <h3 className="task-title">{task.title}</h3>
      {task.description && (
        <p className="task-desc">{task.description}</p>
      )}

      <div className="task-card-meta">
        <StatusBadge status={task.status} dueDate={task.dueDate} />
        <span className={`due ${overdue ? 'due-overdue' : ''}`}>
          <CalendarDays size={14} />
          {formatDate(task.dueDate)}
        </span>
      </div>

      <div className="task-card-footer">
        <AvatarStack names={names} />
        <span className="task-counts">
          {unread ? <span className="unread-count">{unread} unread</span> : !!task._count?.comments && (
            <span>
              <MessageSquare size={14} /> {task._count.comments}
            </span>
          )}
          {!!task._count?.attachments && (
            <span>
              <Paperclip size={14} /> {task._count.attachments}
            </span>
          )}
        </span>
      </div>
    </Link>
  );
}
