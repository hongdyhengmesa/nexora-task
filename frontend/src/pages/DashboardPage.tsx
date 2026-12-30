import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowUpRight, CalendarClock, ChevronRight, ListChecks,
  Plus, UserRound, ClipboardCheck, Users, CalendarDays, FolderKanban, Building2, Mail,
} from 'lucide-react';
import { DepartmentsApi, UsersApi, InvitationsApi, TasksApi } from '../api';
import type { Stats } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { assigneeNames } from '../components/TaskCard';
import { StatusBadge } from '../components/badges';
import TaskModal from '../components/TaskModal';
import { AvatarStack, EmptyState, Spinner } from '../components/ui';
import {
  formatDate, isOverdue, PRIORITY_META, PRIORITY_ORDER, STATUS_META, STATUS_ORDER,
} from '../lib/format';

const metrics = [
  { key: 'total', label: 'Total tasks', icon: ListChecks, tone: 'indigo', to: '/tasks' },
  { key: 'assignedToMe', label: 'Assigned to me', icon: UserRound, tone: 'green', to: '/tasks?scope=assigned' },
  { key: 'overdue', label: 'Overdue', icon: AlertTriangle, tone: 'red', to: '/tasks?overdue=true' },
  { key: 'dueSoon', label: 'Due in 7 days', icon: CalendarClock, tone: 'amber' },
] as const;

function AdministrationLinks() {
  const people = useQuery({ queryKey: ['users'], queryFn: () => UsersApi.list() });
  const departments = useQuery({ queryKey: ['departments'], queryFn: DepartmentsApi.list });
  const invitations = useQuery({ queryKey: ['invitations'], queryFn: InvitationsApi.list });
  return (
    <>
      <Link to="/team"><Users size={17} />Active people
        {people.data && <b>{people.data.filter(person => person.isActive).length}</b>}
      </Link>
      <Link to="/team?section=Departments"><Building2 size={17} />Departments
        {departments.data && <b>{departments.data.length}</b>}
      </Link>
      <Link to="/team?section=Invitations"><Mail size={17} />Pending invitations
        {invitations.data && <b>{invitations.data.filter(invite => invite.status === 'PENDING').length}</b>}
      </Link>
    </>
  );
}

