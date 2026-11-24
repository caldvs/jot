import { useEffect, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { DatePicker } from './DatePicker';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { addPerson, dayKey, dayLabel, noteTag, plainTitle, priorityOf, restore, tagColor, tagStyle, todayKey, todoTags, trashTodo, uid, type Data, type Person, type Todo } from './store';
import { matchPeople, personColor, WithMentions } from './People';

export type TodoScope = { kind: 'all' } | { kind: 'logbook' } | { kind: 'search'; query: string } | { kind: 'note'; tag: string };

type Props = {
  scope: TodoScope;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  embedded?: boolean;
};

/** How long ticked to-dos stay in the list after the last tick; the last FADE_MS of it they fade out. */
const LINGER_MS = 5000;
const FADE_MS = 600; // matches the todo-leave animation in styles.css

export function TodosView({ scope, data, setData, embedded }: Props) {
  // Ticked here: they stay in place (struck through) until you leave the view, like Things.
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  /** The tag chosen in the filter bar; null shows everything. */
  const [filter, setFilter] = useState<string | null>(null);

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
    update(t.id, t.done ? { done: false, doneAt: undefined } : { done: true, doneAt: Date.now() });
  };

  const visible = (t: Todo) => !t.done || lingering.has(t.id);
  // Urgent, then high, then normal; within each, dated first (soonest on top), then the order you added them.
  const byDue = (a: Todo, b: Todo) =>
    priorityOf(b) - priorityOf(a) ||
    (a.due && b.due ? a.due.localeCompare(b.due) || a.createdAt - b.createdAt : a.due ? -1 : b.due ? 1 : a.createdAt - b.createdAt);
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
    const t: Todo = { id: uid(), title, done: false, createdAt: Date.now() };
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
  const empty = sections.every((s) => s.items.length === 0);
  // A filter for a tag that no longer exists (its last to-do was ticked or deleted) shows nothing; drop it.
  const activeFilter = filter && filterTags.includes(filter) ? filter : null;
  useEffect(() => {
    if (filter && !activeFilter) setFilter(null);
  }, [filter, activeFilter]);

  const body = (
    <>
      {scope.kind === 'all' && <AddTodo onAdd={add} tags={allTags} data={data} setData={setData} />}
      {scope.kind === 'note' && <AddTodo onAdd={add} tags={allTags} data={data} setData={setData} placeholder="New action — @person, ! high, !! urgent" />}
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
      {sections.map(
        (s, i) =>
          s.items.length > 0 && (
            <section key={s.title ?? i} className="section">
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
                  />
                ))}
              </ul>
            </section>
          ),
      )}
      {empty && !embedded && <p className="empty">{activeFilter ? `Nothing tagged ${activeFilter} here.` : emptyText(scope.kind)}</p>}
    </>
  );

  if (embedded) return body;
  return (
    <div className="page">
      <header className="page-head">
        {heads[scope.kind] && (
          <>
            <span className="page-icon">{heads[scope.kind].icon}</span>
            <h1>{heads[scope.kind].title}</h1>
          </>
        )}
      </header>
      {body}
    </div>
  );
}

const emptyText = (k: TodoScope['kind']) =>
  ({
    all: 'All done. Nice.',
    logbook: 'Completed to-dos will show up here.',
    search: '',
    note: '',
  })[k];

function AddTodo({
  onAdd,
  tags,
  data,
  setData,
  placeholder = 'New To-Do — @person, #tag to group, ! high, !! urgent',
}: {
  onAdd: (title: string) => void;
  tags: string[];
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  placeholder?: string;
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
  return (
    <form
      className="add"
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
}: {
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
  const today = todayKey();
  const overdue = !todo.done && todo.due && todo.due < today;

  return (
    <li className={['todo', todo.done && 'done', leaving && 'leaving', picking && 'picking', ['', 'high', 'urgent'][priorityOf(todo)]].filter(Boolean).join(' ')}>
      <button type="button" className={todo.done ? 'box on' : 'box'} onClick={onToggle} aria-label={todo.done ? 'Mark not done' : 'Mark done'}>
        {todo.done && <Icon.Check width={11} height={11} />}
      </button>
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
          <WithMentions text={plainTitle(todo.title) || todo.title} people={people} />
        </span>
      )}
      <span className="todo-meta">
        {todoTags(todo)
          .filter((t) => t !== hideTag)
          .map((t) => (
            <span key={t} className="tag" style={tagStyle(t)}>
              #{t}
            </span>
          ))}
        {todo.due && !showDoneAt && <span className={overdue ? 'due red' : 'due'}>{dayLabel(todo.due)}</span>}
        {!todo.done && <Age since={todo.createdAt} />}
        {showDoneAt && todo.doneAt && <span className="done-at">{stamp(todo.doneAt)}</span>}
      </span>
      {!todo.done && (
        <span className="todo-actions">
          <button type="button" className="icon-btn sm" title="Set a date" onMouseDown={(e) => e.stopPropagation()} onClick={() => setPicking((p) => !p)}>
            <Icon.Calendar width={15} height={15} />
          </button>
          <button type="button" className="icon-btn sm" title="Delete" onClick={onDelete}>
            <Icon.Trash width={15} height={15} />
          </button>
        </span>
      )}
      {picking && <DatePicker value={todo.due} onPick={(d) => onChange({ due: d })} onClose={() => setPicking(false)} />}
    </li>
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
