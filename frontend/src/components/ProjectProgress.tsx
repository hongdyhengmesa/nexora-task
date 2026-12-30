import type { Project } from '../api/types';

export default function ProjectProgress({ project }: { project: Project }) {
  const completed = project.byStatus?.COMPLETED ?? 0;
  const total = (project._count?.tasks ?? 0) - (project.byStatus?.CANCELLED ?? 0);
  const percent = total ? Math.round(completed / total * 100) : 0;
  return (
    <div className="project-progress" title="Based on visible tasks, excluding cancelled tasks">
      <div>
        <span>{total ? `${completed} of ${total} task${total === 1 ? '' : 's'} completed` : 'No tasks to complete'}</span>
        <strong>{percent}%</strong>
      </div>
      <progress aria-label="Project completion" value={completed} max={total || 1} />
    </div>
  );
}
