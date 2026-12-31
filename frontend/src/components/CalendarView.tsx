import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Task } from '../api/types';
import { STATUS_META, isOverdue } from '../lib/format';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dayKey(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfMonthGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());
  return start;
}

export default function CalendarView({ tasks }: { tasks: Task[] }) {
  const location = useLocation();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const todayKey = dayKey(new Date());
  const [selected, setSelected] = useState(() => new Date());
  const selectedKey = dayKey(selected);
  const projectState = location.pathname.startsWith('/projects/')
    ? { projectPath: location.pathname + location.search } : undefined;

  const byDay = useMemo(() => {
    const map: Record<string, Task[]> = {};
    for (const task of tasks) {
      if (!task.dueDate) continue;
      const key = dayKey(new Date(task.dueDate));
      (map[key] ??= []).push(task);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => a.title.localeCompare(b.title));
    }
    return map;
  }, [tasks]);

  const cells = useMemo(() => {
    const start = startOfMonthGrid(month);
    const result: Date[] = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      result.push(d);
    }
    return result;
  }, [month]);

  const monthLabel = month.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const goToday = () => {
    const now = new Date();
    setSelected(now);
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
  };

  const shift = (delta: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + delta, 1);
    setMonth(next);
    setSelected(next);
  };

  return (
    <div className="calendar">
      <div className="calendar-toolbar">
        <div className="calendar-nav">
          <button
            className="btn-icon"
            onClick={() => shift(-1)}
            aria-label="Previous month"
          >
            <ChevronLeft size={18} />
          </button>
          <h2 className="calendar-month">{monthLabel}</h2>
          <button
            className="btn-icon"
            onClick={() => shift(1)}
            aria-label="Next month"
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={goToday}>
          Today
        </button>
      </div>

      <div className="calendar-weekdays">
        {WEEKDAYS.map((day) => (
          <div key={day} className="calendar-weekday">
            {day}
          </div>
        ))}
      </div>

      <div className="calendar-grid">
        {cells.map((date) => {
          const key = dayKey(date);
          const inMonth = date.getMonth() === month.getMonth();
          const dayTasks = byDay[key] ?? [];
          return (
            <div
              key={key}
              className={`calendar-day${inMonth ? '' : ' outside'}${
                key === todayKey ? ' today' : ''
              }`}
            >
              <button className="calendar-pick" type="button" aria-pressed={key === selectedKey}
                aria-label={date.toLocaleDateString(undefined, { dateStyle: 'full' }) + ', ' + dayTasks.length + ' tasks'}
                onClick={() => setSelected(date)}>
                <span className="calendar-daynum">{date.getDate()}</span>
                <span className="calendar-markers">
                  {dayTasks.slice(0, 3).map(task => (
                    <span key={task.id} className="dot" style={{ background: STATUS_META[task.status].color }} />
                  ))}
                </span>
              </button>
              <span className="calendar-daynum">{date.getDate()}</span>
              <div className="calendar-daytasks">
                {dayTasks.slice(0, 3).map((task) => {
                  const overdue = isOverdue(task);
                  return (
                    <Link
                      key={task.id}
                      to={`/tasks/${task.id}`}
                      state={projectState}
                      className={`calendar-task${overdue ? ' overdue' : ''}`}
                      title={task.title}
                    >
                      <span
                        className="dot"
                        style={{ background: STATUS_META[task.status].color }}
                      />
                      <span className="calendar-task-title">{task.title}</span>
                    </Link>
                  );
                })}
                {dayTasks.length > 3 && (
                  <span className="calendar-more">+{dayTasks.length - 3} more</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <section className="calendar-agenda" aria-live="polite">
        <h3>{selected.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>
        {byDay[selectedKey]?.map(task => (
          <Link key={task.id} to={`/tasks/${task.id}`} state={projectState}>
            <span className="dot" style={{ background: STATUS_META[task.status].color }} />
            <span>{task.title}<small>{STATUS_META[task.status].label}</small></span>
            <ChevronRight size={16} />
          </Link>
        )) ?? <p className="muted">No tasks due on this day.</p>}
      </section>

      {tasks.every((t) => !t.dueDate) && (
        <p className="calendar-hint">
          None of the tasks in view have a due date yet.
        </p>
      )}
    </div>
  );
}