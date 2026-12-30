import { ProjectRequests, useProjectRequests } from '../components/ProjectRequests';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarDays,
  FolderKanban,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { DepartmentsApi, ProjectsApi, apiError } from '../api';
import type { Project } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import ConfirmDialog from '../components/ConfirmDialog';
import ProjectProgress from '../components/ProjectProgress';
import ProjectModal from '../components/ProjectModal';
import { EmptyState, Spinner } from '../components/ui';
import { formatDate } from '../lib/format';

export default function ProjectsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [pendingEdit, setPendingEdit] = useState<Project | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null);
  const [error, setError] = useState('');

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: DepartmentsApi.list,
  });

  const { data: allProjects = [], isLoading, error: loadError } = useQuery({
    queryKey: ['projects', 'summary'],
    queryFn: () => ProjectsApi.list(),
  });
  const projects = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allProjects.filter(project =>
      (!departmentId || departmentId === project.departmentId) &&
      [project.name, project.description].some(value => value?.toLowerCase().includes(term)),
    );
  }, [allProjects, departmentId, search]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['departments'] });
  };

  const deleteProject = useMutation({
    mutationFn: (id: string) => ProjectsApi.remove(id),
    onSuccess: invalidate,
    onError: (e) => setError(apiError(e, 'Could not delete project')),
    onSettled: () => setPendingDelete(null),
  });

  const requests = useProjectRequests();

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (project: Project) => {
    setPendingEdit(project);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Projects</h1>
          <p className="muted">
            {projects.length} project{projects.length === 1 ? '' : 's'} available
          </p>
        </div>
        {canManage && (
          <button className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} /> New project
          </button>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {requests.isError && <p role="alert">Could not load project invitations.</p>}
      {!!requests.data?.length && <section className="card card-body requests-panel">
        <h2>Project invitations</h2>
        <ProjectRequests items={requests.data} />
      </section>}
      <div className="project-search">
        <div className="task-search">
          <Search size={16} />
          <input
            type="search" aria-label="Search projects" placeholder="Search projects…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by department"
          value={departmentId}
          onChange={(e) => setDepartmentId(e.target.value)}
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        {(search || departmentId) && <button
          className="btn btn-ghost btn-sm"
          onClick={() => {
            setSearch('');
            setDepartmentId('');
          }}
        >
          Reset
        </button>}
      </div>

      {isLoading ? (
        <div className="full-center">
          <Spinner />
        </div>
      ) : loadError ? (
        <div className="alert alert-error">{apiError(loadError, 'Could not load projects')}</div>
      ) : !projects.length && (search || departmentId) ? (
        <EmptyState title="No matching projects">Try clearing your search or department filter.</EmptyState>
      ) : projects.length === 0 ? (
        <EmptyState title="No projects yet">
          {canManage
            ? 'Create a project to group the tasks your department is working on.'
            : 'Projects created for your department will appear here.'}
        </EmptyState>
      ) : (
        <div className="project-grid">
          {projects.map((project) => (
            <section key={project.id} className="card project-card">
              <div className="card-header">
                <h2>
                  <FolderKanban size={18} /> <Link to={`/projects/${project.id}`}>{project.name}</Link>
                </h2>
                <div className="row-actions">
                  {project.access.canEdit && (
                    <button
                      className="btn-icon"
                      title="Edit project"
                      onClick={() => openEdit(project)}
                    >
                      <Pencil size={15} />
                    </button>
                  )}
                  {project.access.canDelete && (
                    <button
                      className="btn-icon danger"
                      title="Delete project"
                      disabled={deleteProject.isPending}
                      onClick={() => setPendingDelete(project)}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
              <div className="card-body">
                <div className="project-meta">
                  {project.department && (
                    <span className="code-tag">{project.department.name}</span>
                  )}
                  <span className="muted small">
                    {project.members?.length ?? 0} member{project.members?.length === 1 ? '' : 's'}
                    {!!project.teams?.length && ` · ${project.teams.length} team${project.teams.length === 1 ? '' : 's'}`}
                  </span>
                </div>
                {project.description && <p className="muted">{project.description}</p>}
                <ProjectProgress project={project} />
                <div className="kv-inline">
                  <span className="muted">Project lead</span>
                  <span>{project.manager?.fullName ?? 'Unassigned'}</span>
                </div>
                <div className="kv-inline">
                  <span className="muted">Deadline</span>
                  <span>
                    {project.dueDate ? (
                      <span className="inline-icon">
                        <CalendarDays size={14} /> {formatDate(project.dueDate)}
                      </span>
                    ) : (
                      '—'
                    )}
                  </span>
                </div>
                <Link
                  to={`/projects/${project.id}`}
                  className="btn btn-ghost btn-sm project-link"
                >
                  Open project <ArrowRight size={14} />
                </Link>
              </div>
            </section>
          ))}
        </div>
      )}

      <ProjectModal
        open={modalOpen}
        project={editing}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingEdit)}
        title="Edit project?"
        message={
          pendingEdit
            ? `You are about to edit "${pendingEdit.name}". Continue to the edit form?`
            : ''
        }
        confirmLabel="Continue"
        onConfirm={() => {
          if (pendingEdit) {
            setEditing(pendingEdit);
            setPendingEdit(null);
            setModalOpen(true);
          }
        }}
        onCancel={() => setPendingEdit(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete project?"
        message={
          pendingDelete
            ? `Delete "${pendingDelete.name}"? Its tasks will stay, but they will no longer belong to this project. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete project"
        danger
        busy={deleteProject.isPending}
        onConfirm={() => {
          if (pendingDelete) deleteProject.mutate(pendingDelete.id);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
