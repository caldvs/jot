/** Buttons and hooks the note editors share: Copy for Teams, the template picker, a note's menu, adding a person. */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { TodosView } from './TodosView';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { addPerson, noteTag, tagStyle, todoTags, type Data, type Note } from './store';
import { copyForTeams, type SummaryStyle } from './summary';
import { groupTemplates, templateById, useTemplates } from './templates';
import { actionsIn } from './actions';
import { isRecurring } from './noteHelpers';

/** A copy button: the note or meeting written up for Teams (formatted when pasted there). */
/** `label`: a word button ("Copy") instead of the icon, as a note in Notes has. */
export function CopyMenu({ make, small, label }: { make: (style: SummaryStyle) => string; small?: boolean; label?: boolean }) {
  const notice = useOfferUndo();
  const copy = async () => {
    const ok = await copyForTeams(make('markdown'), make('plain'));
    notice(ok ? 'Copied for Teams' : 'Couldn’t copy');
  };
  return (
    <span className="copy-menu">
      {label ? (
        <button type="button" className="text-btn" title="Copy for Teams" onClick={copy}>
          Copy
        </button>
      ) : (
        <button type="button" className={small ? 'icon-btn sm' : 'icon-btn'} title="Copy for Teams" onClick={copy}>
          <Icon.Copy width={small ? 14 : 17} height={small ? 14 : 17} />
        </button>
      )}
    </span>
  );
}

/** "Template ▾" by New entry: what each new entry in this recurring note starts from. */
export function TemplatePicker({ value, onChange }: { value?: string; onChange: (id: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const templates = useTemplates();
  const current = templateById(value);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const pick = (id: string | undefined) => {
    onChange(id);
    setOpen(false);
  };
  return (
    <span className="tpl-pick" ref={box}>
      <button type="button" className={`seg${open ? ' on' : ''}${current ? '' : ' unset'}`} title="New notes start from this template" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon.Template width={14} height={14} />
        <span className="seg-label">{current ? current.name : 'No template'}</span>
        <svg className="seg-chev" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
          <path d="M2 3.5l3 3 3-3" />
        </svg>
      </button>
      {open && (
        <span className="fmt-menu tpl-menu right" role="menu">
          <span className="tpl-scroll">
            <span className="tpl-head">New entries start with</span>
            <button type="button" role="menuitemradio" aria-checked={!current} className={`fmt-menu-item${!current ? ' on' : ''}`} onClick={() => pick(undefined)}>
              <span>Nothing (blank)</span>
            </button>
            {groupTemplates(templates).map(([group, list]) => (
              <span key={group} className="tpl-group">
                <span className="tpl-head">{group}</span>
                {list.map((t) => (
                  <button key={t.id} type="button" role="menuitemradio" aria-checked={t.id === value} className={`fmt-menu-item${t.id === value ? ' on' : ''}`} onClick={() => pick(t.id)}>
                    <span>{t.name}</span>
                  </button>
                ))}
              </span>
            ))}
          </span>
          <span className="tpl-foot">
            <button type="button" className="fmt-menu-item quiet" onClick={() => (setOpen(false), window.dispatchEvent(new CustomEvent('jot:manage-templates', { detail: value })))}>
              <span>Edit templates…</span>
            </button>
          </span>
        </span>
      )}
    </span>
  );
}

/** To-dos added inside a note. Each gets the note's title as a #tag, so To-Dos groups them under it. */
export function NoteActions({ note, data, setData }: { note: Note; data: Data; setData: Dispatch<SetStateAction<Data>> }) {
  const meeting = isRecurring(note);
  const tag = noteTag(note);
  const open = tag ? data.todos.filter((t) => !t.done && todoTags(t).includes(tag)) : [];
  if (meeting && tag) {
    // A meeting's actions are written in its notes. Up here: what's still open from earlier meetings, to go
    // through at the start of this one. The newest notes' own actions are in them, so they're left out.
    const newest = note.entries?.[0];
    const own = [...actionsIn(note)].filter(([, e]) => e === newest).map(([id]) => id);
    const earlier = open.filter((t) => !own.includes(t.id));
    if (!earlier.length) return null;
    return (
      <section className="note-actions still-open">
        <h3 className="note-actions-head">
          Still open
          <span className="note-actions-count">· {earlier.length} from earlier meetings</span>
        </h3>
        <TodosView key={tag} scope={{ kind: 'note', tag, except: own, noAdd: true }} data={data} setData={setData} embedded />
      </section>
    );
  }
  return (
    <section className="note-actions">
      <h3 className="note-actions-head">
        Actions
        {open.length > 0 && <span className="note-actions-count">{open.length} open</span>}
        <span className="grow" />
        {tag && (
          <span className="tag" style={tagStyle(tag)}>
            #{tag}
          </span>
        )}
      </h3>
      {tag ? (
        <TodosView key={tag} scope={{ kind: 'note', tag }} data={data} setData={setData} embedded />
      ) : (
        <p className="note-actions-hint">Give the note a title to add actions. They’ll be tagged with it.</p>
      )}
    </section>
  );
}

/** For the editor's @ suggestions: adds a name to People and gives back their handle. */
export function useAddPerson(data: Data, setData: Dispatch<SetStateAction<Data>>) {
  const latest = useRef(data);
  latest.current = data;
  return (name: string) => {
    const { data: next, person } = addPerson(latest.current, name);
    latest.current = next;
    setData(next);
    return person.handle;
  };
}
