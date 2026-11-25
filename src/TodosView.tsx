import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { DatePicker } from './DatePicker';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { linkInfo, openLink, splitLinks } from './links';
import { addDays, addPerson, dayKey, withCategory, dayLabel, noteTag, plainTitle, priorityOf, restore, withPriority, type Priority, tagColor, tagStyle, todayKey, todoTags, trashTodo, uid, type Data, type Person, type Todo } from './store';
import { matchPeople, personColor, WithMentions } from './People';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { copyText } from './summary';
import { DueChip, remindItems, WhenAt, whenItems } from './Remind';
import { remindOf } from './reminders';
import { useRemindersContext } from './useReminders';

export type TodoScope = { kind: 'all' } | { kind: 'today' } | { kind: 'logbook' } | { kind: 'search'; query: string } | { kind: 'note'; tag: string };

type Props = {
  scope: TodoScope;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  embedded?: boolean;
};

/** How long ticked to-dos stay in the list after the last tick; the last FADE_MS of it they fade out. */
const LINGER_MS = 5000;
const FADE_MS = 900; // matches the todo-leave animation in styles.css

export function TodosView({ scope, data, setData, embedded }: Props) {
  // Ticked here: they stay in place (struck through) until you leave the view, like Things.
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  /** The tag chosen in the filter bar; null shows everything. */
  const [filter, setFilter] = useState<string | null>(null);
  /** To-Dos as a list or as a board (To Do, In Progress, Done); remembered between visits. */
  const [layout, setLayout] = useState<'list' | 'board'>(() => (localStorage.getItem(LAYOUT_KEY) === 'board' ? 'board' : 'list'));
  const pickLayout = (l: 'list' | 'board') => {
    setLayout(l);
    localStorage.setItem(LAYOUT_KEY, l);
  };
  const board = scope.kind === 'all' && layout === 'board' && !embedded;

  const update = (id: string, patch: Partial<Todo>) =>
    setData((d) => ({ ...d, todos: d.todos.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  const offerUndo = useOfferUndo();
  const remove = (id: string) => {
    const gone = data.todos.find((t) => t.id === id);
    setData((d) => trashTodo(d, id));
    if (gone) offerUndo(`Moved “${plainTitle(gone.title) || gone.title}” to Trash`, () => setData((d) => restore(d, id)));
  };
  // Ticked to-dos stay, struck through, until 5 seconds after the last tick, then fade out together.
  // Each tick restarts the shared countdown, so a quick run of ticks leaves as one.
  const [fading, setFading] = useState(false);
  const timers = useRef<number[]>([]);
  const stopCountdown = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setFading(false);
  };
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const restartCountdown = () => {
    stopCountdown();
    timers.current = [
      window.setTimeout(() => setFading(true), LINGER_MS - FADE_MS),
      window.setTimeout(() => {
        setLingering(new Set());
        setFading(false);
      }, LINGER_MS),
    ];
  };
  const toggle = (t: Todo) => {
    if (!t.done) {
      setLingering((s) => new Set(s).add(t.id));
      restartCountdown();
    } else {
      // Unticked before it left: it stays. The others keep their countdown.
      const n = new Set(lingering);
      n.delete(t.id);
      setLingering(n);
      if (!n.size) stopCountdown();
    }
    update(t.id, t.done ? { done: false, doneAt: undefined } : { done: true, doneAt: Date.now(), startedAt: undefined });
  };

  const visible = (t: Todo) => !t.done || lingering.has(t.id);
  // Urgent, then high, then normal, then low; within each, dated first (soonest on top), then the order you added them.
  // Started ones (In Progress) first of all.
  const started = (t: Todo) => (!t.done && t.startedAt !== undefined ? 0 : 1);
  const byDue = (a: Todo, b: Todo) =>
    started(a) - started(b) ||
    priorityOf(b) - priorityOf(a) ||
    (a.due && b.due
      ? a.due.localeCompare(b.due) || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99') || a.createdAt - b.createdAt
      : a.due ? -1 : b.due ? 1 : a.createdAt - b.createdAt);
  const all = data.todos;
  const matchesFilter = (t: Todo) => !filter || todoTags(t).includes(filter);

  // The filter bar offers the tags in this view: open to-dos in To-Dos, completed ones in the Logbook.
  const pool = scope.kind === 'logbook' ? all.filter((t) => t.done) : all.filter(visible);
  const filterTags = [...new Set(pool.flatMap(todoTags))].sort();
  const countFor = (tag: string) => pool.filter((t) => !(scope.kind !== 'logbook' && t.done) && todoTags(t).includes(tag)).length;

  let sections: { title?: string; tag?: string; items: Todo[] }[] = [];
  switch (scope.kind) {
    case 'all': {
      const items = all.filter((t) => visible(t) && matchesFilter(t)).sort(byDue);
      if (filter) {
        sections = [{ items }];
        break;
      }
      // Grouped by first #tag: untagged on top, then each tag A–Z.
      const first = (t: Todo) => todoTags(t)[0];
      const tags = [...new Set(items.map(first).filter(Boolean) as string[])].sort();
      sections = [{ items: items.filter((t) => !first(t)) }, ...tags.map((tag) => ({ title: tag, tag, items: items.filter((t) => first(t) === tag) }))];
      break;
    }
    case 'logbook': {
      const items = all.filter((t) => t.done && matchesFilter(t)).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
      const days = [...new Set(items.map((t) => dayKey(new Date(t.doneAt ?? 0))))];
      sections = days.map((d) => ({ title: dayLabel(d, true), items: items.filter((t) => dayKey(new Date(t.doneAt ?? 0)) === d) }));
      break;
    }
    case 'today': {
      // Due today, and anything overdue above it.
      const today = todayKey();
      const late = (t: Todo) => (t.due! < today ? 0 : 1);
      sections = [{ items: all.filter((t) => visible(t) && t.due && t.due <= today).sort((a, b) => late(a) - late(b) || byDue(a, b)) }];
      break;
    }
    case 'note': {
      // A note's actions: its open to-dos, plus any ticked while you're here.
      sections = [{ items: all.filter((t) => visible(t) && todoTags(t).includes(scope.tag)).sort(byDue) }];
      break;
    }
    case 'search': {
      const q = scope.query.toLowerCase();
      sections = [{ title: 'To-Dos', items: all.filter((t) => t.title.toLowerCase().includes(q)) }];
      break;
    }
  }

  const add = (title: string) => {
    const t: Todo = { id: uid(), title, done: false, createdAt: Date.now(), ...(scope.kind === 'today' ? { due: todayKey() } : {}) };
    // Added while filtered, or inside a note: it gets that tag, so it doesn't vanish from view.
    const tag = scope.kind === 'note' ? scope.tag : filter;
    if (tag && !todoTags(t).includes(tag)) t.title = `${title} #${tag}`;
    setData((d) => ({ ...d, todos: [...d.todos, t] }));
  };

  const heads: Record<string, { title: string; icon: JSX.Element }> = {
    all: { title: 'To-Dos', icon: <Icon.Todos className="c-blue" width={26} height={26} /> },
    logbook: { title: 'Logbook', icon: <Icon.Logbook className="c-green" width={26} height={26} /> },
  };
  const allTags = [...new Set(all.flatMap(todoTags))].sort();
  // A tag that belongs to a note's actions is shown as the note's title: "1:1 with Sam", not "1-1-with-sam".
  const tagName = (tag: string) => data.notes.find((n) => n.title.trim() && noteTag(n) === tag)?.title.trim() ?? tag;
  // Where a to-do can be moved (right-click › Move to): every tag to-dos already use, and each meeting's actions.
  const categories = [...new Set([...allTags, ...data.notes.filter((n) => n.entries && n.title.trim()).map(noteTag)])]
    .filter(Boolean)
    .map((tag) => ({ tag, label: tagName(tag) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const empty = sections.every((s) => s.items.length === 0);
  // A filter for a tag that no longer exists (its last to-do was ticked or deleted) shows nothing; drop it.
  const activeFilter = filter && filterTags.includes(filter) ? filter : null;
  useEffect(() => {
    if (filter && !activeFilter) setFilter(null);
  }, [filter, activeFilter]);

  const body = (
    <>
      {scope.kind === 'all' && <AddTodo onAdd={add} tags={allTags} data={data} setData={setData} />}
      {(scope.kind === 'all' || scope.kind === 'logbook') && filterTags.length > 0 && (
        <div className="filters" role="toolbar" aria-label="Filter by tag">
          <button type="button" className={!activeFilter ? 'filter on' : 'filter'} onClick={() => setFilter(null)}>
            All
          </button>
          {filterTags.map((t) => (
            <button
              key={t}
              type="button"
              className={activeFilter === t ? 'filter on' : 'filter'}
              style={{ '--tag': tagColor(t) } as CSSProperties}
              aria-pressed={activeFilter === t}
              onClick={() => setFilter(activeFilter === t ? null : t)}
            >
              <i />
              {tagName(t)}
              <span className="filter-count">{countFor(t)}</span>
            </button>
          ))}
        </div>
      )}
      {board && (
        <TodoBoard
          todos={all.filter(matchesFilter)}
          people={data.people}
          hideTag={activeFilter ?? undefined}
          order={byDue}
          onChange={update}
          onDelete={remove}
        />
      )}
      {!board && sections.map(
        (s, i) =>
          s.items.length > 0 && (
            // When everything in a group is leaving, the group's heading and the gap above the next group close with it.
            <Group key={s.title ?? i} leaving={s.items.every((t) => fading && t.done && scope.kind !== 'logbook' && lingering.has(t.id))}>
              {s.title && (
                <h2 className="section-head" style={s.tag ? { color: tagColor(s.tag) } : undefined}>
                  {s.tag ? tagName(s.tag) : s.title}
                  {s.tag && <span className="section-count">{s.items.filter((t) => !t.done).length}</span>}
                </h2>
              )}
              <ul className="todos">
                {s.items.map((t) => (
                  <TodoRow
                    people={data.people}
                    key={t.id}
                    todo={t}
                    hideTag={s.tag ?? activeFilter ?? (scope.kind === 'note' ? scope.tag : undefined)}
                    showDoneAt={scope.kind === 'logbook'}
                    leaving={fading && t.done && scope.kind !== 'logbook' && lingering.has(t.id)}
                    onToggle={() => toggle(t)}
                    onChange={(p) => update(t.id, p)}
                    onDelete={() => remove(t.id)}
                    categories={categories}
                  />
                ))}
              </ul>
            </Group>
          ),
      )}
      {/* In a note, adding goes last: a quiet line under the actions, with the shortcuts shown only while you type. */}
      {scope.kind === 'note' && <AddTodo onAdd={add} tags={allTags} data={data} setData={setData} placeholder="Add action" quiet />}
      {scope.kind === 'today' && <AddTodo onAdd={add} tags={allTags} data={data} setData={setData} placeholder="Add a to-do for today" quiet />}
      {empty && !embedded && !board && <p className="empty">{activeFilter ? `Nothing tagged ${activeFilter} here.` : emptyText(scope.kind)}</p>}
    </>
  );

  if (embedded) return body;
  return (
    <div className={board ? 'page wide board-page' : 'page wide'}>
      <header className="page-head">
        {heads[scope.kind] && (
          <>
            <span className="page-icon">{heads[scope.kind].icon}</span>
            <h1>{heads[scope.kind].title}</h1>
          </>
        )}
        {scope.kind === 'all' && (
          <span className="layout-switch" role="radiogroup" aria-label="Show as">
            <button type="button" role="radio" aria-checked={!board} className={!board ? 'on' : undefined} onClick={() => pickLayout('list')}>
              List
            </button>
            <button type="button" role="radio" aria-checked={board} className={board ? 'on' : undefined} onClick={() => pickLayout('board')}>
              Board
            </button>
          </span>
        )}
      </header>
      {body}
    </div>
  );
}

const LAYOUT_KEY = 'jot.todos.layout';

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
function TodoBoard({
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

const emptyText = (k: TodoScope['kind']) =>
  ({
    all: 'All done. Nice.',
    logbook: 'Completed to-dos will show up here.',
    search: '',
    note: '',
    today: '',
  })[k];

function AddTodo({
  onAdd,
  tags,
  data,
  setData,
  placeholder = 'New To-Do — @person, #tag to group, ! high, !! urgent, ? low',
  quiet,
}: {
  onAdd: (title: string) => void;
  tags: string[];
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  placeholder?: string;
  /** A quiet line (in a note) rather than a field. */
  quiet?: boolean;
}) {
  const [value, setValue] = useState('');
  const [pick, setPick] = useState(0);
  // Typing "#pl" at the end suggests existing tags, "@ma" suggests people; Tab or Enter completes.
  const typing = /(?:^|\s)#([\p{L}\d/_-]*)$/u.exec(value);
  const mentioning = !typing ? /(?:^|\s)@([\p{L}\d._-]*)$/u.exec(value) : null;
  const people = mentioning ? matchPeople(data.people, mentioning[1]).slice(0, 6) : [];
  const newPerson = mentioning && mentioning[1].length > 1 && !data.people.some((p) => p.handle === mentioning[1].toLowerCase()) ? mentioning[1] : null;
  const matches: { key: string; label: ReactNode; color: string; apply: () => string }[] = typing
    ? tags
        .filter((t) => t.startsWith(typing[1].toLowerCase()) && t !== typing[1].toLowerCase())
        .slice(0, 6)
        .map((t) => ({ key: `#${t}`, label: `#${t}`, color: tagColor(t), apply: () => t }))
    : mentioning
      ? [
          ...people.map((p) => ({ key: `@${p.handle}`, label: <>{p.name} <span className="suggest-quiet">@{p.handle}</span></>, color: personColor(p.handle), apply: () => p.handle })),
          ...(newPerson
            ? [
                {
                  key: '+new',
                  label: <>Add “{newPerson}” to People</>,
                  color: '#8e8e93',
                  apply: () => {
                    const { data: next, person } = addPerson(data, newPerson);
                    setData(next);
                    return person.handle;
                  },
                },
              ]
            : []),
        ]
      : [];
  const complete = (m: (typeof matches)[number]) => {
    const typed = (typing ?? mentioning)![1];
    setValue(value.slice(0, value.length - typed.length) + m.apply() + ' ');
    setPick(0);
  };
  const form = (
    <form
      className={quiet ? 'add quiet' : 'add'}
      onSubmit={(e) => {
        e.preventDefault();
        if (matches.length) return complete(matches[pick] ?? matches[0]);
        if (value.trim()) onAdd(value.trim());
        setValue('');
      }}
    >
      <Icon.Plus width={16} height={16} />
      <input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setPick(0);
        }}
        onKeyDown={(e) => {
          if (!matches.length) return;
          if (e.key === 'Tab') {
            e.preventDefault();
            complete(matches[pick] ?? matches[0]);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setPick((p) => (p + 1) % matches.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setPick((p) => (p - 1 + matches.length) % matches.length);
          }
        }}
        placeholder={placeholder}
        aria-label="New to-do"
      />
      {matches.length > 0 && (
        <div className="suggest" role="listbox">
          {matches.map((m, i) => (
            <button
              key={m.key}
              type="button"
              role="option"
              aria-selected={i === pick}
              className={i === pick ? 'on' : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                complete(m);
              }}
            >
              <i style={{ background: m.color }} />
              {m.label}
            </button>
          ))}
        </div>
      )}
    </form>
  );
  return form;
}

/**
 * Fades an element out, then closes the space it took so what's below glides up (FADE_MS in all).
 * Runs as a script animation from the element's measured height: WebKit (the Mac app) doesn't
 * reliably read CSS variables inside @keyframes, which left rows to vanish and the rest jump.
 * With `gapBelow`, the gap above the next group closes too.
 */
function useCollapse(ref: React.RefObject<HTMLElement | null>, on: boolean, gapBelow = false) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const h = el.getBoundingClientRect().height;
    const ease = 'cubic-bezier(0.45, 0, 0.25, 1)';
    const fade = 0.4; // fade over the first 40%, then close the gap
    const anims = [
      el.animate(
        [
          { opacity: 1, height: `${h}px`, minHeight: '0px', easing: 'ease-out' },
          { opacity: 0, height: `${h}px`, minHeight: '0px', offset: fade, easing: ease },
          { opacity: 0, height: '0px', minHeight: '0px' },
        ],
        { duration: FADE_MS, fill: 'forwards' },
      ),
    ];
    const next = el.nextElementSibling as HTMLElement | null;
    if (gapBelow && next?.classList.contains('section')) {
      const gap = getComputedStyle(next!).marginTop;
      anims.push(next!.animate([{ marginTop: gap, easing: ease }, { marginTop: gap, offset: fade, easing: ease }, { marginTop: '0px' }], { duration: FADE_MS, fill: 'forwards' }));
    }
    return () => anims.forEach((a) => a.cancel());
  }, [ref, on, gapBelow]);
}

/** A group of to-dos (a section). Closes up, with the gap below it, when all of its to-dos are leaving. */
function Group({ leaving, children }: { leaving: boolean; children: ReactNode }) {
  const el = useRef<HTMLElement>(null);
  useCollapse(el, leaving, true);
  return (
    <section ref={el} className={leaving ? 'section leaving' : 'section'}>
      {children}
    </section>
  );
}

function TodoRow({
  todo,
  people,
  hideTag,
  showDoneAt,
  leaving,
  onToggle,
  onChange,
  onDelete,
  categories,
}: {
  /** Tags it can be moved to, with the names they show under. */
  categories: { tag: string; label: string }[];
  todo: Todo;
  /** Everyone in People, so @mentions show as name pills. */
  people: Person[];
  /** Just ticked: fades out before it leaves the list. */
  leaving?: boolean;
  /** The tag this row is already grouped under, so its chip isn't repeated. */
  hideTag?: string;
  /** In the Logbook: when it was completed, as DD-MM-YY HH:MM. */
  showDoneAt?: boolean;
  onToggle: () => void;
  onChange: (p: Partial<Todo>) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  useCollapse(row, !!leaving);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  // "Remind me", from the bell on the row.
  const reminders = useRemindersContext();
  const [bell, setBell] = useState<{ x: number; y: number } | null>(null);
  const closeBell = useCallback(() => setBell(null), []);
  const [pickingRemind, setPickingRemind] = useState(false);
  const closeRemindPicker = useCallback(() => setPickingRemind(false), []);
  const pickTime = () => setPickingRemind(true);
  const group = todoTags(todo)[0];
  const prio = priorityOf(todo);
  // The next Saturday (today if it is one) and the next Monday.
  const weekday = new Date().getDay();
  const weekend = addDays((6 - weekday + 7) % 7);
  const nextWeek = addDays(((8 - weekday) % 7) || 7);
  const dateItem = (label: string, due: string | undefined, hint?: string): MenuItem => ({ label, hint, checked: todo.due === due && !!due ? true : undefined, run: () => onChange({ due }) });
  const menuItems: MenuItem[] = [
    { label: todo.done ? 'Mark as not done' : 'Mark as done', icon: <Icon.Check width={13} height={13} />, run: onToggle },
    ...(!todo.done ? [todo.startedAt !== undefined ? { label: 'Back to To Do', run: () => onChange({ startedAt: undefined }) } : { label: 'Start', hint: 'In Progress', run: () => onChange({ startedAt: Date.now() }) }] : []),
    { label: 'Edit', icon: <Icon.Compose width={13} height={13} />, run: () => setEditing(true) },
    { kind: 'sep' },
    {
      kind: 'sub',
      label: 'Move to',
      icon: <Icon.Hash width={13} height={13} />,
      items: [
        { label: 'No category', checked: !group ? true : undefined, run: () => onChange({ title: withCategory(todo.title, null) }) },
        { kind: 'sep' },
        ...categories.map(
          (c): MenuItem => ({
            label: (
              <>
                <i className="ctx-dot" style={{ background: tagColor(c.tag) }} />
                {c.label}
              </>
            ),
            checked: group === c.tag ? true : undefined,
            run: () => onChange({ title: withCategory(todo.title, c.tag) }),
          }),
        ),
      ],
      footer: <NewCategory onAdd={(name) => (onChange({ title: withCategory(todo.title, name) }), closeMenu())} />,
    },
    ...(!todo.done
      ? ([
          {
            kind: 'sub',
            label: 'When',
            icon: <Icon.Calendar width={13} height={13} />,
            items: [
              dateItem('Today', todayKey()),
              dateItem('Tomorrow', addDays(1)),
              ...(weekday !== 6 && weekday !== 0 ? [dateItem('This weekend', weekend, dayLabel(weekend))] : []),
              dateItem('Next week', nextWeek, dayLabel(nextWeek, true)),
              { label: 'Pick a date…', run: () => setPicking(true) },
              ...(reminders ? [{ kind: 'sep' } as MenuItem, ...whenItems(todo, reminders, onChange, pickTime)] : []),
              ...(todo.due ? ([{ kind: 'sep' }, { label: 'No date', run: () => onChange({ due: undefined, dueTime: undefined }) }] as MenuItem[]) : []),
            ],
            footer: reminders ? <WhenAt r={reminders} onSet={onChange} onDone={closeMenu} /> : undefined,
          },
          ...(reminders ? [{ kind: 'sub', label: 'Remind me', icon: <Icon.Bell width={13} height={13} />, items: remindItems(todo, reminders, pickTime) }] : []),
          {
            kind: 'sub',
            label: 'Priority',
            icon: <span className="ctx-prio">!</span>,
            items: ([2, 1, 0, -1] as Priority[]).map((p): MenuItem => ({ label: PRIORITY[p].label, hint: { 2: '!!', 1: '!', 0: '', [-1]: '?' }[p], checked: prio === p ? true : undefined, run: () => onChange({ title: withPriority(todo.title, p) }) })),
          },
        ] as MenuItem[])
      : []),
    { kind: 'sep' },
    { label: 'Copy text', icon: <Icon.Copy width={13} height={13} />, run: () => void copyText(plainTitle(todo.title) || todo.title) },
    { label: 'Delete', icon: <Icon.Trash width={13} height={13} />, danger: true, run: onDelete },
  ];

  return (
    <li
      ref={row}
      className={['todo', todo.done && 'done', leaving && 'leaving', (picking || menu || bell || pickingRemind) && 'picking', PRIORITY[priorityOf(todo)].cls].filter(Boolean).join(' ')}
      onContextMenu={(e) => {
        if (editing) return; // the text field's own menu (cut, copy, paste)
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {menu && <ContextMenu at={menu} items={menuItems} onClose={closeMenu} />}
      {bell && reminders && <ContextMenu at={bell} items={remindItems(todo, reminders, pickTime)} onClose={closeBell} footer={todo.dueTime ? undefined : <WhenAt r={reminders} onSet={onChange} onDone={closeBell} />} />}
      <button type="button" className={todo.done ? 'box on' : todo.startedAt !== undefined ? 'box started' : 'box'} onClick={onToggle} aria-label={todo.done ? 'Mark not done' : 'Mark done'} title={!todo.done && todo.startedAt !== undefined ? 'In progress — click to mark done' : undefined}>
        {todo.done && <Icon.Check width={11} height={11} />}
      </button>
      <PriorityButton value={priorityOf(todo)} onChange={(p) => onChange({ title: withPriority(todo.title, p) })} />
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
        <span className="todo-title" onClick={() => setEditing(true)}>
          <TitleWithLinks text={plainTitle(todo.title) || todo.title} people={people} />
        </span>
      )}
      <span className="todo-meta">
        {!editing && <LinkChips text={todo.title} />}
        {todoTags(todo)
          .filter((t) => t !== hideTag)
          .map((t) => (
            <span key={t} className="tag" style={tagStyle(t)}>
              #{t}
            </span>
          ))}
        {!showDoneAt && <DueChip todo={todo} />}
        {!todo.done && <Age since={todo.createdAt} />}
        {showDoneAt && todo.doneAt && <span className="done-at">{stamp(todo.doneAt)}</span>}
      </span>
      {!todo.done && (
        <span className="todo-actions">
          {reminders && (
            <button
              type="button"
              className={remindOf(todo) ? 'icon-btn sm remind-on' : 'icon-btn sm'}
              title={remindOf(todo) ? 'Change reminder' : 'Remind me'}
              aria-haspopup="menu"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                const b = e.currentTarget.getBoundingClientRect();
                setBell((open) => (open ? null : { x: b.left, y: b.bottom + 4 }));
              }}
            >
              <Icon.Bell width={15} height={15} />
            </button>
          )}
          <button type="button" className="icon-btn sm" title="Set a date" onMouseDown={(e) => e.stopPropagation()} onClick={() => setPicking((p) => !p)}>
            <Icon.Calendar width={15} height={15} />
          </button>
          <button type="button" className="icon-btn sm" title="Delete" onClick={onDelete}>
            <Icon.Trash width={15} height={15} />
          </button>
        </span>
      )}
      {picking && <DatePicker value={todo.due} onPick={(d) => onChange(d ? { due: d } : { due: undefined, dueTime: undefined })} onClose={() => setPicking(false)} />}
      {pickingRemind && reminders && (
        <DatePicker
          timed={{
            at: todo.due && todo.dueTime ? `${todo.due}T${todo.dueTime}` : undefined,
            onSet: (day, time) => onChange({ due: day, dueTime: time }),
            onClear: todo.dueTime ? () => onChange({ dueTime: undefined }) : undefined,
          }}
          onClose={closeRemindPicker}
        />
      )}
    </li>
  );
}

/** "New category…" at the foot of Move to: type a name, Return moves the to-do there. */
function NewCategory({ onAdd }: { onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <form
      className="ctx-new"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onAdd(name.trim());
      }}
    >
      <Icon.Plus width={13} height={13} />
      <input placeholder="New category…" value={name} onChange={(e) => setName(e.target.value)} />
    </form>
  );
}

