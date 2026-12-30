import { useEffect, useRef, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TasksApi, type ChatReader } from '../api';
import type { Task } from '../api/types';

export type Receipt = {
  person: ChatReader;
  deliveredAt: string;
  seenAt: string | null;
};

function byMessage(readers: ChatReader[]) {
  const result = new Map<string, Receipt[]>();
  for (const person of readers) {
    for (const receipt of person.chatReceipts) {
      const people = result.get(receipt.commentId) ?? [];
      people.push({ person, ...receipt });
      result.set(receipt.commentId, people);
    }
  }
  return result;
}

export function useReceipts(task: Task, userId: string | undefined, list: RefObject<HTMLDivElement>, connected: boolean) {
  const sent = useRef({ delivered: new Set<string>(), seen: new Set<string>() });
  const { id, comments } = task;

  useEffect(() => {
    if (!userId || !list.current || !comments?.length) return;
    const viewport = list.current;
    const bubbles = Array.from(viewport.querySelectorAll<HTMLElement>('[data-incoming]'));
    if (!bubbles.length) return;
    let disposed = false;
    const timers = new Set<number>();
    const acknowledged = sent.current;

    async function record(ids: string[], status: 'delivered' | 'seen') {
      const pending = ids.filter(key => !acknowledged[status].has(key));
      for (let i = 0; i < pending.length && !disposed; i += 100) {
        const batch = pending.slice(i, i + 100);
        try {
          await TasksApi.acknowledge(id, batch, status);
          batch.forEach(key => {
            acknowledged.delivered.add(key);
            if (status === 'seen') acknowledged.seen.add(key);
          });
        } catch {
          if (!disposed) {
            const retry = window.setTimeout(() => {
              timers.delete(retry);
              void record(pending.slice(i), status);
            }, 10000);
            timers.add(retry);
          }
          return;
        }
      }
    }

    void record(bubbles.map(el => el.dataset.incoming!), 'delivered');

    // The viewport observer also clips messages inside the scrolling chat.
    const visible = new Set<HTMLElement>();
    let dwell: number;
    function schedule() {
      window.clearTimeout(dwell);
      if (document.hidden || !document.hasFocus()) return;
      dwell = window.setTimeout(() => {
        if (document.hidden || !document.hasFocus() || document.querySelector('dialog[open], .modal-backdrop')) return;
        const ids: string[] = [];
        const bounds = viewport.getBoundingClientRect();
        for (const el of visible) {
          if (acknowledged.seen.has(el.dataset.incoming!)) continue;
          // Scrolling can move a bubble without crossing an observer threshold.
          const rect = el.getBoundingClientRect();
          const top = Math.max(0, bounds.top, rect.top);
          const bottom = Math.min(window.innerHeight, bounds.bottom, rect.bottom);
          if (bottom - top < Math.min(24, rect.height / 2)) continue;
          const hit = document.elementFromPoint(rect.x + rect.width / 2, (top + bottom) / 2);
          if (el.contains(hit)) ids.push(el.dataset.incoming!);
        }
        void record(ids, 'seen');
      }, 500);
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        if (entry.isIntersecting) visible.add(el);
        else visible.delete(el);
      }
      schedule();
    }, { threshold: [0, 0.05, 0.25, 0.5, 1] });
    bubbles.forEach(el => observer.observe(el));
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('focus', schedule);
    window.addEventListener('blur', schedule);
    document.addEventListener('focusin', schedule);
    return () => {
      disposed = true;
      timers.forEach(timer => window.clearTimeout(timer));
      window.clearTimeout(dwell);
      observer.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('focus', schedule);
      window.removeEventListener('blur', schedule);
      document.removeEventListener('focusin', schedule);
    };
  }, [id, comments, userId, list]);

  return useQuery({
    queryKey: ['receipts', id, userId],
    queryFn: () => TasksApi.receipts(id),
    select: byMessage,
    enabled: !!userId && comments?.some(m => m.author.id === userId) === true,
    staleTime: 0,
    refetchInterval: connected ? false : 10000,
  });
}
