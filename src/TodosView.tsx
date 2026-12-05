import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { addPerson, dayKey, dayLabel, noteTag, plainTitle, priorityOf, restore, shows, tagColor, todayKey, todoTags, trashTodo, uid, type Data, type Todo } from './store';
import { matchPeople, personColor } from './People';
import { FADE_MS, Group, TodoRow } from './TodoRow';
import { TodoBoard } from './TodoBoard';

export type TodoScope = { kind: 'all' } | { kind: 'today' } | { kind: 'logbook' } | { kind: 'search'; query: string } | {
      kind: 'note';
      tag: string;
      /** To-dos to leave out: a meeting's newest notes list their own actions, so "Still open" doesn't. */
      except?: string[];
      /** No "Add action" line: a meeting's actions are written in its notes. */
      noAdd?: boolean;
    };

type Props = {
  scope: TodoScope;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  embedded?: boolean;
  /** Start as this layout rather than the one last picked (the gallery shows each). */
  layout?: Layout;
};

/** How long ticked to-dos stay in the list after the last tick; the last FADE_MS of it they fade out. */
const LINGER_MS = 5000;

export function TodosView({ scope, data, setData, embedded, layout: startAs }: Props) {
  // Ticked here: they stay in place (struck through) until you leave the view, like Things.
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  /** To-Dos as a list, a board (To Do, In Progress, Done) or a grid (a card per group); remembered between visits. */
  const [layout, setLayout] = useState<Layout>(() => {
    if (startAs) return startAs;
    const l = localStorage.getItem(LAYOUT_KEY);
    return l === 'board' || l === 'grid' ? l : 'list';
  });
  const pickLayout = (l: Layout) => {
    setLayout(l);
    localStorage.setItem(LAYOUT_KEY, l);
  };
  const board = scope.kind === 'all' && layout === 'board' && !embedded;
  const grid = scope.kind === 'all' && layout === 'grid' && !embedded;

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

  let sections: { title?: string; tag?: string; now?: boolean; other?: boolean; items: Todo[] }[] = [];
  switch (scope.kind) {
    case 'all': {
      const items = all.filter(visible).sort(byDue);
      const first = (t: Todo) => todoTags(t)[0];
      if (layout === 'list' && !embedded) {
        // The list answers "what next?" before "where does it live?". Now, on top: the to-dos you've marked high or
        // urgent (! or !!, or the sun on a row), from every group, each with its group as a tag. You pick them, say
        // in the morning; a date alone doesn't put anything there. Then the groups, busiest first. A group with only
        // one to-do left goes into Everything else, with the to-dos that have no tag, so there are fewer headings.
        const isNow = (t: Todo) => priorityOf(t) >= 1;
        const now = items.filter(isNow);
        const rest = items.filter((t) => !isNow(t));
        const count = (tag: string) => rest.filter((t) => first(t) === tag).length;
        const tags = [...new Set(rest.map(first).filter(Boolean) as string[])]
          .filter((tag) => count(tag) > 1)
          .sort((a, b) => count(b) - count(a) || a.localeCompare(b));
        const other = rest.filter((t) => !first(t) || !tags.includes(first(t)!));
        sections = [
          { title: 'Now', now: true, items: now },
          ...tags.map((tag) => ({ title: tag, tag, items: rest.filter((t) => first(t) === tag) })),
          { title: tags.length ? 'Everything else' : undefined, other: true, items: other },
        ];
        break;
      }
      // Board and grid: grouped by first #tag, untagged on top, then each tag A–Z.
      const tags = [...new Set(items.map(first).filter(Boolean) as string[])].sort();
      sections = [{ items: items.filter((t) => !first(t)) }, ...tags.map((tag) => ({ title: tag, tag, items: items.filter((t) => first(t) === tag) }))];
      break;
    }
    case 'logbook': {
      const items = all.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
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
      sections = [{ items: all.filter((t) => visible(t) && todoTags(t).includes(scope.tag) && !scope.except?.includes(t.id)).sort(byDue) }];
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
    // Added inside a note: it gets the note's tag, so it shows among its actions.
    const tag = scope.kind === 'note' ? scope.tag : null;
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

  // Grid: the same groups as the list, each as a card, 2 or 3 across as the window allows.
  const wrapGrid = (groups: ReactNode) => (grid ? <div className="todo-grid">{groups}</div> : groups);
  const body = (
    <>
      {scope.kind === 'all' && <AddTodo onAdd={add} tags={allTags} data={data} setData={setData} />}
      {board && (
        <TodoBoard
          todos={all}
          people={data.people}
          order={byDue}
          onChange={update}
          onDelete={remove}
        />
      )}
      {!board && wrapGrid(sections.map(
        (s, i) =>
          (s.items.length > 0 || (s.now && !empty)) && (
            // When everything in a group is leaving, the group's heading and the gap above the next group close with it.
            <Group key={s.title ?? i} now={s.now} leaving={s.items.length > 0 && s.items.every((t) => fading && t.done && scope.kind !== 'logbook' && lingering.has(t.id))}>
              {s.now ? (
                <h2 className="section-head now-head">
                  <Icon.Sun className="now-sun" width={17} height={17} />
                  Now
                  {s.items.length > 0 && <span className="section-count">{s.items.filter((t) => !t.done).length}</span>}
                </h2>
              ) : (s.title || grid) && (
                <h2 className="section-head">
                  {/* The group's colour as a small dot, so the name can be ink like every other heading. */}
                  {s.tag && <i className="section-dot" style={{ background: tagColor(s.tag) }} />}
                  {s.tag ? tagName(s.tag) : (s.title ?? 'No tag')}
                  {(s.tag || grid || s.other) && <span className="section-count">{s.items.filter((t) => !t.done).length}</span>}
                  {scope.kind === 'logbook' && <span className="section-count">{s.items.length}</span>}
                </h2>
              )}
              {s.now && s.items.length === 0 && <p className="now-hint">Nothing here yet. Point at a to-do and click its sun, or end it with ! to move it here.</p>}
              <ul className="todos">
                {s.items.map((t) => (
                  <TodoRow
                    people={data.people}
                    key={t.id}
                    todo={t}
                    hideTag={s.tag ?? (scope.kind === 'note' ? scope.tag : undefined)}
                    showDoneAt={scope.kind === 'logbook'}
                    leaving={fading && t.done && scope.kind !== 'logbook' && lingering.has(t.id)}
                    onToggle={() => toggle(t)}
                    onChange={(p) => update(t.id, p)}
                    onDelete={() => remove(t.id)}
                    categories={categories}
                    now={layout === 'list' && !embedded && scope.kind === 'all' ? !!s.now : undefined}
                  />
                ))}
              </ul>
            </Group>
          ),
      ))}
      {/* In a note, adding goes last: a quiet line under the actions, with the shortcuts shown only while you type. */}
      {scope.kind === 'note' && !scope.noAdd && <AddTodo onAdd={add} tags={allTags} data={data} setData={setData} placeholder="Add action" quiet />}
      {scope.kind === 'today' && <AddTodo onAdd={add} tags={allTags} data={data} setData={setData} placeholder="Add a to-do for today" quiet />}
      {empty && !embedded && !board && <p className="empty">{emptyText(scope.kind)}</p>}
    </>
  );

  if (embedded) return body;
  return (
    <div className={board ? 'page wide board-page' : grid ? 'page wide grid-page' : scope.kind === 'logbook' ? 'page wide list-page logbook' : 'page wide list-page'}>
      <header className="page-head">
        {heads[scope.kind] && (
          <>
            <span className="page-icon">{heads[scope.kind].icon}</span>
            <h1>{heads[scope.kind].title}</h1>
          </>
        )}
        {scope.kind === 'all' && (
          <span className="layout-switch" role="radiogroup" aria-label="Show as">
            {(['list', 'board', 'grid'] as const).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={layout === l} className={layout === l ? 'on' : undefined} onClick={() => pickLayout(l)}>
                {l === 'list' ? 'List' : l === 'board' ? 'Board' : 'Grid'}
              </button>
            ))}
          </span>
        )}
      </header>
      {body}
    </div>
  );
}

