/**
 * People in Jot: pills for @mentions, the participants row on a note or entry, and the People page.
 * A person is a file in people/; to-dos and notes refer to them by @handle ("@maya").
 */
import { Fragment, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { PaneDivider } from './PaneDivider';
import * as Icon from './icons';
import { MarkdownEditor } from './MarkdownEditor';
import { addPerson, initials, MENTION_RE, mentionsIn, noteText, personColor, personFor, tagColor, type Data, type Note, type Person } from './store';
import { useOfferUndo } from './Undo';

/** A person's colour: the same one their name gets everywhere. */
export { personColor } from './store';

/** "@maya" shown as a pill with their initial and first name. Unknown handles show as a plain grey pill. */
export function MentionPill({ handle, people }: { handle: string; people: Person[] }) {
  const p = personFor(people, handle);
  const color = p ? personColor(p.handle) : '#8e8e93';
  return (
    <span className={p ? 'mention' : 'mention unknown'} title={p ? `${p.name} (@${p.handle})` : `@${handle} isn't in People yet`} style={{ color, background: `${color}1a` }}>
      <i style={{ background: color }}>{initials(p?.name ?? handle)}</i>
      {p ? p.name.split(/\s+/)[0] : `@${handle}`}
    </span>
  );
}

/** Text with its @mentions shown as pills. */
export function WithMentions({ text, people }: { text: string; people: Person[] }) {
  const parts: (string | { handle: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION_RE)) {
    const at = m.index! + m[1].length;
    parts.push(text.slice(last, at), { handle: m[2] });
    last = at + 1 + m[2].length;
  }
  parts.push(text.slice(last));
  return (
    <>
      {parts.map((p, i) => (typeof p === 'string' ? <Fragment key={i}>{p}</Fragment> : <MentionPill key={i} handle={p.handle} people={people} />))}
    </>
  );
}

/** People matching what's typed: first names and handles first, then anywhere in the name. */
export function matchPeople(people: Person[], q: string, exclude: string[] = []) {
  const s = q.trim().toLowerCase();
  const pool = people.filter((p) => !exclude.includes(p.handle));
  if (!s) return [...pool].sort((a, b) => a.name.localeCompare(b.name));
  const starts = pool.filter((p) => p.handle.startsWith(s) || p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(s)));
  const rest = pool.filter((p) => !starts.includes(p) && p.name.toLowerCase().includes(s));
  return [...starts, ...rest];
}

/**
 * Who a note or entry is with: their pills, × to take someone off, + to add (anyone in People, or a
 * new name, which becomes a person), and "Same as last time" when there's an earlier list to copy.
 */