function StatusSummary({ stats }: { stats: Stats }) {
  let end = 0;
  const segments = STATUS_ORDER.map((status) => {
    const start = end;
    end += ((stats.byStatus[status] ?? 0) / (stats.total || 1)) * 100;
    return `${STATUS_META[status].color} ${start}% ${end}%`;
  });
  const completed = stats.byStatus.COMPLETED ?? 0;

  return (
    <section className="card status-summary">
      <div className="card-header"><h2>Task status</h2></div>
      <div className="card-body">
        <div className="status-ring" style={{
          background: stats.total ? `conic-gradient(${segments.join(',')})` : undefined,
        }}>
          <div>
            <strong>{stats.total ? Math.round(completed / stats.total * 100) : 0}%</strong>
            <span className="muted small">Completed</span>
          </div>
        </div>
        {STATUS_ORDER.map((status) => (
          <Link key={status} className="status-item" to={`/tasks?status=${status}`}>
            <span className="dot" style={{ background: STATUS_META[status].color }} />
            {STATUS_META[status].label}
            <strong>{stats.byStatus[status] ?? 0}</strong>
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);
  const canCreate = user?.role !== 'EMPLOYEE';
  const admin = user?.role === 'ADMIN';
  const reviews = useQuery({
    queryKey: ['tasks', 'review', 'count'],
    queryFn: () => TasksApi.list({ scope: 'review', limit: 1 }),
    enabled: canCreate,
    refetchInterval: 30000,
  });
  const { data: stats, isLoading } = useQuery({
    queryKey: ['stats'],
    queryFn: TasksApi.stats,
  });
  const recent = useQuery({
    queryKey: ['tasks', 'recent'],
    queryFn: () => TasksApi.list({ limit: 6, sortBy: 'updatedAt', sortOrder: 'desc' }),
  });

  return (
    <div className="dashboard">
      <div className="page-header">
        <div>
          <h1>{admin ? 'Workspace overview' : canCreate ? 'Team overview' : 'My work'}</h1>
          <p className="muted">
            {user?.fullName} · {new Date().toLocaleDateString(undefined, { dateStyle: 'full' })}
          </p>
        </div>
        {canCreate && (
          <button className="btn btn-primary" onClick={() => setModalOpen(true)}>
            <Plus size={16} /> New task
          </button>
        )}
      </div>

      <nav className="dashboard-links" aria-label="Quick actions">
        {canCreate ? (
          <>
            <Link to="/reviews"><ClipboardCheck size={17} />Pending reviews {reviews.data && <b>{reviews.data.meta.total}</b>}</Link>
            {admin ? <AdministrationLinks /> : (
              <>
                <Link to="/team"><Users size={17} />My team</Link>
                <Link to="/projects"><FolderKanban size={17} />Team projects</Link>
                <Link to="/tasks?status=BLOCKED"><AlertTriangle size={17} />Blocked tasks <b>{stats?.byStatus.BLOCKED ?? 0}</b></Link>
              </>
            )}
          </>
        ) : (
          <>
            <Link to="/tasks?status=IN_PROGRESS"><ListChecks size={17} />In progress <b>{stats?.byStatus.IN_PROGRESS ?? 0}</b></Link>
            <Link to="/tasks?status=IN_REVIEW"><ClipboardCheck size={17} />Awaiting review <b>{stats?.byStatus.IN_REVIEW ?? 0}</b></Link>
            <Link to="/tasks?status=BLOCKED"><AlertTriangle size={17} />Blocked <b>{stats?.byStatus.BLOCKED ?? 0}</b></Link>
            <Link to="/tasks?view=calendar"><CalendarDays size={17} />Calendar</Link>
          </>
        )}
      </nav>

      {isLoading ? <Spinner /> : !stats ? (
        <div className="alert alert-error" role="alert">Could not load task totals.</div>
      ) : (
        <div className="stat-grid">
          {metrics.map((metric) => {
            const { key, label, icon: Icon, tone } = metric;
            const className = `stat-card tone-${tone}`;
            const content = (
              <>
                <span className="stat-icon"><Icon size={19} /></span>
                <div>
                  <div className="stat-label">{label}</div>
                  <div className="stat-value">{stats[key]}</div>
                </div>
              </>
            );
            return 'to' in metric ? (
              <Link key={key} className={className} to={metric.to}>
                {content}<ArrowUpRight size={15} />
              </Link>
            ) : <div key={key} className={className}>{content}</div>;
          })}
        </div>
      )}

      <div className="dashboard-panels">
        <section className="card recent">
          <div className="card-header">
            <h2>{admin ? 'Workspace activity' : canCreate ? 'Recent team tasks' : 'Recent tasks'}</h2>
            <Link to="/tasks" className="link">All tasks <ChevronRight size={15} /></Link>
          </div>
          {recent.isLoading ? <Spinner /> : !recent.data ? (
            <div className="card-body" role="alert">Could not load recent tasks.</div>
          ) : recent.data.data.length ? recent.data.data.map((task) => (
            <Link className="recent-row" key={task.id} to={`/tasks/${task.id}`}>
              <div className="recent-info">
                <strong>{task.title}</strong>
                <div className="recent-meta">
                  <span style={{ color: PRIORITY_META[task.priority].color }}>
                    {PRIORITY_META[task.priority].label} priority
                  </span>
                  {task.dueDate && (
                    <span className={isOverdue(task) ? 'due-overdue' : ''}>
                      {isOverdue(task) ? 'Overdue' : 'Due'} {formatDate(task.dueDate)}
                    </span>
                  )}
                </div>
              </div>
              <StatusBadge status={task.status} />
              <AvatarStack names={assigneeNames(task)} />
            </Link>
          )) : (
            <EmptyState title="No tasks yet">
              {canCreate ? 'Create your first task to get started.' : 'Tasks assigned to you will appear here.'}
            </EmptyState>
          )}
        </section>
        {stats && <StatusSummary stats={stats} />}
      </div>

      {stats && (
        <section className="card priorities">
          <div className="card-header">
            <h2>Priority</h2>
            {canCreate ? <Link className="link" to="/tasks?scope=created">Created by me ({stats.createdByMe})</Link>
              : <Link className="link" to="/tasks?status=COMPLETED">Completed ({stats.byStatus.COMPLETED ?? 0})</Link>}
          </div>
          <div className="card-body">
            {PRIORITY_ORDER.map((priority) => {
              const count = stats.byPriority[priority] ?? 0;
              const { label, color } = PRIORITY_META[priority];
              return (
                <Link key={priority} to={`/tasks?priority=${priority}`}>
                  {label}<strong>{count}</strong>
                  <span><i style={{ background: color, width: `${100 * count / (stats.total || 1)}%` }} /></span>
                </Link>
              );
            })}
          </div>
        </section>
      )}
      <TaskModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  );
}
