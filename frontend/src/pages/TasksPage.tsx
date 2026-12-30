import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Calendar as CalendarIcon, LayoutGrid, List, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { CategoriesApi, ProjectsApi, TasksApi, apiError } from '../api';
import TaskBoard from '../components/TaskBoard';
import { useAuth } from '../auth/AuthContext';
import CalendarView from '../components/CalendarView';
import TaskCard from '../components/TaskCard';
import TaskModal from '../components/TaskModal';
import { EmptyState, Spinner } from '../components/ui';
import { PRIORITY_META, PRIORITY_ORDER, STATUS_META, STATUS_ORDER } from '../lib/format';

type View = 'list' | 'board' | 'calendar';

const initialFilters = {
  search: '',
  status: '',
  priority: '',
  categoryId: '',
  scope: 'all',
  overdue: false,
};

export default function TasksPage({ workspaceId }: { workspaceId?: string }) {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = workspaceId ?? searchParams.get('projectId') ?? '';
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const filters = useMemo(() => ({
    search,
    categoryId,
    status: STATUS_ORDER.find((s) => s === searchParams.get('status')) ?? '',
    priority: PRIORITY_ORDER.find((p) => p === searchParams.get('priority')) ?? '',
    scope: ['assigned', 'created'].find((s) => s === searchParams.get('scope')) ?? 'all',
    overdue: searchParams.get('overdue') === 'true',
  }), [search, categoryId, searchParams]);
  const [page, setPage] = useState(1);
  const view: View = searchParams.get('view') === 'calendar' ? 'calendar'
    : searchParams.get('view') === 'list' ? 'list' : 'board';
  function setView(nextView: View) {
    const next = new URLSearchParams(searchParams);
    next.set('view', nextView);
    setSearchParams(next, { replace: true });
  }
  const location = useLocation();
  useEffect(() => {
    if (!location.state?.sidebar) return;
    setPage(1);
    setSearch('');
    setCategoryId('');
  }, [location.key]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const canCreate = user?.role !== 'EMPLOYEE';

  const params = useMemo(
    () => ({
      page: view === 'list' ? page : 1,
      limit: view === 'list' ? 12 : 100,
      search: filters.search || undefined,
      status: filters.status || undefined,
      priority: filters.priority || undefined,
      categoryId: filters.categoryId || undefined,
      projectId: projectId || undefined,
      scope: filters.scope === 'all' ? undefined : filters.scope,
      overdue: filters.overdue || undefined,
      sortBy: 'updatedAt',
      sortOrder: 'desc' as const,
    }),
    [page, view, filters, projectId],
  );

  const { data, isLoading, error } = useQuery({
    queryKey: ['tasks', params, view],
    queryFn: async ({ signal }) => {
      const result = await TasksApi.list(params);
      if (view !== 'list') {
        for (let page = 2; page <= result.meta.totalPages; page++) {
          signal.throwIfAborted();
          const more = await TasksApi.list({ ...params, page });
          result.data.push(...more.data);
        }
        result.data = [...new Map(result.data.map(task => [task.id, task])).values()];
      }
      return result;
    },
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: CategoriesApi.list,
  });
  const { data: projects = [] } = useQuery({
    queryKey: ['projects', 'brief'],
    queryFn: ProjectsApi.brief,
    enabled: !!projectId && !workspaceId,
  });
  const projectFilter = projectId
    ? projects.find((p) => p.id === projectId)
    : undefined;

  const clearProjectFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('projectId');
    setSearchParams(next, { replace: true });
    setPage(1);
  };

  const update = (patch: Partial<typeof initialFilters>) => {
    if (patch.search !== undefined) setSearch(patch.search);
    if (patch.categoryId !== undefined) setCategoryId(patch.categoryId);
    const next = new URLSearchParams(searchParams);
    for (const key of ['scope', 'status', 'priority', 'overdue'] as const) {
      const value = patch[key];
      if (value === undefined) continue;
      if (value === initialFilters[key]) next.delete(key);
      else next.set(key, String(value));
    }
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
    setPage(1);
  };

  const fields = [
    {
      key: 'status', label: 'Status', placeholder: 'All statuses',
      options: STATUS_ORDER.map(id => ({ id, name: STATUS_META[id].label })),
    },
    {
      key: 'priority', label: 'Priority', placeholder: 'All priorities',
      options: PRIORITY_ORDER.map(id => ({ id, name: PRIORITY_META[id].label })),
    },
    {
      key: 'categoryId', label: 'Category', placeholder: 'All categories',
      options: categories,
    },
    {
      key: 'scope', label: 'Assignment', placeholder: 'All visible tasks',
      options: [
        { id: 'assigned', name: 'Assigned to me' },
        ...(canCreate ? [{ id: 'created', name: 'Created by me' }] : []),
      ],
    },
  ] as const;
  const activeFilters = fields
    .filter(({ key }) => filters[key] !== initialFilters[key])
    .map(({ key, label, options }) => ({
      key,
      text: label + ' · ' + (options.find(option => option.id === filters[key])?.name ?? filters[key]),
    }));
  const filterCount = activeFilters.length + Number(filters.overdue);

  return (
    <div>
      {!workspaceId && <div className="page-header">
        <div>
          <h1>{view === 'calendar' ? 'Calendar' : filters.scope === 'assigned' || !canCreate
            ? 'My tasks' : user?.role === 'MANAGER' ? 'Team tasks' : 'All tasks'}</h1>
          <p className="muted">
            {data?.meta.total ?? 0} task{data?.meta.total === 1 ? '' : 's'} in
            view
          </p>
        </div>
        <div className="header-actions">
          <div className="segmented">
            <button
              className={view === 'list' ? 'active' : ''}
              aria-pressed={view === 'list'}
              onClick={() => { setPage(1); setView('list'); }}
              title="List view"
            >
              <List size={16} />
            </button>
            <button
              className={view === 'board' ? 'active' : ''}
              aria-pressed={view === 'board'}
              onClick={() => { setPage(1); setView('board'); }}
              title="Board view"
            >
              <LayoutGrid size={16} />
            </button>
            <button
              className={view === 'calendar' ? 'active' : ''}
              aria-pressed={view === 'calendar'}
              onClick={() => { setPage(1); setView('calendar'); }}
              title="Calendar view"
            >
              <CalendarIcon size={16} />
            </button>
          </div>
          {canCreate && (
            <button className="btn btn-primary" onClick={() => setModalOpen(true)}>
              <Plus size={16} /> New task
            </button>
          )}
        </div>
      </div>}

      <section className="task-filters" aria-label="Search and filter tasks">
        <div className="task-search-row">
          <label className="task-search">
            <Search size={17} />
            <input
              type="search"
              placeholder="Search tasks…"
              aria-label="Search tasks"
              value={filters.search}
              onChange={e => update({ search: e.target.value })}
            />
          </label>
          <button
            className="btn btn-ghost task-filter-toggle"
            aria-expanded={filtersOpen}
            aria-controls="task-filter-options"
            onClick={() => setFiltersOpen(open => !open)}
          >
            <SlidersHorizontal size={16} /> Filters
            {filterCount > 0 && <span>{filterCount}</span>}
          </button>
        </div>
        <div id="task-filter-options" hidden={!filtersOpen}>
          <div className="task-filter-fields">
            {fields.map(({ key, label, placeholder, options }) => (
              <label key={key}>
                {label}
                <select
                  aria-label={label}
                  value={filters[key]}
                  onChange={e => update({ [key]: e.target.value })}
                >
                  <option value={initialFilters[key]}>{placeholder}</option>
                  {options.map(option => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                </select>
              </label>
            ))}
            <label className="check-inline">
              <input
                type="checkbox"
                checked={filters.overdue}
                onChange={e => update({ overdue: e.target.checked })}
              />
              Overdue only
            </label>
          </div>
        </div>
        {(filterCount > 0 || (filtersOpen && filters.search)) && (
          <div className="task-filter-tags">
            {activeFilters.map(({ key, text }) => (
              <button key={key} aria-label={`Remove ${text}`}
                onClick={() => update({ [key]: initialFilters[key] })}>
                <span>{text}</span><X size={14} />
              </button>
            ))}
            {filters.overdue && (
              <button aria-label="Remove overdue filter" onClick={() => update({ overdue: false })}>
                Overdue only <X size={14} />
              </button>
            )}
            <button className="task-reset" onClick={() => update(initialFilters)}>Reset</button>
          </div>
        )}
      </section>

      {!workspaceId && projectId && (
        <div className="filter-chip">
          <span>
            Showing tasks for{' '}
            <strong>{projectFilter?.name ?? 'this project'}</strong>
          </span>
          <button
            className="btn-icon"
            onClick={clearProjectFilter}
            aria-label="Clear project filter"
            title="Clear project filter"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="full-center">
          <Spinner />
        </div>
      ) : error || !data ? (
        <div className="alert alert-error" role="alert">{apiError(error, 'Could not load tasks')}</div>
      ) : view === 'board' ? (
        <TaskBoard tasks={data.data} />
      ) : data.data.length === 0 ? (
        <EmptyState title="No tasks match these filters">
          Try clearing the filters or create a new task.
        </EmptyState>
      ) : view === 'list' ? (
        <>
          <div className="task-grid">
            {data.data.map((t) => (
              <TaskCard key={t.id} task={t} />
            ))}
          </div>
          <div className="pagination">
            <button
              className="btn btn-ghost btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </button>
            <span className="muted">
              Page {data.meta.page} of {Math.max(1, data.meta.totalPages)}
            </span>
            <button
              className="btn btn-ghost btn-sm"
              disabled={page >= data.meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </>
      ) : (
        <CalendarView tasks={data.data} />
      )}

      {!workspaceId && <TaskModal
        open={modalOpen}
        defaultProjectId={projectId || undefined}
        onClose={() => setModalOpen(false)}
      />}
    </div>
  );
}