const LAYOUT_KEY = 'jot.todos.layout';
type Layout = 'list' | 'board' | 'grid';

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
  placeholder,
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
  // What's typed is never lost: clicking away, or leaving the view, adds it as if you'd pressed Return.
  const pending = useRef({ value, onAdd });
  pending.current = { value, onAdd };
  const flush = () => {
    const v = pending.current.value.trim();
    pending.current.value = '';
    setValue('');
    if (v) pending.current.onAdd(v);
  };
  useEffect(
    () => () => {
      const v = pending.current.value.trim();
      pending.current.value = '';
      if (v) pending.current.onAdd(v);
    },
    [],
  );
  // A space that hides People (Personal) has no @person: @ is just a character there.
  const withPeople = shows(data.space, 'people');
  placeholder ??= withPeople ? 'New To-Do — @person, #tag to group, ! high, !! urgent, ? low' : 'New To-Do — #tag to group, ! high, !! urgent, ? low';
  // Typing "#pl" at the end suggests existing tags, "@ma" suggests people; Tab or Enter completes.
  const typing = /(?:^|\s)#([\p{L}\d/_-]*)$/u.exec(value);
  const mentioning = !typing && withPeople ? /(?:^|\s)@([\p{L}\d._-]*)$/u.exec(value) : null;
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
        flush();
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
        onBlur={flush}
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

