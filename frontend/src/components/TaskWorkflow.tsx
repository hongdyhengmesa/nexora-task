import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Undo2 } from 'lucide-react';
import { TasksApi, apiError } from '../api';
import type { Task, TaskStatus } from '../api/types';

const labels: Record<TaskStatus, string> = {
  IN_PROGRESS: 'Start work', IN_REVIEW: 'Submit for review', COMPLETED: 'Approve',
  TODO: 'Reset to To do', BLOCKED: 'Mark blocked', CANCELLED: 'Cancel task',
};

export default function TaskWorkflow({ task }: { task: Task }) {
  const client = useQueryClient();
  const [returning, setReturning] = useState(false);
  const [feedback, setFeedback] = useState('');
  const actions = task.permissions?.allowedStatuses ?? [];
  const reviewing = task.status === 'IN_REVIEW';
  const closed = task.status === 'COMPLETED' || task.status === 'CANCELLED';
  const change = useMutation({
    mutationFn: (status: TaskStatus) => TasksApi.setStatus(task.id, status,
      reviewing && status === 'IN_PROGRESS' ? feedback.trim() : undefined),
    onSuccess: updated => {
      client.setQueryData(['task', task.id], updated);
      void client.invalidateQueries({ queryKey: ['projects', 'summary'] });
      void client.invalidateQueries({ queryKey: ['tasks'] });
      void client.invalidateQueries({ queryKey: ['stats'] });
    },
    onError: () => void client.invalidateQueries({ queryKey: ['task', task.id] }),
  });

  if (!actions.length && !reviewing) return null;
  return (
    <section className="workflow" aria-label="Task workflow">
      <div className="status-bar">
        {reviewing ? (
          <>
            <strong>{actions.length ? 'Ready for review' : 'Awaiting review'}</strong>
            {actions.length ? (
              <>
                <button className="btn btn-primary btn-sm" disabled={change.isPending || returning}
                  onClick={() => change.mutate('COMPLETED')}><Check size={15} /> Approve</button>
                <button className="btn btn-ghost btn-sm" disabled={change.isPending}
                  onClick={() => setReturning(!returning)} aria-expanded={returning}>
                  <Undo2 size={15} /> Request changes
                </button>
              </>
            ) : <span className="muted">You can still share details in task chat.</span>}
          </>
        ) : actions.map(status => (
          <button key={status} disabled={change.isPending} onClick={() => change.mutate(status)}
            className={status === 'IN_REVIEW' || status === 'IN_PROGRESS' ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'}>
            {closed ? 'Reopen task' : task.status === 'BLOCKED' && status === 'IN_PROGRESS'
              ? 'Resume work' : labels[status]}
          </button>
        ))}
      </div>
      {returning && (
        <form className="card card-body review-feedback" onSubmit={e => {
          e.preventDefault();
          if (feedback.trim() && !change.isPending) change.mutate('IN_PROGRESS');
        }}>
          <div className="field">
            <label htmlFor="review-feedback">What needs to change? Your feedback will appear in task chat.</label>
            <textarea id="review-feedback" rows={3} autoFocus required maxLength={2000}
              value={feedback} onChange={e => setFeedback(e.target.value)} />
          </div>
          <button className="btn btn-primary btn-sm" disabled={change.isPending || !feedback.trim()}>Send back for changes</button>
        </form>
      )}
      {change.isError && <div className="alert alert-error" role="alert">{apiError(change.error, 'Could not change task status')}</div>}
    </section>
  );
}
