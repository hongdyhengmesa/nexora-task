import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Columns3, LayoutDashboard, List, Plus, Users } from 'lucide-react';
import { ProjectsApi, apiError } from '../api';
import type { Project } from '../api/types';
import ProjectMembers from '../components/ProjectMembers';
import ProjectProgress from '../components/ProjectProgress';
import TaskModal from '../components/TaskModal';
import { Spinner } from '../components/ui';
import { formatDate, STATUS_META, STATUS_ORDER } from '../lib/format';
import TasksPage from './TasksPage';

const tabs = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'board', label: 'Board', icon: Columns3 },
  { key: 'list', label: 'List', icon: List },
  { key: 'calendar', label: 'Calendar', icon: CalendarDays },
  { key: 'members', label: 'Members', icon: Users },
];

function Overview({ project }: { project: Project }) {
  return (
    <div className="project-overview">
      <section className="card card-body">
        <h2>Project details</h2>
        {project.description && <p className="description">{project.description}</p>}
        <div className="kv-inline"><span>Project lead</span>{project.manager?.fullName ?? 'Unassigned'}</div>
        <div className="kv-inline"><span>Department</span>{project.department?.name}</div>
        <div className="kv-inline"><span>Start date</span>{formatDate(project.startDate)}</div>
        <div className="kv-inline"><span>Deadline</span>{formatDate(project.dueDate)}</div>
      </section>
      <section className="card card-body">
        <h2>Task progress</h2>
        <ProjectProgress project={project} />
        {STATUS_ORDER.map(status => (
          <Link key={status} className="project-status" to={`?view=list&status=${status}`}>
            <span className="dot" style={{ background: STATUS_META[status].color }} />
            {STATUS_META[status].label}
            <strong>{project.byStatus?.[status] ?? 0}</strong>
          </Link>
        ))}
        <p className="small muted">Progress covers tasks you can see and excludes cancelled tasks.</p>
      </section>
    </div>
  );
}

export default function ProjectPage() {
  const { projectId } = useParams();
  const [params] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const view = tabs.find(tab => tab.key === params.get('view'))?.key ?? 'board';
  const { data: project, error, isLoading } = useQuery({
    queryKey: ['projects', 'summary', projectId],
    queryFn: () => ProjectsApi.get(projectId!),
    retry: false,
  });
  if (isLoading) return <div className="full-center"><Spinner /></div>;
  return (
    <div className="project-workspace">
      <Link className="back-link" to="/projects"><ArrowLeft size={15} /> Projects</Link>
      {!project || error ? (
        <div className="alert alert-error" role="alert">
          {error ? apiError(error, 'Could not load projects') : 'This project is unavailable or you do not have access.'}
        </div>
      ) : <>
        <div className="page-header">
          <div>
            <h1>{project.name}</h1>
            <p className="muted">{project.department?.name} · {project._count?.tasks ?? 0} visible task{project._count?.tasks === 1 ? '' : 's'}</p>
          </div>
          <div className="header-actions">
          {project.access.canManage && view !== 'members' && (
            <Link className="btn btn-ghost" to="?view=members"><Users size={16} /> Invite members</Link>
          )}
          {project.access.canCreateTask && (
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              <Plus size={16} /> New task
            </button>
          )}
          </div>
        </div>
        <nav className="project-tabs" aria-label="Project views">
          {tabs.map(({ key, label, icon: Icon }) => {
            const next = new URLSearchParams(params);
            next.set('view', key);
            return (
              <Link key={key} to={`?${next}`} aria-current={view === key ? 'page' : undefined}>
                <Icon size={16} /> {label}
              </Link>
            );
          })}
        </nav>
        {view === 'overview' ? <Overview project={project} />
          : view === 'members' ? <ProjectMembers key={project.id} project={project} />
          : <TasksPage key={project.id} workspaceId={project.id} />}
        <TaskModal open={creating} defaultProjectId={project.id} defaultDepartmentId={project.departmentId}
          onClose={() => setCreating(false)} />
      </>}
    </div>
  );
}