const PRIORITY: Record<Priority, { cls: string; label: string; next: Priority }> = {
  2: { cls: 'urgent', label: 'Urgent', next: -1 },
  1: { cls: 'high', label: 'High', next: 2 },
  0: { cls: '', label: 'Normal', next: 1 },
  [-1]: { cls: 'low', label: 'Low', next: 0 },
};

/**
 * A to-do's priority as a chevron in its own column: ⌃⌃ urgent, ⌃ high, ⌄ low, nothing for normal.
 * Clicking steps through normal → high → urgent → low. In the title it's `!`, `!!` or `?`.
 */
function PriorityButton({ value, onChange }: { value: Priority; onChange: (p: Priority) => void }) {
  const { label, next } = PRIORITY[value];
  return (
    <button type="button" className={`prio p${value < 0 ? 'low' : value}`} title={`${label} priority — click for ${PRIORITY[next].label.toLowerCase()}`} aria-label={`${label} priority`} onClick={() => onChange(next)}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        {value === 2 && <path d="M4 8.5l4-4 4 4M4 12.5l4-4 4 4" />}
        {value === 1 && <path d="M4 10.5l4-4 4 4" />}
        {value === -1 && <path d="M4 6l4 4 4-4" />}
        {value === 0 && <path className="ghost" d="M4 10.5l4-4 4 4" />}
      </svg>
    </button>
  );
}

