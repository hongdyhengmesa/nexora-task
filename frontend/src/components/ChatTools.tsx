import { useEffect, useRef, useState } from 'react';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AtSign, LifeBuoy, SmilePlus, X } from 'lucide-react';
import { TasksApi, apiError } from '../api';
import type { Comment, Participant } from '../api/types';
import { Avatar } from './ui';

export function useChatTools(taskId: string) {
  const [picker, setPicker] = useState<'mention' | 'help'>();
  const [mentions, setMentions] = useState<Participant[]>([]);
  const [helper, setHelper] = useState<Participant>();
  const [search, setSearch] = useState('');
  const people = useQuery({
    queryKey: ['participants', taskId],
    queryFn: () => TasksApi.participants(taskId),
    enabled: !!picker,
    staleTime: 0,
  });
  function open(mode?: 'mention' | 'help') {
    setSearch('');
    setPicker(mode);
  }
  function clear() {
    setMentions([]);
    setHelper(undefined);
    open();
  }
  return { picker, open, clear, people, mentions, setMentions, helper, setHelper, search, setSearch };
}

export function ChatTools({ tools, focus, busy }: {
  tools: ReturnType<typeof useChatTools>; focus: () => void; busy: boolean;
}) {
  const { picker, open, people, mentions, setMentions, helper, setHelper, search, setSearch } = tools;
  const help = picker === 'help';
  const options = people.data?.filter(p =>
    (help ? p.canHelp : !mentions.some(m => m.id === p.id)) &&
    p.fullName.toLowerCase().includes(search.toLowerCase().trim()));
  function close() {
    open();
    focus();
  }
  return <div className="chat-tools">
    {picker && <div className="chat-people" onKeyDown={e => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
        e.currentTarget.querySelector<HTMLButtonElement>('.chat-person')?.click();
      }
    }}>
      <div className="chat-search">
        <input autoFocus value={search} onChange={e => setSearch(e.target.value)}
          aria-label={help ? 'Choose a manager' : 'Find a teammate'}
          placeholder={help ? 'Choose a manager or admin' : 'Find a teammate'} />
        <button className="btn-icon" aria-label="Close picker" onClick={close}><X size={16} /></button>
      </div>
      {people.isLoading ? <p>Loading…</p> : people.isError ? <p>Could not load participants.</p>
        : !options?.length ? <p>{search ? 'No matching people.' : help
          ? 'No manager or admin available on this task.' : 'No other participants available.'}</p>
        : options.map(p => <button className="chat-person" key={p.id} onClick={() => {
          if (help) setHelper(p);
          else setMentions([...mentions, p]);
          close();
        }}>
          <Avatar name={p.fullName} size={24} />{p.fullName}<small>{p.role.toLowerCase()}</small>
        </button>)}
    </div>}
    <button disabled={busy || mentions.length >= 10} onClick={() => open(picker === 'mention' ? undefined : 'mention')}>
      <AtSign size={14} /> Mention
    </button>
    <button disabled={busy} onClick={() => open(help ? undefined : 'help')}>
      <LifeBuoy size={14} /> Request help
    </button>
    {helper && <button disabled={busy} className="chat-chip" onClick={() => setHelper(undefined)}>
      Help from {helper.fullName} <X size={13} />
    </button>}
    {mentions.map(p => <button disabled={busy} key={p.id} className="chat-chip"
      onClick={() => setMentions(mentions.filter(m => m.id !== p.id))}>
      @{p.fullName} <X size={13} />
    </button>)}
  </div>;
}

export function useTyping(taskId: string) {
  const last = useRef(0);
  const timeout = useRef<number>();
  const { data } = useQuery<Record<string, string>>({ queryKey: ['typing', taskId], queryFn: skipToken });
  function stop() {
    window.clearTimeout(timeout.current);
    if (!last.current) return;
    last.current = 0;
    void TasksApi.typing(taskId, 'stop').catch(() => {});
  }
  function start() {
    if (Date.now() - last.current > 2000) {
      last.current = Date.now();
      void TasksApi.typing(taskId, 'start').catch(() => {});
    }
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(stop, 2200);
  }
  useEffect(() => stop, [taskId]);
  const names = Object.values(data ?? {});
  const label = names.length === 1 ? names[0] + ' is typing…'
    : names.length === 2 ? names.join(' and ') + ' are typing…'
    : names.length ? names.length + ' people are typing…' : '';
  return { start, stop, label };
}

