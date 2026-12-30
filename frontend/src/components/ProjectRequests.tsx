import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ProjectsApi, apiError } from '../api';
import type { ProjectInvitation } from '../api/types';

export function useProjectRequests() {
  return useQuery({
    queryKey: ['project-invitations'],
    queryFn: ProjectsApi.invitations,
    refetchInterval: 30000,
  });
}

export function ProjectRequests({ items, onDecision }: { items: ProjectInvitation[]; onDecision?: () => void }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const respond = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'accept' | 'decline' }) =>
      ProjectsApi.respond(id, decision),
    onSuccess: ({ accepted, projectId }) => {
      for (const key of ['projects', 'tasks', 'task', 'stats', 'inbox']) {
        void client.invalidateQueries({ queryKey: [key] });
      }
      onDecision?.();
      if (accepted) navigate(`/projects/${projectId}`);
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['project-invitations'] }),
  });
  return <>
    {items.map(item => (
      <div key={item.id} className="project-request">
        <p><strong>{item.invitedBy.fullName}</strong> invited you to join <strong>{item.project.name}</strong> as a {item.projectRole.toLowerCase()}.</p>
        <div className="request-actions">
          <button className="btn btn-primary btn-sm" disabled={respond.isPending}
            onClick={() => respond.mutate({ id: item.id, decision: 'accept' })}>Accept</button>
          <button className="btn btn-ghost btn-sm" disabled={respond.isPending}
            onClick={() => respond.mutate({ id: item.id, decision: 'decline' })}>Decline</button>
        </div>
      </div>
    ))}
    {respond.isError && <p role="alert" className="alert alert-error">{apiError(respond.error)}</p>}
  </>;
}