/** 24-11-26 09:05 */
function stamp(t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${p(d.getFullYear() % 100)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * How long a to-do has been open, once that's a while: grey from a week, amber from two weeks, red from a month.
 * Shown as 9d, 3w or 2mo, with the exact age on hover.
 */
function Age({ since }: { since: number }) {
  const days = Math.floor((Date.now() - since) / 864e5);
  if (days < 7) return null;
  const level = days >= 30 ? 'old' : days >= 14 ? 'aging' : 'week';
  const label = days < 14 ? `${days}d` : days < 60 ? `${Math.floor(days / 7)}w` : `${Math.floor(days / 30)}mo`;
  return (
    <span className={`age ${level}`} title={`Open for ${days} days`}>
      <Icon.Clock width={12} height={12} />
      {label}
    </span>
  );
}

/** A to-do title with any address shown by its name ("acme/jot #42", "Designing better tooltips"). */
function TitleWithLinks({ text, people }: { text: string; people: Person[] }) {
  const parts = splitLinks(text);
  if (parts.length === 1 && typeof parts[0] === 'string') return <WithMentions text={text} people={people} />;
  return (
    <>
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          <WithMentions key={i} text={p} people={people} />
        ) : (
          <span key={i} className="todo-link-name">
            {p.text ?? linkInfo(p.url)?.name ?? p.url}
          </span>
        ),
      )}
    </>
  );
}

/** Where a to-do's links go, as small chips at the end of the row: one click opens. */
function LinkChips({ text }: { text: string }) {
  const urls = [...new Set(splitLinks(text).flatMap((p) => (typeof p === 'string' ? [] : [p.url])))];
  return (
    <>
      {urls.map((url) => {
        const l = linkInfo(url);
        if (!l) return null;
        const site = l.chip ? l.site : l.host.replace(/\.[a-z]{2,}(\.[a-z]{2})?$/i, '');
        return (
          <button
            key={url}
            type="button"
            className="todo-link"
            title={`Open ${url}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              openLink(url);
            }}
          >
            <i style={{ background: l.mark.color }}>{l.mark.letter}</i>
            {site}
          </button>
        );
      })}
    </>
  );
}
