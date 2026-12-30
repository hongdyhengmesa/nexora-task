import { useQuery } from '@tanstack/react-query';
import { TasksApi } from '../api';

export function useInbox(poll = false) {
  return useQuery({
    queryKey: ['inbox'],
    queryFn: TasksApi.inbox,
    refetchInterval: poll ? 30000 : false,
  });
}