export function Participants({
  value,
  data,
  setData,
  onChange,
  lastTime,
  label = 'With',
  list = false,
}: {
  value: string[];
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  onChange: (handles: string[]) => void;
  /** Who was there last time: offered as "Same as last time" when it differs. */
  lastTime?: string[];
  label?: string;
  /** In a panel: a search field on top and one row per person, instead of pills in a line. */
  list?: boolean;
}) {
  const [adding, setAdding] = useState(list);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (adding) input.current?.focus();
  }, [adding]);
  const nameOf = (h: string) => personFor(data.people, h)?.name ?? h;

  const options = matchPeople(data.people, q, value).slice(0, 7);
  const isNew = q.trim().length > 0 && !data.people.some((p) => p.name.toLowerCase() === q.trim().toLowerCase());
  const total = options.length + (isNew ? 1 : 0);
  const same = !!lastTime?.length && !(lastTime.length === value.length && lastTime.every((h) => value.includes(h)));

  const choose = (i: number) => {
    if (i < options.length) onChange([...value, options[i].handle]);
    else if (isNew) {
      const { data: next, person } = addPerson(data, q);
      setData(next);
      onChange([...value, person.handle]);
    }
    setQ('');
    setPick(0);
  };

  const field = (
        <span className="participant-add">
          <input
            ref={input}
            value={q}
            placeholder={list ? 'Add someone…' : 'Name…'}
            aria-label="Add a participant"
            onChange={(e) => {
              setQ(e.target.value);
              setPick(0);
            }}
            onBlur={() => !list && setTimeout(() => (setAdding(false), setQ('')), 120)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && total) {
                e.preventDefault();
                choose(pick);
              } else if (e.key === 'ArrowDown' && total) {
                e.preventDefault();
                setPick((p) => (p + 1) % total);
              } else if (e.key === 'ArrowUp' && total) {
                e.preventDefault();
                setPick((p) => (p - 1 + total) % total);
              } else if (e.key === 'Escape' && !list) {
                setAdding(false);
                setQ('');
              } else if (e.key === 'Backspace' && !q && value.length) onChange(value.slice(0, -1));
            }}
          />
          {total > 0 && (!list || q.trim()) && (
            <div className={list ? 'suggest inline' : 'suggest'} role="listbox">
              {options.map((p, i) => (
                <button key={p.id} type="button" role="option" aria-selected={i === pick} className={i === pick ? 'on' : undefined} onMouseDown={(e) => (e.preventDefault(), choose(i))}>
                  <i style={{ background: personColor(p.handle) }} />
                  {p.name} <span className="suggest-quiet">@{p.handle}</span>
                </button>
              ))}
              {isNew && (
                <button type="button" role="option" aria-selected={pick === options.length} className={pick === options.length ? 'on' : undefined} onMouseDown={(e) => (e.preventDefault(), choose(options.length))}>
                  <Icon.Plus width={12} height={12} /> Add “{q.trim()}” to People
                </button>
              )}
            </div>
          )}
        </span>
  );

  if (list)
    return (
      <div className="pp">
        <div className="pp-head">
          <span className="pp-label">{label}</span>
          {value.length > 0 && <span className="pp-count">{value.length}</span>}
          {same && (
            <button type="button" className="text-btn pp-same" title={lastTime!.map(nameOf).join(', ')} onClick={() => onChange([...lastTime!])}>
              Same as last time
            </button>
          )}
        </div>
        <div className="pp-search">
          <Icon.Search width={13} height={13} />
          {field}
        </div>
        {value.length > 0 ? (
          <ul className="pp-list">
            {value.map((h) => (
              <li key={h} className="pp-row">
                <span className="pp-av" style={{ background: personColor(h) }}>
                  {initials(nameOf(h))}
                </span>
                <span className="pp-name">{nameOf(h)}</span>
                <span className="pp-handle">@{h}</span>
                <button type="button" className="pp-x" aria-label={`Remove ${nameOf(h)}`} title="Remove" onClick={() => onChange(value.filter((x) => x !== h))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pp-empty">Nobody yet — add who came.</p>
        )}
      </div>
    );

  return (
    <div className="participants">
      <span className="participants-label">{label}</span>
      {value.map((h) => (
        <span key={h} className="participant">
          <MentionPill handle={h} people={data.people} />
          <button type="button" className="participant-x" aria-label={`Remove ${personFor(data.people, h)?.name ?? h}`} onClick={() => onChange(value.filter((x) => x !== h))}>
            ×
          </button>
        </span>
      ))}
      {adding ? (
        field
      ) : (
        <button type="button" className="participant-plus" aria-label="Add a participant" title="Add a participant" onClick={() => setAdding(true)}>
          <Icon.Plus width={12} height={12} />
          {!value.length && <span>Add people</span>}
        </button>
      )}
      {same && (
        <button type="button" className="text-btn same-as-last" title={lastTime!.map((h) => personFor(data.people, h)?.name ?? h).join(', ')} onClick={() => onChange([...lastTime!])}>
          Same as last time
        </button>
      )}
    </div>
  );
}

/** The People page: everyone, and for the one picked, their details and where they're mentioned. */
export function PeopleView({ data, setData }: { data: Data; setData: Dispatch<SetStateAction<Data>> }) {
  const offerUndo = useOfferUndo();
  const people = useMemo(() => [...data.people].sort((a, b) => a.name.localeCompare(b.name)), [data.people]);
  const [openId, setOpenId] = useState<string | null>(people[0]?.id ?? null);
  useEffect(() => {
    const onOpen = (e: Event) => setOpenId((e as CustomEvent<string>).detail);
    window.addEventListener('jot:open-person', onOpen);
    return () => window.removeEventListener('jot:open-person', onOpen);
  }, []);
  const [newName, setNewName] = useState('');
  const open = data.people.find((p) => p.id === openId) ?? null;
  const update = (id: string, patch: Partial<Person>) => setData((d) => ({ ...d, people: d.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));

  const add = () => {
    const name = newName.trim();
    if (!name) return;
    const { data: next, person } = addPerson(data, name);
    setData(next);
    setOpenId(person.id);
    setNewName('');
  };

  // Where they come up: to-dos and notes that @mention them, and their 1:1. Who came to a meeting isn't kept
  // (older files may still list it), so that doesn't count.
  const todos = open ? data.todos.filter((t) => !t.done && mentionsIn(t.title).includes(open.handle)) : [];
  const isThem = (h: string) => personFor(data.people, h)?.id === open?.id;
  const group = (n: Note) => !n.entries || ((n.people?.length ?? 0) !== 1 && !/^1[:-]1\b/i.test(n.title.trim()));
  const notes = open
    ? data.notes.filter(
        (n) =>
          mentionsIn(noteText(n)).includes(open.handle) ||
          (!group(n) && ((n.people ?? []).some(isThem) || (n.entries ?? []).some((e) => (e.people ?? []).some(isThem)))),
      )
    : [];

  return (
    <div className="people-split">
      <div className="people-list">
        <header className="page-head small">
          <h1>People</h1>
        </header>
        <form
          className="people-add"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Icon.Plus width={14} height={14} />
          <input value={newName} placeholder="Add someone…" aria-label="Add someone" onChange={(e) => setNewName(e.target.value)} />
        </form>
        {people.length === 0 && <p className="empty">No one yet. Add someone above, or type @name in a to-do or note.</p>}
        {people.map((p) => (
          <button key={p.id} type="button" className={p.id === openId ? 'person-row on' : 'person-row'} onClick={() => setOpenId(p.id)}>
            <span className="avatar" style={{ background: personColor(p.handle) }}>
              {initials(p.name)}
            </span>
            <span className="person-text">
              <span className="person-name">{p.name}</span>
              <span className="person-handle">@{p.handle}</span>
            </span>
          </button>
        ))}
      </div>
      <PaneDivider kind="list" />
      <div className="person-pane">
        {open ? (
          <div className="person-detail">
            <div className="person-head">
              <span className="avatar big" style={{ background: personColor(open.handle) }}>
                {initials(open.name)}
              </span>
              <div className="person-head-text">
                <input className="note-title" value={open.name} aria-label="Name" onChange={(e) => update(open.id, { name: e.target.value })} />
                <span className="person-handle">
                  Mention as <b>@{open.handle}</b>
                </span>
              </div>
              <button
                type="button"
                className="icon-btn"
                title="Remove from People"
                onClick={() => {
                  const before = data;
                  setData((d) => ({ ...d, people: d.people.filter((p) => p.id !== open.id) }));
                  setOpenId(null);
                  offerUndo(`Removed ${open.name} from People`, () => setData(before));
                }}
              >
                <Icon.Trash />
              </button>
            </div>
            <MarkdownEditor
              key={open.id}
              className="person-details"
              label="About them"
              value={open.details ?? ''}
              placeholder="Role, team, what they're working on…"
              onChange={(v) => update(open.id, { details: v })}
              people={data.people}
            />
            {(todos.length > 0 || notes.length > 0) && (
              <section className="section">
                <h2 className="section-head">Comes up in</h2>
                {todos.map((t) => (
                  <div key={t.id} className="person-ref">
                    <Icon.Todos width={14} height={14} className="c-blue" /> <WithMentions text={t.title} people={data.people} />
                  </div>
                ))}
                {notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className="person-ref link"
                    onClick={() => window.dispatchEvent(new CustomEvent('jot:goto-note', { detail: n.id }))}
                  >
                    <Icon.Note width={14} height={14} className="c-orange" /> {n.title || 'Untitled'}
                  </button>
                ))}
              </section>
            )}
          </div>
        ) : (
          <p className="empty">Choose someone on the left.</p>
        )}
      </div>
    </div>
  );
}

/**
 * Who was there, small enough to sit on a recurring note's date line: overlapping initials,
 * or "+ People" when nobody's added. Click to change them in a little panel.
 */
export function ParticipantsChip(props: Parameters<typeof Participants>[0]) {
  const { value, data } = props;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const names = value.map((h) => personFor(data.people, h)?.name ?? h);
  return (
    <span className="people-chip" ref={box}>
      <button
        type="button"
        className={value.length ? 'people-chip-btn' : 'people-chip-btn empty'}
        title={value.length ? undefined : 'Add who was there'}
        aria-label={value.length ? `${names.join(', ')}. Change who was there` : undefined}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {value.length ? (
          <span className="people-stack">
            {value.slice(0, 5).map((h, i) => (
              <i key={h} data-name={names[i]} style={{ background: personColor(h), zIndex: 10 - i }}>
                {initials(names[i])}
              </i>
            ))}
            {value.length > 5 && (
              <i className="more" data-name={names.slice(5).join(', ')}>
                +{value.length - 5}
              </i>
            )}
          </span>
        ) : (
          <>
            <Icon.Plus width={11} height={11} /> People
          </>
        )}
      </button>
      {open && (
        <span className="people-pop">
          <Participants {...props} list />
        </span>
      )}
    </span>
  );
}
