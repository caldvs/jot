/**
 * Scratches: every text scratch down the left, newest change first, and the open one beside it to write in. Some are
 * attached to a meeting day (saved there from the scratch pad) and say which; others belong to no meeting, started
 * here with + or saved from the pad to "Scratches only". Whiteboards have their own place (WhiteboardsView.tsx).
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import * as Icon from './icons';
import { ownerOf } from './boards';
import { useOfferUndo } from './Undo';
import { useDiscard } from './Discard';
import { edited } from './WhiteboardsView';
import { uid, type Data, type Scratch } from './store';

const firstLine = (s: string) => s.split('\n').find((l) => l.trim())?.trim() ?? '';

/** The scratch to open when Scratches next shows, if one was asked for. */
export const wantedScratch = { id: null as string | null };
/** Go to Scratches with this scratch open (App.tsx listens). */
export const showScratch = (id: string) => window.dispatchEvent(new CustomEvent('jot:show-scratch', { detail: id }));

export function ScratchesView({ data, setData, openNote }: { data: Data; setData: Dispatch<SetStateAction<Data>>; openNote: (id: string) => void }) {
  const list = [...(data.scratches ?? [])].sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt));
  const [openId, setOpenId] = useState<string | null>(() => {
    const w = wantedScratch.id;
    wantedScratch.id = null;
    return w ?? list[0]?.id ?? null;
  });
  useEffect(() => {
    const onOpen = (e: Event) => {
      wantedScratch.id = null;
      setOpenId((e as CustomEvent<string>).detail);
    };
    window.addEventListener('jot:open-scratch', onOpen);
    return () => window.removeEventListener('jot:open-scratch', onOpen);
  }, []);
  const open = list.find((s) => s.id === openId) ?? null;
  const offerUndo = useOfferUndo();
  // Right-click a scratch to discard it (with a warning when it's in a meeting).
  const discard = useDiscard(data, setData, (d) => d.item.id === openId && setOpenId(list.find((x) => x.id !== d.item.id)?.id ?? null));

  // A scratch started here and left empty doesn't stay.
  const was = useRef(openId);
  useEffect(() => {
    const left = was.current;
    was.current = openId;
    if (left && left !== openId) setData((d) => (d.scratches?.some((s) => s.id === left && !s.text.trim()) ? { ...d, scratches: d.scratches.filter((s) => s.id !== left) } : d));
  }, [openId, setData]);

  const add = () => {
    const now = Date.now();
    const s: Scratch = { id: uid(), createdAt: now, updatedAt: now, text: '' };
    setData((d) => ({ ...d, scratches: [...(d.scratches ?? []), s] }));
    setOpenId(s.id);
  };
  const write = (id: string, text: string) => setData((d) => ({ ...d, scratches: (d.scratches ?? []).map((s) => (s.id === id ? { ...s, text, updatedAt: Date.now() } : s)) }));
  const remove = (s: Scratch) => {
    setData((d) => ({ ...d, scratches: (d.scratches ?? []).filter((x) => x.id !== s.id) }));
    setOpenId(list.find((x) => x.id !== s.id)?.id ?? null);
    // An empty one goes quietly.
    if (!s.text.trim()) return;
    offerUndo('Deleted the scratch', () => {
      setData((d) => ({ ...d, scratches: [...(d.scratches ?? []).filter((x) => x.id !== s.id), s] }));
      setOpenId(s.id);
    });
  };

  return (
    <div className="people-split boards-page">
      <div className="people-list">
        <header className="page-head small">
          <h1>Scratches</h1>
          <button type="button" className="icon-btn" title="New scratch" onClick={add}>
            <Icon.Plus width={16} height={16} />
          </button>
        </header>
        {list.map((s) => {
          const at = ownerOf(data, s.for);
          return (
            <button key={s.id} type="button" className={s.id === openId ? 'person-row board-row on' : 'person-row board-row'} onClick={() => setOpenId(s.id)} onContextMenu={(e) => discard.open(e, { kind: 'scratch', item: s })}>
              <span className="board-row-title">
                <span className="board-row-text">{firstLine(s.text) || 'Empty scratch'}</span>
              </span>
              <span className="board-row-sub">
                {at ? `${at.note.title.trim() || 'Meeting'} · ` : ''}
                {edited(s.updatedAt ?? s.createdAt)}
              </span>
            </button>
          );
        })}
        {discard.element}
        {!list.length && <p className="boards-none">No scratches yet. Start one with +, or with the scratch pad (⌃⌥N).</p>}
      </div>
      {open ? (
        <ScratchEditor key={open.id} scratch={open} data={data} onText={(t) => write(open.id, t)} onDelete={() => remove(open)} openNote={openNote} />
      ) : (
        <div className="tpls-empty">
          <button type="button" className="scratch-btn primary" onClick={add}>
            New scratch
          </button>
        </div>
      )}
    </div>
  );
}

/** Which meeting it's attached to, as a link there. Nothing when it isn't. */
export function OwnerLink({ data, id, openNote }: { data: Data; id?: string; openNote: (id: string) => void }) {
  const at = ownerOf(data, id);
  if (!at) return null;
  return (
    <button type="button" className="board-owner" title="Open the meeting" onClick={() => openNote(at.note.id)}>
      <Icon.Meetings width={13} height={13} />
      {at.note.title.trim() || 'Meeting'}
      {at.date && ` · ${new Date(`${at.date}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`}
    </button>
  );
}

function ScratchEditor({ scratch, data, onText, onDelete, openNote }: { scratch: Scratch; data: Data; onText: (t: string) => void; onDelete: () => void; openNote: (id: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  // A new, empty one: ready to type.
  useEffect(() => {
    if (!scratch.text) field.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when it opens
  const made = new Date(scratch.createdAt);
  return (
    <div className="board-editor">
      <div className="editor-bar board-bar">
        <span className="scratches-name">
          Scratch
          <span>
            {made.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, {made.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </span>
        <OwnerLink data={data} id={scratch.for} openNote={openNote} />
        <span className="editor-actions">
          <button type="button" className="icon-btn" title="Delete scratch" onClick={onDelete}>
            <Icon.Trash />
          </button>
        </span>
      </div>
      <textarea ref={field} className="scratches-text" value={scratch.text} spellCheck={false} aria-label="Scratch" onChange={(e) => onText(e.target.value)} />
    </div>
  );
}
