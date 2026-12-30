import { Link } from 'react-router-dom';
import { LifeBuoy, MessageCircle, ChevronRight } from 'lucide-react';
import { useInbox } from '../lib/useInbox';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, Spinner } from '../components/ui';

export default function MessagesPage() {
  const { user } = useAuth();
  const { data, isLoading } = useInbox();
  if (isLoading) return <Spinner />;
  if (!data) return <p role="alert">Could not load messages.</p>;
  const chats = [...data.chats].sort((a, b) => b.unread - a.unread);
  const titles = new Map(chats.map(c => [c.id, c.title]));
  return <>
    <header className="page-header">
      <div><h1>Messages</h1><p className="muted">Open a task chat at the first unread message.</p></div>
    </header>
    {!!data.requests.length && <section className="card inbox-section">
      <div className="card-header"><h2>Open help requests</h2></div>
      {data.requests.map(r => (
        <Link key={r.id} className="inbox-row" to={`/tasks/${r.taskId}#message-${r.id}`}>
          <LifeBuoy size={19} />
          <div><strong>{titles.get(r.taskId)}</strong>
            <p className="small muted">{r.helper.id === user?.id
              ? r.author.fullName + ' needs your help' : 'You asked ' + r.helper.fullName + ' for help'}</p>
          </div>
          <ChevronRight size={16} />
        </Link>
      ))}
    </section>}
    {chats.length ? <section className="card inbox-section">
      <div className="card-header"><h2>Task chats</h2></div>
      {chats.map(c => (
        <Link key={c.id} className="inbox-row" to={`/tasks/${c.id}#message-${c.first ?? 'latest'}`}>
          <MessageCircle size={18} /><div>{c.title}</div>
          {c.unread > 0 && <span className="unread-count">{c.unread} unread</span>}
          <ChevronRight size={16} />
        </Link>
      ))}
    </section> : <EmptyState title="No conversations yet">Send a message from a task to start a chat.</EmptyState>}
  </>;
}
