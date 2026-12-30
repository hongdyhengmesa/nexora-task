import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, MessageCircle, Paperclip, Reply, Send, X } from 'lucide-react';
import { TasksApi, apiError } from '../api';
import type { Comment, Task } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { formatDateTime } from '../lib/format';
import { ChatAttachment, SelectedFile } from './ChatAttachment';
import { Avatar } from './ui';
import { useReceipts } from '../lib/useReceipts';
import { ReceiptButton, ReceiptDialog } from './MessageReceipt';
import { ChatTools, MessageExtras, ReactionPicker, useChatTools, useMessageActions, useTyping } from './ChatTools';
import './task-chat.css';

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function groupTogether(first?: Comment, next?: Comment) {
  if (!first || !next || first.author.id !== next.author.id || next.replyToId) return false;
  const start = new Date(first.createdAt);
  const end = new Date(next.createdAt);
  return end.getTime() - start.getTime() < 300000 && start.toDateString() === end.toDateString();
}

function excerpt(message: Comment) {
  return message.body || message.file?.fileName || 'Attachment';
}

export default function TaskChat({ task, connected }: { task: Task; connected: boolean }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const tools = useChatTools(task.id);
  const typing = useTyping(task.id);
  const actions = useMessageActions(task.id);
  const location = useLocation();
  const [body, setBody] = useState('');
  const [reply, setReply] = useState<Comment | null>(null);
  const [file, setFile] = useState<File>();
  const [fileError, setFileError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const [unseen, setUnseen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [details, setDetails] = useState<string>();
  const receipts = useReceipts(task, user?.id, list, connected);
  const follow = useRef(true);
  const opened = useRef<string>();
  const readOnly = task.permissions?.canComment === false;
  const messages = task.comments ?? [];
  const byId = new Map(messages.map(m => [m.id, m]));
  const last = messages.at(-1);
  const personal = task.assignments.filter(a =>
    a.user?.id === user?.id || (a.department && a.department.id === user?.departmentId));
  const assigners = [...new Set((personal.length ? personal : task.assignments)
    .map(a => a.assignedBy?.fullName).filter(Boolean))];

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [body]);

  function latest() {
    follow.current = true;
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    setUnseen(false);
  }

  function reveal(id: string) {
    const row = document.getElementById('message-' + id);
    if (!row) return;
    const viewport = list.current;
    if (viewport) {
      const offset = row.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      viewport.scrollTop += offset - Math.max(0, (viewport.clientHeight - row.offsetHeight) / 2);
      const bounds = viewport.getBoundingClientRect();
      if (bounds.top < 65 || bounds.bottom > window.innerHeight) {
        viewport.scrollIntoView({ block: 'center' });
      }
    }
    row.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (location.hash.startsWith('#message-') && opened.current !== location.key) {
      const target = location.hash.slice('#message-'.length);
      if (target !== 'latest' && !byId.has(target)) {
        latest();
        return;
      }
      opened.current = location.key;
      if (target === 'latest') {
        latest();
        list.current?.scrollIntoView({ block: 'center' });
      } else reveal(target);
      return;
    }
    if (follow.current || last?.author.id === user?.id) latest();
    else setUnseen(true);
  }, [last?.id, location.key, location.hash]);

  const send = useMutation({
    mutationFn: () => {
      typing.stop();
      return TasksApi.addComment(task.id, body.trim(), reply?.id, file,
        tools.mentions.map(p => p.id).join(',') || undefined, tools.helper?.id);
    },
    onSuccess: message => {
      tools.clear();
      void client.invalidateQueries({ queryKey: ['inbox'] });
      setFile(undefined);
      setFileError('');
      setBody('');
      setReply(null);
      client.setQueryData<Task>(['task', task.id], current => {
        if (!current || current.comments?.some(m => m.id === message.id)) return current;
        return { ...current, comments: [...(current.comments ?? []), message] };
      });
      void client.invalidateQueries({ queryKey: ['task', task.id] });
      void client.invalidateQueries({ queryKey: ['tasks'] });
      input.current?.focus({ preventScroll: true });
    },
  });

  function chooseFile(selected?: File) {
    if (send.isPending) return;
    send.reset();
    setFileError('');
    setFile(undefined);
    if (!selected) return;
    if (!selected.size || selected.size > 10 * 1024 * 1024) {
      setFileError('Choose a non-empty file up to 10 MB.');
      return;
    }
    setFile(selected);
    input.current?.focus();
  }

  const canSend = !send.isPending && (!!body.trim() || (!!file && !tools.helper));

  return (
    <section className="card task-chat" id="task-chat" aria-label="Task chat">
      <header className="card-header">
        <span className="chat-symbol"><MessageCircle size={19} /></span>
        <div className="chat-heading">
          <h2>Task chat <span>{messages.length}</span></h2>
          <p className="chat-info">
            {assigners.length ? 'Assigned by ' + assigners.join(', ') : 'Created by ' + task.createdBy.fullName}
          </p>
        </div>
        <span className={connected ? 'chat-state live' : 'chat-state'}>
          {connected ? 'Live' : 'Connecting…'}
        </span>
      </header>
      <div className="chat-content">
        <div className="comment-list" ref={list} role="log" aria-label="Messages" aria-live="polite"
          onScroll={e => {
            const el = e.currentTarget;
            follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 40;
            if (follow.current) setUnseen(false);
          }}>
          {!messages.length && (
            <p className="chat-empty">Ask a question or share an update with the team.</p>
          )}
          {messages.map((message, index) => {
            const parent = message.replyToId && byId.get(message.replyToId);
            const own = message.author.id === user?.id;
            const previous = messages[index - 1];
            const grouped = groupTogether(previous, message);
            const showAvatar = !own && !groupTogether(message, messages[index + 1]);
            const date = new Date(message.createdAt);
            const newDay = !previous || date.toDateString() !== new Date(previous.createdAt).toDateString();
            const author = own ? 'You' : message.author.fullName;
            return (
              <Fragment key={message.id}>
                {newDay && <div className="chat-day">
                  {date.toDateString() === new Date().toDateString() ? 'Today' : calendar.format(date)}
                </div>}
                <article tabIndex={-1} id={'message-' + message.id}
                  aria-label={author + ', ' + formatDateTime(message.createdAt)}
                  className={`comment${own ? ' own' : ''}${grouped ? ' grouped' : ''}`}>
                  {!own && <div className="chat-avatar">
                    {showAvatar && <Avatar name={author} src={message.author.avatarUrl} size={28} />}
                  </div>}
                  <div className="comment-body">
                    {!grouped && (
                      <div className="chat-meta">
                        {parent ? (
                          <span><Reply size={12} /> {author} replied to {parent.author.id === user?.id
                            ? (own ? 'yourself' : 'you') : parent.author.fullName}</span>
                        ) : !own && <strong>{author}</strong>}
                        <time dateTime={message.createdAt}>{clock.format(date)}</time>
                      </div>
                    )}
                    {parent && (
                      <button className="chat-quote" onClick={() => reveal(parent.id)}
                        title="Jump to original message">
                        {excerpt(parent)}
                      </button>
                    )}
                    <div className="chat-bubble" data-incoming={own ? undefined : message.id} title={formatDateTime(message.createdAt)}>
                      {!!message.mentions?.length && <div className="chat-tags">
                        {message.mentions.map(p => <strong key={p.id}>@{p.fullName}</strong>)}
                      </div>}
                      {message.body && <p dir="auto">{message.body}</p>}
                      {message.file && (
                        <ChatAttachment taskId={task.id} commentId={message.id} file={message.file} />
                      )}
                    </div>
                    <MessageExtras readOnly={readOnly} message={message} userId={user?.id} manage={task.permissions?.canAssign} actions={actions} />
                    {own && <ReceiptButton people={receipts.data?.get(message.id) ?? []}
                      compact={groupTogether(message, messages[index + 1])}
                      onClick={() => setDetails(message.id)} />}
                  </div>
                  {!readOnly && <div className="chat-actions">
                    <button className="chat-reply" aria-label={own ? 'Reply to your message' : 'Reply to ' + author} title="Reply"
                      disabled={send.isPending} onClick={() => {
                        setReply(message);
                        input.current?.focus();
                      }}>
                      <Reply size={17} />
                    </button>
                    <ReactionPicker message={message} userId={user?.id} actions={actions} />
                  </div>}
                </article>
              </Fragment>
            );
          })}
        </div>
        {unseen && <button className="btn btn-ghost btn-sm chat-new" onClick={latest}><ArrowDown size={14} /> New messages</button>}
      </div>
      {readOnly ? <p className="chat-help">You have read-only access to this project.</p> : <div className="chat-composer">
        {reply && (
          <div className="chat-respond">
            <Reply size={17} />
            <div role="status">
              <strong>Replying to {reply.author.id === user?.id ? 'yourself' : reply.author.fullName}</strong>
              <span>{excerpt(reply)}</span>
            </div>
            <button className="btn-icon" disabled={send.isPending} aria-label="Cancel reply" onClick={() => {
              setReply(null);
              input.current?.focus();
            }}><X size={16} /></button>
          </div>
        )}
        {file && <SelectedFile file={file} busy={send.isPending} onRemove={() => chooseFile()} />}
        {fileError && <p role="alert" className="alert alert-error">{fileError}</p>}
        {send.isError && <p role="alert" className="alert alert-error">{apiError(send.error, 'Could not send message')}</p>}
        <ChatTools tools={tools} busy={send.isPending} focus={() => input.current?.focus()} />
        <form className="comment-form" onSubmit={e => {
          e.preventDefault();
          if (canSend) send.mutate();
        }}>
          <input hidden ref={picker} type="file" aria-label="Chat file" disabled={send.isPending}
            onChange={e => {
              const selected = e.target.files?.[0];
              if (selected) chooseFile(selected);
              e.target.value = '';
            }} />
          <button type="button" className="btn-icon chat-attach" disabled={send.isPending}
            onClick={() => picker.current?.click()} title="Attach a file up to 10 MB" aria-label="Attach file">
            <Paperclip size={17} />
          </button>
          <textarea id="chat-message" aria-label="Message" ref={input} rows={1} maxLength={4000} dir="auto"
            title="Paste a screenshot or use Shift + Enter for a new line"
            placeholder={tools.helper ? 'Describe what you need help with…' : reply ? 'Write a reply…' : 'Message the team…'}
            readOnly={send.isPending} value={body} onBlur={typing.stop}
            onChange={e => {
              const { value, selectionStart } = e.currentTarget;
              if ((e.nativeEvent as InputEvent).data === '@' && tools.mentions.length < 10 &&
                /(^|\s)@$/.test(value.slice(0, selectionStart))) {
                setBody(value.slice(0, selectionStart - 1) + value.slice(selectionStart));
                tools.open('mention');
                return;
              }
              setBody(value);
              if (value.trim()) typing.start();
              else typing.stop();
            }}
            onPaste={e => {
              const pasted = e.clipboardData.files[0];
              if (pasted) {
                e.preventDefault();
                chooseFile(pasted);
              }
            }}
            onKeyDown={e => {
              if (e.key === 'Escape' && reply && !send.isPending) setReply(null);
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !e.repeat) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }} />
          <button className="btn btn-primary chat-send" disabled={!canSend}
            aria-label={send.isPending ? 'Sending' : 'Send'} title="Send">
            {send.isPending ? <span className="spinner" /> : <Send size={17} />}
          </button>
        </form>
        <p className="chat-help" role="status">{typing.label || 'Visible to everyone with task access.'}</p>
      </div>}
      {details && <ReceiptDialog people={receipts.data?.get(details) ?? []}
        loading={receipts.isPending} failed={receipts.isError} onClose={() => setDetails(undefined)} />}
    </section>
  );
}
