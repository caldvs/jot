/** To-dos as a board (To Do, In Progress, Done), the alternative to the list in TodosView. */
import { useState, type ReactNode } from 'react';
import * as Icon from './icons';
import { addDays, dayKey, plainTitle, priorityOf, tagStyle, todayKey, todoTags, type Person, type Todo } from './store';
import { DueChip } from './Remind';
import { PRIORITY, TitleWithLinks } from './TodoRow';

type Column = 'todo' | 'doing' | 'done';
/** Done keeps a week: older ones have gone to the Logbook. */
const DONE_DAYS = 7;
/** To Do shows this many, then "+ N more". */
const TODO_SHOWN = 12;

/** "Today", "Yesterday", "Monday" (this past week), then "Fri 20 Nov". */
function recentDay(t: number) {
  const k = dayKey(new Date(t));
  if (k === todayKey()) return 'Today';
  if (k === addDays(-1)) return 'Yesterday';
  const d = new Date(t);
  return k > addDays(-7) ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
const since = (t: number) => {
  const day = recentDay(t);
  return day === 'Today' || day === 'Yesterday' ? `since ${day.toLowerCase()}` : `since ${day.length > 10 ? day.slice(4) : day.slice(0, 3)}`;
};
const columnOf = (t: Todo): Column => (t.done ? 'done' : t.startedAt !== undefined ? 'doing' : 'todo');
/** What moving a to-do into a column changes. */
const moveTo = (t: Todo, c: Column): Partial<Todo> =>
  c === 'done'
    ? { done: true, doneAt: t.done ? t.doneAt : Date.now(), startedAt: undefined }
    : c === 'doing'
      ? { done: false, doneAt: undefined, startedAt: t.startedAt ?? Date.now() }
      : { done: false, doneAt: undefined, startedAt: undefined };

/**
 * To-Dos as a board: To Do, In Progress and Done. Drag a card across, or click its circle to move it on
 * (started, then done). Done shows the last week only, newest day first; older ones live in the Logbook.
 */
export function TodoBoard({
  todos,
  people,
  hideTag,
  order,
  onChange,
  onDelete,
}: {
  todos: Todo[];
  people: Person[];
  hideTag?: string;
  order: (a: Todo, b: Todo) => number;
  onChange: (id: string, p: Partial<Todo>) => void;
  onDelete: (id: string) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Column | null>(null);
  const [allTodo, setAllTodo] = useState(false);
  const cutoff = Date.now() - DONE_DAYS * 864e5;
  const todo = todos.filter((t) => columnOf(t) === 'todo').sort(order);
  // Both open columns go by priority (urgent first): To Do then by due date, In Progress by how long it's been going.
  const doing = todos.filter((t) => columnOf(t) === 'doing').sort((a, b) => priorityOf(b) - priorityOf(a) || a.startedAt! - b.startedAt!);
  const done = todos.filter((t) => t.done && (t.doneAt ?? 0) >= cutoff).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  const doneDays = [...new Set(done.map((t) => recentDay(t.doneAt!)))];
  const move = (id: string, c: Column) => {
    const t = todos.find((x) => x.id === id);
    if (t && columnOf(t) !== c) onChange(id, moveTo(t, c));
  };
  const next = (t: Todo) => onChange(t.id, moveTo(t, t.done ? 'todo' : t.startedAt !== undefined ? 'done' : 'doing'));
  const card = (t: Todo) => (
    <BoardCard
      key={t.id}
      todo={t}
      people={people}
      hideTag={hideTag}
      dragging={dragging === t.id}
      onDragStart={() => setDragging(t.id)}
      onDragEnd={() => (setDragging(null), setOver(null))}
      onNext={() => next(t)}
      onChange={(p) => onChange(t.id, p)}
      onDelete={() => onDelete(t.id)}
    />
  );
  const column = (c: Column, title: string, count: number, children: ReactNode, aside?: ReactNode) => (
    <section
      className={['board-col', `is-${c}`, over === c && dragging && 'over'].filter(Boolean).join(' ')}
      aria-label={title}
      onDragOver={(e) => {
        if (!dragging) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (over !== c) setOver(c);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver((o) => (o === c ? null : o))}
      onDrop={(e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData('text/plain') || dragging;
        if (id) move(id, c);
        setDragging(null);
        setOver(null);
      }}
    >
      <h2 className="board-head">
        <span className={`state is-${c}`} />
        {title}
        <span className="board-count">{count}</span>
        <span className="grow" />
        {aside}
      </h2>
      <div className="board-cards">{children}</div>
    </section>
  );
  const shownTodo = allTodo ? todo : todo.slice(0, TODO_SHOWN);
  return (
    <div className="board">
      {column(
        'todo',
        'To Do',
        todo.length,
        <>
          {shownTodo.map(card)}
          {todo.length > TODO_SHOWN && (
            <button type="button" className="board-more" onClick={() => setAllTodo((a) => !a)}>
              {allTodo ? 'Show fewer' : `+ ${todo.length - TODO_SHOWN} more`}
            </button>
          )}
          {!todo.length && <p className="board-empty">Nothing waiting.</p>}
        </>,
      )}
      {column('doing', 'In Progress', doing.length, <>{doing.length ? doing.map(card) : <p className="board-empty">Drag a to-do here when you start it.</p>}</>)}
      {column(
        'done',
        'Done',
        done.length,
        <>
          {doneDays.map((day) => (
            <div key={day} className="board-day">
              <h3>{day}</h3>
              {done.filter((t) => recentDay(t.doneAt!) === day).map(card)}
            </div>
          ))}
          {!done.length && <p className="board-empty">Nothing done this week yet.</p>}
          <p className="board-foot">Older than a week? It’s in the Logbook.</p>
        </>,
        <span className="board-aside">last 7 days</span>,
      )}
    </div>
  );
}

function BoardCard({
  todo,
  people,
  hideTag,
  dragging,
  onDragStart,
  onDragEnd,
  onNext,
  onChange,
  onDelete,
}: {
  todo: Todo;
  people: Person[];
  hideTag?: string;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onNext: () => void;
  onChange: (p: Partial<Todo>) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const c = columnOf(todo);
  const prio = priorityOf(todo);
  const tags = todoTags(todo).filter((t) => t !== hideTag);
  const label = c === 'todo' ? 'Start' : c === 'doing' ? 'Mark done' : 'Back to To Do';
  return (
    <article
      className={['board-card', `is-${c}`, dragging && 'dragging', PRIORITY[prio].cls].filter(Boolean).join(' ')}
      draggable={!editing}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', todo.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <div className="board-title">
        <button type="button" className={`state is-${c}`} title={label} aria-label={label} onClick={onNext} />
        {editing ? (
          <input
            className="todo-edit"
            autoFocus
            defaultValue={todo.title}
            onBlur={(e) => {
              const v = e.target.value.trim();
              v ? onChange({ title: v }) : onDelete();
              setEditing(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setEditing(false);
            }}
          />
        ) : (
          <span className="board-text" onClick={() => setEditing(true)}>
            <TitleWithLinks text={plainTitle(todo.title) || todo.title} people={people} />
          </span>
        )}
        <button type="button" className="icon-btn sm board-delete" title="Delete" onClick={onDelete}>
          <Icon.Trash width={13} height={13} />
        </button>
      </div>
      {((prio !== 0 && !todo.done) || tags.length > 0 || (todo.due && !todo.done) || c === 'doing') && (
        <div className="board-meta">
          {prio > 0 && !todo.done && <span className="board-prio">{prio === 2 ? '!!' : '!'}</span>}
          {prio < 0 && !todo.done && <span className="board-low">low</span>}
          {tags.map((t) => (
            <span key={t} className="tag" style={tagStyle(t)}>
              #{t}
            </span>
          ))}
          <DueChip todo={todo} />
          {c === 'doing' && <span className="board-since">{since(todo.startedAt!)}</span>}
        </div>
      )}
    </article>
  );
}