export function useMessageActions(taskId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, emoji }: { id: string; emoji?: string }) =>
      emoji === undefined ? TasksApi.resolveHelp(taskId, id) : TasksApi.react(taskId, id, emoji),
    onSuccess: (_, { emoji }) => {
      void client.invalidateQueries({ queryKey: ['task', taskId] });
      if (emoji === undefined) void client.invalidateQueries({ queryKey: ['inbox'] });
    },
  });
}

type Actions = ReturnType<typeof useMessageActions>;
export function ReactionPicker({ message, userId, actions }: {
  message: Comment; userId?: string; actions: Actions;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const mine = message.reactions?.find(r => r.user.id === userId)?.emoji;
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  return <>
    <button className="chat-reply chat-react" aria-label="React to message" title="React"
      onClick={() => { actions.reset(); setOpen(true); }}><SmilePlus size={17} /></button>
    {open && <dialog ref={dialog} className="receipt-dialog reaction-dialog" aria-label="React to message"
      onClose={() => setOpen(false)} onClick={e => {
        if (e.target === e.currentTarget) dialog.current?.close();
      }}>
      <div className="modal-body">
        <div className="reaction-header">React to message
          <button className="btn-icon" aria-label="Close" onClick={() => dialog.current?.close()}><X size={16} /></button>
        </div>
        <div className="reaction-options">
          {['👍', '❤️', '😂', '😮', '🎉', '🙏'].map(emoji =>
            <button key={emoji} disabled={actions.isPending} aria-pressed={mine === emoji}
              title={mine === emoji ? 'Remove reaction' : emoji}
              onClick={() => actions.mutate({ id: message.id, emoji: mine === emoji ? '' : emoji },
                { onSuccess: () => dialog.current?.close() })}>{emoji}</button>)}
        </div>
        {message.reactions?.map(r => <p key={r.user.id}>{r.emoji} {r.user.fullName}</p>)}
        {actions.isError && <p role="alert">{apiError(actions.error, 'Could not save reaction')}</p>}
      </div>
    </dialog>}
  </>;
}

export function MessageExtras({ message, userId, manage, actions, readOnly }: {
  readOnly?: boolean;
  message: Comment; userId?: string; manage?: boolean; actions: Actions;
}) {
  const helper = message.helper;
  const canResolve = manage || userId === helper?.id || userId === message.author.id;
  const reactions = message.reactions ?? [];
  const icons = [...new Set(reactions.map(r => r.emoji))];
  return <>
    {!!icons.length && <div className="chat-reactions">
      {icons.map(emoji => {
        const matches = reactions.filter(r => r.emoji === emoji);
        const mine = matches.some(r => r.user.id === userId);
        return <button key={emoji} aria-pressed={mine} disabled={readOnly || actions.isPending}
          title={matches.map(r => r.user.fullName).join(', ')}
          onClick={() => actions.mutate({ id: message.id, emoji: mine ? '' : emoji })}>
          {emoji} {matches.length}
        </button>;
      })}
    </div>}
    {helper && <div className="chat-request">
      <LifeBuoy size={14} />
      {message.resolvedAt ? 'Resolved' : 'Help requested from ' + helper.fullName}
      {!readOnly && !message.resolvedAt && canResolve && <button disabled={actions.isPending}
        onClick={() => actions.mutate({ id: message.id })}>Resolve</button>}
    </div>}
    {actions.isError && actions.variables?.id === message.id &&
      <p role="alert" className="small">{apiError(actions.error, 'Could not update message')}</p>}
  </>;
}
