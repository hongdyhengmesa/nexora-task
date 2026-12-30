import { ProjectRequests, useProjectRequests } from './ProjectRequests';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { NotificationsApi } from '../api';
import type { Notification } from '../api/types';
import { timeAgo } from '../lib/format';

export default function NotificationBell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const { data: unread = 0 } = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: NotificationsApi.unreadCount,
    refetchInterval: 60_000,
  });

  const { data: items = [] } = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => NotificationsApi.list({ limit: 20 }),
    enabled: open,
  });

  const { data: invitations = [] } = useProjectRequests();
  const total = unread + invitations.length;
  const markRead = useMutation({
    mutationFn: (id: string) => NotificationsApi.markRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAll = useMutation({
    mutationFn: () => NotificationsApi.markAllRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const openItem = (item: Notification) => {
    if (!item.readAt) markRead.mutate(item.id);
    setOpen(false);
    if (item.task) {
      const target = item.type === 'COMMENTED' ? '#message-' + (item.payload?.commentId ?? 'latest') : '';
      navigate(`/tasks/${item.task.id}${target}`);
    }
  };

  return (
    <div className="notif" ref={ref}>
      <button
        className="btn-icon notif-btn"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications${total ? `, ${total} unread` : ''}`}
      >
        <Bell size={19} />
        {total > 0 && (
          <span className="notif-badge">{total > 9 ? '9+' : total}</span>
        )}
      </button>

      {open && (
        <div className="notif-panel">
          <div className="notif-head">
            <h2>Notifications</h2>
            {unread > 0 && (
              <button
                className="btn-icon"
                title="Mark all as read"
                onClick={() => markAll.mutate()}
                disabled={markAll.isPending}
              >
                <CheckCheck size={17} />
              </button>
            )}
          </div>
          <div className="notif-list">
            <ProjectRequests items={invitations} onDecision={() => setOpen(false)} />
            {!invitations.length && items.length === 0 ? (
              <div className="notif-empty">You're all caught up.</div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  className={`notif-item${item.readAt ? '' : ' unread'}`}
                  onClick={() => openItem(item)}
                >
                  <span className="notif-dot" />
                  <span className="notif-body">
                    <span className="notif-message">{item.message}</span>
                    <span className="notif-time">
                      {timeAgo(item.createdAt)}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}