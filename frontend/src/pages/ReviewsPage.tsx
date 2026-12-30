import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TasksApi } from '../api';
import TaskCard from '../components/TaskCard';
import { EmptyState, Spinner } from '../components/ui';

export default function ReviewsPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ['tasks', 'review', page],
    queryFn: () => TasksApi.list({ scope: 'review', page, limit: 12, sortBy: 'updatedAt', sortOrder: 'asc' }),
    refetchInterval: 30000,
  });
  return (
    <>
      <header className="page-header">
        <div>
          <h1>Pending reviews {data && <span className="muted">({data.meta.total})</span>}</h1>
          <p className="muted">Open a submission to check the work, approve it or request changes.</p>
        </div>
      </header>
      {isLoading ? <Spinner /> : !data ? (
        <p className="alert alert-error" role="alert">Could not load reviews.</p>
      ) : data.data.length ? (
        <div className="task-grid">{data.data.map(task => <TaskCard key={task.id} task={task} />)}</div>
      ) : <EmptyState title={page === 1 ? 'No submissions waiting for review' : 'No more submissions'} />}
      {data && (page > 1 || data.meta.totalPages > 1) && (
        <div className="pagination">
          <button className="btn btn-ghost btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page}</span>
          <button className="btn btn-ghost btn-sm" disabled={page >= data.meta.totalPages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </>
  );
}
