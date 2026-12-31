import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_BASE, TOKEN_KEY } from '../api';

// Use fetch so the session token stays in the Authorization header. The
// stream carries single-line refresh signals, never message text.
export function useLiveUpdates(taskId?: string) {
  const client = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const base = API_BASE;
    const query = taskId ? '?' + new URLSearchParams({ taskId }) : '';
    let retry: number;
    let delay = 1000;
    let watchdog: number;
    const refresh = (key: string[]) => void client.invalidateQueries({ queryKey: key });

    const expiry = new Map<string, number>();
    function updateTyping(id: string, name?: string) {
      window.clearTimeout(expiry.get(id));
      expiry.delete(id);
      client.setQueryData<Record<string, string>>(['typing', taskId], old => {
        const next = { ...old };
        if (name) next[id] = name;
        else delete next[id];
        return next;
      });
      if (name) expiry.set(id, window.setTimeout(() => updateTyping(id), 4500));
    }

    function receive(event: string) {
      if (event === 'projects') {
        for (const key of ['projects', 'project-invitations', 'tasks', 'task', 'stats', 'inbox']) refresh([key]);
        return;
      }
      if (taskId && event.startsWith('typing:')) {
        const { id, name, state } = JSON.parse(event.slice(7));
        updateTyping(id, state === 'start' ? name : undefined);
        return;
      }
      if (['inbox', 'ready', 'ASSIGNED', 'EDIT_GRANTED'].includes(event)) refresh(['inbox']);
      if (event === 'inbox') return;
      if (event === 'ping') return;
      if (event === 'ready') {
        setConnected(true);
        delay = 1000;
      }
      if (taskId && (event === 'chat' || event === 'ready')) refresh(['task', taskId]);
      if (taskId && (event === 'receipts' || event === 'ready')) refresh(['receipts', taskId]);
      if (event === 'receipts') return;
      if (event !== 'chat') refresh(['notifications']);
      if (event === 'ASSIGNED' || event === 'STATUS_CHANGED' || event === 'ready') {
        refresh(['tasks']);
        refresh(['projects', 'summary']);
        refresh(['stats']);
      }
    }

    async function listen() {
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token || signal.aborted) return;
      const attempt = new AbortController();
      const stop = () => attempt.abort();
      signal.addEventListener('abort', stop);
      try {
        watchdog = window.setTimeout(stop, 45000);
        const response = await fetch(base + '/notifications/stream' + query, {
          headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' },
          signal: attempt.signal,
        });
        if (response.status === 401 && !signal.aborted && localStorage.getItem(TOKEN_KEY) === token) {
          localStorage.removeItem(TOKEN_KEY);
          window.location.replace('/login');
          return;
        }
        if (!response.ok || !response.body) throw new Error('Stream unavailable');
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        while (!signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          window.clearTimeout(watchdog);
          watchdog = window.setTimeout(stop, 45000);
          const lines = (buffer + value).split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (line.startsWith('data:')) receive(line.slice(5).trim());
          }
        }
      } catch {
        // Reconnect after network interruptions and catch up on "ready".
      } finally {
        signal.removeEventListener('abort', stop);
        window.clearTimeout(watchdog);
        if (!signal.aborted) {
          setConnected(false);
          retry = window.setTimeout(listen, delay);
          delay = Math.min(15000, delay * 2);
        }
      }
    }

    setConnected(false);
    void listen();
    return () => {
      expiry.forEach(timer => window.clearTimeout(timer));
      if (taskId) client.removeQueries({ queryKey: ['typing', taskId] });
      controller.abort();
      window.clearTimeout(retry);
    };
  }, [client, taskId]);
  return connected;
}
