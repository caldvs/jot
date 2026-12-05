/** One to-do in a list (TodoRow), the pieces it shows, and how a ticked one leaves (Group, useCollapse). */
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DatePicker } from './DatePicker';
import * as Icon from './icons';
import { linkInfo, openLink, splitLinks } from './links';
import { addDays, withCategory, dayLabel, plainTitle, priorityOf, withPriority, type Priority, tagColor, tagStyle, todayKey, todoTags, type Person, type Todo } from './store';
import { WithMentions } from './People';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { copyText } from './summary';
import { DueChip, remindItems, WhenAt, whenItems } from './Remind';
import { remindOf } from './reminders';
import { useRemindersContext } from './useReminders';

export const FADE_MS = 900; // matches the todo-leave animation in styles.css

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
/** `now`: the To-Dos list's Now section, drawn as a card. */
export function Group({ leaving, now, children }: { leaving: boolean; now?: boolean; children: ReactNode }) {
  const el = useRef<HTMLElement>(null);
  useCollapse(el, leaving, true);
  return (
    <section ref={el} className={`section${now ? ' now' : ''}${leaving ? ' leaving' : ''}`}>
      {children}
    </section>
  );
}

export function TodoRow({
  todo,
  people,
  hideTag,
  showDoneAt,
  leaving,
  onToggle,
  onChange,
  onDelete,
  categories,
  now,
  from,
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
  /** On the To-Dos list: whether it's in Now, which shows a button on hover to move it in or out. */
  now?: boolean;
  /** In a meeting's "From earlier": the day of the entry it was written in, such as "23 Nov". */
  from?: string;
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
      data-todo={todo.id}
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
        {from ? <span className="todo-from">{from}</span> : !todo.done && <Age since={todo.createdAt} />}
        {showDoneAt && todo.doneAt && <span className="done-at">{timeOf(todo.doneAt)}</span>}
      </span>
      {!todo.done && (
        <span className="todo-actions">
          {now !== undefined && (
            <button
              type="button"
              className={now ? 'icon-btn sm now-btn on' : 'icon-btn sm now-btn'}
              title={now ? 'Take out of Now' : 'Move to Now'}
              onClick={() => onChange({ title: withPriority(todo.title, now ? 0 : 1) })}
            >
              <Icon.Sun width={15} height={15} />
            </button>
          )}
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

export const PRIORITY: Record<Priority, { cls: string; label: string; next: Priority }> = {
  2: { cls: 'urgent', label: 'Urgent', next: -1 },
  1: { cls: 'high', label: 'High', next: 2 },
  0: { cls: '', label: 'Normal', next: 1 },
  [-1]: { cls: 'low', label: 'Low', next: 0 },
};

/**
 * A to-do's priority as a chevron in its own column: ⌃⌃ urgent, ⌃ high, ⌄ low, nothing for normal.
 * Clicking steps through normal → high → urgent → low. In the title it's `!`, `!!` or `?`.
 */
export function PriorityButton({ value, onChange }: { value: Priority; onChange: (p: Priority) => void }) {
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

/** 09:05: the Logbook's heading already says which day. */
function timeOf(t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * How long a to-do has been open, once that means something: from two weeks, a little darker from a month. Younger
 * ones show nothing, so the age reads as "this has been waiting" rather than noise on every row. Never red: an old
 * to-do is a nudge, not an error.
 * Shown as 3w or 2mo, with the exact age on hover.
 */
function Age({ since }: { since: number }) {
  const days = Math.floor((Date.now() - since) / 864e5);
  if (days < 14) return null;
  const level = days >= 30 ? 'old' : 'aging';
  const label = days < 60 ? `${Math.floor(days / 7)}w` : `${Math.floor(days / 30)}mo`;
  return (
    <span className={`age ${level}`} title={`Open for ${days} days`}>
      <Icon.Clock width={12} height={12} />
      {label}
    </span>
  );
}

/** A to-do title with any address shown by its name ("acme/jot #42", "Designing better tooltips"). */
export function TitleWithLinks({ text, people }: { text: string; people: Person[] }) {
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
