import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin,
  useDraggable, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { ArrowRightLeft, Ban, Circle, CircleCheck, CircleDashed, Eye, PauseCircle } from 'lucide-react';
import { TasksApi, apiError } from '../api';
import type { Task, TaskStatus } from '../api/types';
import { STATUS_META, STATUS_ORDER } from '../lib/format';
import TaskCard from './TaskCard';

const icons = {
  TODO: Circle, IN_PROGRESS: CircleDashed, IN_REVIEW: Eye,
  BLOCKED: PauseCircle, COMPLETED: CircleCheck, CANCELLED: Ban,
};

type Move = { task: Task; status: TaskStatus; feedback?: string };
type Controls = { busy: boolean; onMove: (move: Move) => void };

function BoardCard({ task, busy, onMove }: Controls & { task: Task }) {
  const targets = task.permissions?.allowedStatuses ?? [];
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: task.id, disabled: busy || !targets.length,
  });
  return (
    <div className={`board-item${isDragging ? ' dragging' : ''}`} ref={setNodeRef}>
      <div {...listeners} className={listeners ? 'movable' : undefined}>
        <TaskCard task={task} />
      </div>
      {targets.length > 0 && (
        <label className="board-move" title="Move task">
          <ArrowRightLeft size={15} />
          <select aria-label={`Move ${task.title}`} disabled={busy} value=""
            onChange={event => onMove({ task, status: event.target.value as TaskStatus })}>
            <option value="" disabled>Move to…</option>
            {STATUS_ORDER.filter(status => targets.includes(status)).map(status => (
              <option key={status} value={status}>
                {task.status === 'IN_REVIEW'
                  ? status === 'COMPLETED' ? 'Approve · Completed' : 'Request changes · In progress'
                  : STATUS_META[status].label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

function Column({ status, tasks, active, ...controls }: Controls & {
  status: TaskStatus; tasks: Task[]; active?: Task;
}) {
  const allowed = active?.permissions?.allowedStatuses.includes(status);
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const { color, bg, label } = STATUS_META[status];
  const Icon = icons[status];
  return (
    <section ref={setNodeRef} aria-label={label}
      className={`board-column ${active && !allowed ? 'unavailable' : ''}`}
      style={{ borderColor: isOver && allowed ? color : undefined, background: isOver && allowed ? bg : undefined }}>
      <h2 className="board-column-header" style={{ color }}>
        <Icon size={17} /> {label}
        <span className="board-count" style={{ background: bg }}>{tasks.length}</span>
      </h2>
      {allowed && <div className="board-target" style={{ color }}>
        {active?.status === 'IN_REVIEW'
          ? status === 'COMPLETED' ? 'Drop to approve' : 'Request changes'
          : 'Drop here'}
      </div>}
      {tasks.map(task => <BoardCard key={task.id} task={task} {...controls} />)}
      {!tasks.length && !allowed && <div className="board-empty">No tasks</div>}
    </section>
  );
}

export default function TaskBoard({ tasks }: { tasks: Task[] }) {
  const client = useQueryClient();
  const board = useRef<HTMLDivElement>(null);
  const switcher = useRef<HTMLElement>(null);
  const [column, setColumn] = useState(0);

  function goToColumn(index: number) {
    const container = board.current;
    const target = container?.children[index] as HTMLElement | undefined;
    if (!container || !target) return;
    container.scrollTo({ left: target.offsetLeft, top: 0 });
  }

  function syncColumn() {
    const strip = board.current;
    const nav = switcher.current;
    if (!strip || !nav?.offsetWidth) return;
    const stride = (strip.children[1] as HTMLElement)?.offsetLeft;
    if (!stride) return;
    const index = Math.max(0, Math.min(STATUS_ORDER.length - 1, Math.round(strip.scrollLeft / stride)));
    if (index === column) return;
    setColumn(index);
    const button = nav.children[index] as HTMLElement;
    nav.scrollLeft = button.offsetLeft - (nav.clientWidth - button.offsetWidth) / 2;
  }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const [activeId, setActiveId] = useState<string>();
  const active = tasks.find(task => task.id === activeId);
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<Task>();
  const [feedback, setFeedback] = useState('');
  const [message, setMessage] = useState('');
  const move = useMutation({
    mutationFn: ({ task, status, feedback }: Move) => TasksApi.setStatus(task.id, status, feedback),
    onSuccess: () => dialog.current?.close(),
    onError: error => setMessage(apiError(error, 'Could not move the task')),
    onSettled: async (_, __, { task }) => {
      for (const queryKey of [['task', task.id], ['stats'], ['inbox']]) {
        void client.invalidateQueries({ queryKey });
      }
      void client.invalidateQueries({ queryKey: ['projects', 'summary'] });
      await client.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  function onMove(request: Move) {
    const { task, status } = request;
    if (move.isPending || task.status === status) return;
    if (!task.permissions?.allowedStatuses.includes(status)) {
      setMessage(`You can move this task to ${task.permissions?.allowedStatuses.map(s => STATUS_META[s].label).join(' or ')}.`);
      return;
    }
    setMessage('');
    if (task.status === 'IN_REVIEW' && status === 'IN_PROGRESS') {
      setFeedback('');
      setReview(task);
      dialog.current?.showModal();
      return;
    }
    move.mutate(request);
  }

  const pending = move.isPending && !message ? move.variables : undefined;
  const cards = pending
    ? [{ ...pending.task, status: pending.status }, ...tasks.filter(t => t.id !== pending.task.id)]
    : tasks;

  const columns = STATUS_ORDER.map(status => ({
    status, tasks: cards.filter(card => card.status === status),
  }));

  return (
    <>
      <p className={`muted small board-hint${move.isPending ? ' saving' : ''}`} role="status">
        {move.isPending ? 'Saving…' : 'Drag a card or use its move menu. On touch screens, press and hold to drag.'}
      </p>
      {message && !review && <div role="alert" className="alert alert-error">{message}</div>}
      <nav ref={switcher} className="board-switcher" aria-label="Jump to board column">
        {columns.map(({ status, tasks }, index) => {
          const { color, label } = STATUS_META[status];
          return <button key={status} type="button" aria-pressed={column === index}
            onClick={() => goToColumn(index)}>
            <span className="dot" style={{ background: color }} />
            {label} <span>{tasks.length}</span>
          </button>;
        })}
      </nav>
      <DndContext sensors={sensors} collisionDetection={pointerWithin}
        autoScroll={{ acceleration: 5, threshold: { x: 0.14, y: 0.12 } }}
        onDragStart={({ active }) => { setMessage(''); setActiveId(String(active.id)); }}
        onDragCancel={() => setActiveId(undefined)}
        onDragEnd={({ over }) => {
          setActiveId(undefined);
          if (active && over) onMove({ task: active, status: over.id as TaskStatus });
        }}>
        <div className="board" ref={board} data-dragging={!!active} onScroll={syncColumn}>
          {columns.map(({ status, tasks }) => (
            <Column key={status} status={status} active={active} busy={move.isPending}
              tasks={tasks} onMove={onMove} />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {active && <div className="board-preview"><TaskCard task={active} /></div>}
        </DragOverlay>
      </DndContext>
      <dialog className="board-dialog" ref={dialog} aria-labelledby="return-title"
        onCancel={event => { if (move.isPending) event.preventDefault(); }}
        onClose={() => { setReview(undefined); setMessage(''); }}>
        <form onSubmit={event => {
          event.preventDefault();
          if (!review || !feedback.trim() || move.isPending) return;
          setMessage('');
          move.mutate({ task: review, status: 'IN_PROGRESS', feedback: feedback.trim() });
        }}>
          <div className="modal-body field">
            <h2 id="return-title">Request changes</h2>
            <strong>{review?.title}</strong>
            <label htmlFor="board-feedback">What needs to change? Your feedback will appear in task chat.</label>
            <textarea id="board-feedback" rows={4} required maxLength={2000} value={feedback}
              onChange={event => setFeedback(event.target.value)} />
            {message && review && <div role="alert" className="alert alert-error">{message}</div>}
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" disabled={move.isPending}
              onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="btn btn-primary" disabled={move.isPending || !feedback.trim()}>Send back for changes</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
