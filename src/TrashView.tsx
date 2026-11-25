import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { withoutMarkers } from './actions';
import * as Icon from './icons';
import { ago, dayLabel, plainTitle, purge, restore, type Data, type Trashed } from './store';

type Props = { data: Data; setData: Dispatch<SetStateAction<Data>> };

/** A button that asks once more before doing something you can't take back. */
function ConfirmButton({ label, confirm, onConfirm, className = '' }: { label: string; confirm: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      className={`text-btn ${className} ${armed ? 'danger armed' : ''}`}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      onBlur={() => setArmed(false)}
    >
      {armed ? confirm : label}
    </button>
  );
}

const title = (t: Trashed) =>
  t.kind === 'todo' ? plainTitle(t.item.title) || t.item.title : t.kind === 'note' ? t.item.title || 'Untitled' : `${dayLabel(t.item.date, true)} entry`;

function detail(t: Trashed) {
  if (t.kind === 'todo') return 'To-do';
  if (t.kind === 'entry') return `From “${t.noteTitle || 'Untitled'}”`;
  return t.item.entries ? `Recurring note · ${t.item.entries.length} ${t.item.entries.length === 1 ? 'entry' : 'entries'}` : 'Note';
}

function preview(t: Trashed) {
  const raw = t.kind === 'todo' ? '' : t.kind === 'entry' ? t.item.body : t.item.entries ? (t.item.entries[0]?.body ?? '') : t.item.body;
  const text = withoutMarkers(raw);
  return text.replace(/\s+/g, ' ').trim();
}

/** "just now", "5 min ago", "yesterday", "on Mon 17 Nov". */
function deletedWhen(t: number) {
  const s = ago(t);
  if (/ago$|^Just/.test(s)) return s.toLowerCase();
  return s === 'Yesterday' || s === 'Today' ? s.toLowerCase() : `on ${s}`;
}

export function TrashView({ data, setData }: Props) {
  const items = [...data.trash].sort((a, b) => b.deletedAt - a.deletedAt);
  return (
    <div className="page">
      <header className="page-head">
        <span className="page-icon c-quiet">
          <Icon.Trash width={26} height={26} />
        </span>
        <h1>Trash</h1>
        {items.length > 0 && (
          <ConfirmButton
            label="Empty Trash"
            confirm={`Delete ${items.length} ${items.length === 1 ? 'item' : 'items'} forever?`}
            onConfirm={() => setData((d) => ({ ...d, trash: [] }))}
          />
        )}
      </header>
      {items.length === 0 ? (
        <p className="empty">Trash is empty</p>
      ) : (
        <>
          <p className="trash-hint">Deleted to-dos and notes stay here until you restore them or delete them for good.</p>
          <ul className="trash-list">
            {items.map((t) => {
              const p = preview(t);
              return (
                <li key={t.item.id} className="trash-row">
                  <span className="trash-icon">
                    {t.kind === 'todo' ? <Icon.Todos className="c-blue" width={17} height={17} /> : t.kind === 'note' && t.item.entries ? <Icon.Repeat className="c-orange" width={17} height={17} /> : <Icon.Note className="c-orange" width={17} height={17} />}
                  </span>
                  <span className="trash-main">
                    <span className="trash-title">{title(t)}</span>
                    {p && <span className="trash-preview">{p}</span>}
                    <span className="trash-meta">
                      {detail(t)} · Deleted {deletedWhen(t.deletedAt)}
                    </span>
                  </span>
                  <span className="trash-actions">
                    <button type="button" className="text-btn" onClick={() => setData((d) => restore(d, t.item.id))}>
                      Restore
                    </button>
                    <ConfirmButton label="Delete" confirm="Delete forever?" onConfirm={() => setData((d) => purge(d, t.item.id))} />
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
