import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ClipboardEvent, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { folder } from './folder';
import { TodosView } from './TodosView';
import { DatePicker } from './DatePicker';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { ago, dayLabel, noteTag, restore, retag, slugTag, tagColor, tagStyle, tagsOf, todayKey, todoTags, trashEntry, trashNote, uid, type Data, type Entry, type Note } from './store';

type Props = { tag?: string; data: Data; setData: Dispatch<SetStateAction<Data>> };

const isRecurring = (n: Note) => Array.isArray(n.entries);
/** A note nobody wrote anything in. */
const isBlank = (n: Note) => !n.title.trim() && !n.body.trim() && !(n.entries ?? []).some((e) => e.body.trim());

export function NotesView({ tag, data, setData }: Props) {
  const matching = data.notes.filter((n) => !tag || tagsOf(n).includes(tag));
  // Recurring notes: the one you last wrote an entry for first. One-time notes: newest first.
  const lastEntry = (n: Note) => n.entries?.find((e) => e.body.trim())?.date ?? '';
  const recurring = matching.filter(isRecurring).sort((a, b) => lastEntry(b).localeCompare(lastEntry(a)) || b.updatedAt - a.updatedAt);
  const oneTime = matching.filter((n) => !isRecurring(n)).sort((a, b) => b.updatedAt - a.updatedAt);
  const [openId, setOpenId] = useState<string | null>((recurring[0] ?? oneTime[0])?.id ?? null);
  const [fresh, setFresh] = useState<string | null>(null);
  const open = data.notes.find((n) => n.id === openId) ?? null;

  useEffect(() => {
    const onOpen = (e: Event) => setOpenId((e as CustomEvent<string>).detail);
    window.addEventListener('jot:open-note', onOpen);
    return () => window.removeEventListener('jot:open-note', onOpen);
  }, []);

  // Leaving a note: throw it away if nothing was written; drop a recurring note's empty entries.
  const select = (id: string | null) => {
    if (open && open.id !== id) {
      if (isBlank(open)) setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== open.id) }));
      else if (open.entries?.some((e) => !e.body.trim()))
        setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === open.id ? { ...n, entries: n.entries!.filter((e) => e.body.trim()) } : n)) }));
    }
    setOpenId(id);
  };

  const create = (recur: boolean) => {
    const now = Date.now();
    const n: Note = recur
      ? { id: uid(), title: '', body: '', createdAt: now, updatedAt: now, entries: [newEntry(tag)] }
      : { id: uid(), title: '', body: tag ? `\n\n#${tag}` : '', createdAt: now, updatedAt: now };
    setData((d) => ({ ...d, notes: [...d.notes, n] }));
    setFresh(n.id);
    select(n.id);
  };
  const update = (patch: Partial<Note>) =>
    setData((d) => {
      const note = d.notes.find((n) => n.id === openId);
      if (!note) return d;
      let next = { ...note, ...patch, updatedAt: Date.now() };
      // Renamed: its actions' #tag follows the new title. Cleared: the old tag stays until there's a new title.
      if (patch.title !== undefined && slugTag(patch.title)) {
        const from = noteTag(note);
        const to = slugTag(patch.title);
        if (from !== to) d = retag(d, from, to);
        next = { ...next, actionTag: to };
      }
      return { ...d, notes: d.notes.map((n) => (n.id === note.id ? next : n)) };
    });
  const actions = open && <NoteActions note={open} data={data} setData={setData} />;
  const offerUndo = useOfferUndo();
  const remove = () => {
    const gone = open;
    if (!gone) return;
    const rest = [...recurring, ...oneTime].filter((n) => n.id !== gone.id);
    setData((d) => trashNote(d, gone.id));
    setOpenId(rest[0]?.id ?? null);
    offerUndo(`Moved “${gone.title || 'Untitled'}” to Trash`, () => {
      setData((d) => restore(d, gone.id));
      setOpenId(gone.id);
    });
  };
  const removeEntry = (noteId: string, entry: Entry) => {
    // An empty entry is just removed; one with writing in it goes to the Trash.
    if (!entry.body.trim()) {
      setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === noteId ? { ...n, entries: n.entries!.filter((e) => e.id !== entry.id) } : n)) }));
      return;
    }
    setData((d) => trashEntry(d, noteId, entry.id));
    offerUndo(`Moved the ${dayLabel(entry.date, true)} entry to Trash`, () => setData((d) => restore(d, entry.id)));
  };

  const card = (n: Note) => {
    const latest = n.entries?.[0];
    const text = (latest ? latest.body : n.body).replace(IMAGE_MD, '🖼 Image').replace(/\s+/g, ' ').trim();
    return (
      <button key={n.id} type="button" className={n.id === openId ? 'note-card on' : 'note-card'} onClick={() => select(n.id)}>
        <span className="note-card-title">
          {isRecurring(n) && <Icon.Repeat width={13} height={13} className="c-purple" />}
          {n.title.trim() || (isRecurring(n) ? 'New recurring note' : 'New note')}
        </span>
        <span className="note-card-snippet">{text || 'No additional text'}</span>
        <span className="note-card-date">
          {isRecurring(n) ? (
            <>
              {n.entries!.length} {n.entries!.length === 1 ? 'entry' : 'entries'}
              {latest && ` · last ${dayLabel(latest.date, true)}`}
            </>
          ) : (
            ago(n.updatedAt)
          )}
        </span>
      </button>
    );
  };

  return (
    <div className="notes">
      <div className="note-list">
        <header className="note-list-head">
          <h2>{tag ? `#${tag}` : 'Notes'}</h2>
          <button type="button" className="icon-btn" title="New note" onClick={() => create(false)}>
            <Icon.Compose />
          </button>
        </header>
        <div className="note-list-scroll">
          <div className="note-group">
            <span>Recurring</span>
            <button type="button" className="icon-btn sm" title="New recurring note (weekly meeting, 1:1…)" onClick={() => create(true)}>
              <Icon.Plus width={14} height={14} />
            </button>
          </div>
          {recurring.map(card)}
          {!recurring.length && (
            <button type="button" className="note-hint" onClick={() => create(true)}>
              For meetings and 1:1s: one note with a dated entry each time.
            </button>
          )}
          {oneTime.length > 0 && (
            <div className="note-group">
              <span>Notes</span>
            </div>
          )}
          {oneTime.map(card)}
        </div>
      </div>

      <div className="editor">
        {open && isRecurring(open) ? (
          <RecurringEditor key={open.id} note={open} autoFocus={fresh === open.id} onChange={update} onDelete={remove} onDeleteEntry={(e) => removeEntry(open.id, e)} actions={actions} />
        ) : open ? (
          <NoteEditor
            key={open.id}
            note={open}
            autoFocus={fresh === open.id}
            onChange={update}
            onDelete={remove}
            actions={actions}
            onMakeRecurring={() =>
              update({
                body: '',
                entries: open.body.trim() ? [{ id: uid(), date: todayKey(), body: open.body, createdAt: Date.now() }] : [newEntry()],
              })
            }
          />
        ) : (
          <div className="editor-empty">
            <Icon.Note className="c-orange" width={40} height={40} />
            <p>Select a note, or start a new one.</p>
            <div className="editor-empty-actions">
              <button type="button" className="btn" onClick={() => create(false)}>
                New Note
              </button>
              <button type="button" className="btn secondary" onClick={() => create(true)}>
                New Recurring Note
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const newEntry = (tag?: string): Entry => ({ id: uid(), date: todayKey(), body: tag ? `\n\n#${tag}` : '', createdAt: Date.now() });

const HASHTAG = /(^|\s)(#[\p{L}\d][\p{L}\d/_-]*)/gu;

/**
 * A text area whose #tags show as coloured chips while you type. The text area's own text is invisible;
 * an identical copy underneath draws it, with the tags styled. Same font and wrapping, so they line up exactly.
 */
const TaggedText = forwardRef<
  HTMLTextAreaElement,
  {
    className: string;
    value: string;
    placeholder?: string;
    onChange: (v: string) => void;
    onPaste?: (e: ClipboardEvent<HTMLTextAreaElement>) => void;
  }
>(function TaggedText({ className, value, placeholder, onChange, onPaste }, ref) {
  const inner = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => inner.current!, []);
  // Grows to fit its text, so the note scrolls as one page rather than in boxes.
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of value.matchAll(HASHTAG)) {
    const start = m.index! + m[1].length;
    parts.push(value.slice(at, start));
    parts.push(
      <span key={start} className="tag inline" style={tagStyle(m[2].slice(1).toLowerCase())}>
        {m[2]}
      </span>,
    );
    at = start + m[2].length;
  }
  parts.push(value.slice(at));
  return (
    <div className={`tagged ${className}-wrap`}>
      <div className={`${className} tagged-copy`} aria-hidden="true">
        {parts}
        {/* a trailing newline needs something after it to take up its line */}
        {'\u200b'}
      </div>
      <textarea ref={inner} rows={1} className={className} value={value} placeholder={placeholder} spellCheck onChange={(e) => onChange(e.target.value)} onPaste={onPaste} />
    </div>
  );
});

/** A line that is only an image: `![alt](attachments/photo.png)`. */
const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(<?([^)>]+?)>?\)\s*$/;
/** Image markdown anywhere in text, for previews and word counts. */
const IMAGE_MD = /!\[[^\]]*\]\([^)]*\)/g;

type Block = { kind: 'text'; text: string } | { kind: 'image'; line: string; alt: string; src: string };

function toBlocks(value: string): Block[] {
  const blocks: Block[] = [];
  for (const line of value.split('\n')) {
    const img = IMAGE_LINE.exec(line);
    const last = blocks[blocks.length - 1];
    if (img) blocks.push({ kind: 'image', line, alt: img[1], src: decodeURI(img[2]) });
    else if (last?.kind === 'text') last.text += `\n${line}`;
    else blocks.push({ kind: 'text', text: line });
  }
  return blocks;
}
const fromBlocks = (blocks: Block[]) => blocks.map((b) => (b.kind === 'text' ? b.text : b.line)).join('\n');

const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'image/svg+xml': 'svg' };
const imageFiles = (list: FileList | DataTransferItemList | null | undefined) =>
  [...(list ?? [])].map((x) => (x instanceof File ? x : x.kind === 'file' ? x.getAsFile() : null)).filter((f): f is File => !!f && f.type in IMAGE_EXT);

/** Saves image files into attachments/ and returns their markdown lines. */
async function saveImages(files: File[], prefix: string) {
  const f = folder;
  if (!f) return [];
  const d = new Date();
  const when = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  return Promise.all(
    files.map(async (file, i) => {
      const path = `attachments/${slugTag(prefix) || 'image'}-${when}${files.length > 1 ? `-${i + 1}` : ''}.${IMAGE_EXT[file.type]}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = '';
      for (let j = 0; j < bytes.length; j += 0x8000) bin += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
      await f.saveImage(path, btoa(bin));
      return `![](${encodeURI(path)})`;
    }),
  );
}

/**
 * Note or entry text with pictures: each image line shows as the image, with the writing around it editable.
 * Paste or drop an image to add it; it's saved in the Jot folder's attachments/.
 */
const NoteText = forwardRef<HTMLTextAreaElement, { className: string; value: string; placeholder: string; imagePrefix: string; onChange: (v: string) => void }>(
  function NoteText({ className, value, placeholder, imagePrefix, onChange }, ref) {
    const blocks = toBlocks(value);
    // Somewhere to keep writing after a picture.
    const trailing = blocks[blocks.length - 1]?.kind === 'image';
    const shown: Block[] = trailing ? [...blocks, { kind: 'text', text: '' }] : blocks;
    const set = (i: number, b: Block | null) => {
      const next = shown.map((x, j) => (j === i ? b : x)).filter((x): x is Block => !!x);
      if (trailing && next[next.length - 1]?.kind === 'text' && !(next[next.length - 1] as { text: string }).text) next.pop();
      onChange(fromBlocks(next));
    };
    const insertImages = async (i: number, files: File[], el?: HTMLTextAreaElement | null) => {
      const lines = await saveImages(files, imagePrefix);
      if (!lines.length) return;
      const b = shown[i];
      const text = b.kind === 'text' ? b.text : '';
      const at = el ? el.selectionStart : text.length;
      const before = text.slice(0, at).replace(/\n$/, '');
      const after = text.slice(at).replace(/^\n/, '');
      const parts = [...(before ? [before] : []), ...lines, after];
      set(i, { kind: 'text', text: parts.join('\n') });
    };
    const firstText = shown.findIndex((b) => b.kind === 'text');
    return (
      <div
        className={`note-text ${className}-text`}
        onDragOver={(e) => imageFiles(e.dataTransfer.items).length && e.preventDefault()}
        onDrop={(e) => {
          const files = imageFiles(e.dataTransfer.files);
          if (!files.length) return;
          e.preventDefault();
          insertImages(shown.length - 1, files);
        }}
      >
        {shown.map((b, i) =>
          b.kind === 'image' ? (
            <NoteImage key={`${i}-${b.src}`} src={b.src} alt={b.alt} onRemove={() => set(i, null)} />
          ) : (
            <TaggedText
              key={i}
              ref={i === firstText ? ref : undefined}
              className={className}
              value={b.text}
              placeholder={value ? undefined : placeholder}
              onChange={(v) => set(i, { kind: 'text', text: v })}
              onPaste={(e) => {
                const files = imageFiles(e.clipboardData.items);
                if (!files.length) return;
                e.preventDefault();
                insertImages(i, files, e.currentTarget);
              }}
            />
          ),
        )}
      </div>
    );
  },
);

const imageUrls = new Map<string, Promise<string>>();

/** An image shown large over the whole window. Click anywhere or press Escape to close. */
function Lightbox({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.preventDefault(), onClose());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="lightbox" role="dialog" aria-label={alt || 'Image'} onClick={onClose}>
      <img src={url} alt={alt} draggable={false} />
    </div>,
    document.body,
  );
}

/** One picture in a note. Click to see it large, over the window. */
function NoteImage({ src, alt, onRemove }: { src: string; alt: string; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false);
  const local = !/^[a-z]+:/i.test(src);
  useEffect(() => {
    if (!local) return setUrl(src);
    if (!folder) return setFailed(true);
    if (!imageUrls.has(src)) imageUrls.set(src, folder.imageUrl(src));
    let live = true;
    imageUrls
      .get(src)!
      .then((u) => live && setUrl(u))
      .catch(() => {
        imageUrls.delete(src);
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [src, local]);
  const name = src.split('/').pop();
  return (
    <figure className="note-image">
      {failed ? (
        <div className="note-image-missing">Image not found: {name}</div>
      ) : url ? (
        <img src={url} alt={alt || name} title="Click to enlarge" onClick={() => setBig(true)} onError={() => setFailed(true)} draggable={false} />
      ) : (
        <div className="note-image-loading" />
      )}
      {big && url && <Lightbox url={url} alt={alt || name || ''} onClose={() => setBig(false)} />}
      <button type="button" className="note-image-remove" title="Remove image from the note (the file stays in attachments/)" onClick={onRemove}>
        ×
      </button>
    </figure>
  );
}

function NoteEditor({
  note,
  autoFocus,
  onChange,
  onDelete,
  onMakeRecurring,
  actions,
}: {
  note: Note;
  autoFocus: boolean;
  onChange: (p: Partial<Note>) => void;
  onDelete: () => void;
  onMakeRecurring: () => void;
  actions: ReactNode;
}) {
  const body = useRef<HTMLTextAreaElement>(null);
  const words = `${note.title} ${note.body.replace(IMAGE_MD, '')}`.trim().split(/\s+/).filter((w) => w && !w.startsWith('#')).length;
  const tags = tagsOf(note);

  return (
    <div className="editor-inner">
      <div className="editor-bar">
        <span className="editor-meta">
          Edited {ago(note.updatedAt).toLowerCase()} · {words} {words === 1 ? 'word' : 'words'}
        </span>
        <span className="editor-actions">
          <button type="button" className="text-btn" title="Turn into a recurring note: this text becomes its first entry" onClick={onMakeRecurring}>
            <Icon.Repeat width={14} height={14} /> Make recurring
          </button>
          <button type="button" className="icon-btn" title="Delete note" onClick={onDelete}>
            <Icon.Trash />
          </button>
        </span>
      </div>
      <div className="editor-scroll">
        <input
          className="note-title"
          value={note.title}
          placeholder="Title"
          autoFocus={autoFocus}
          onChange={(e) => onChange({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              body.current?.focus();
            }
          }}
        />
        {tags.length > 0 && (
          <div className="tags">
            {tags.map((t) => (
              <span key={t} className="tag" style={tagStyle(t)}>
                #{t}
              </span>
            ))}
          </div>
        )}
        <NoteText ref={body} className="note-body" value={note.body} placeholder="Start writing… paste or drop images in too" imagePrefix={note.title} onChange={(v) => onChange({ body: v })} />
        {actions}
      </div>
    </div>
  );
}

/** How many earlier entries show before "Show earlier". */
const SHOWN = 4;

/** A recurring note: a title, then a log of dated entries, newest first, each edited where it stands. */
function RecurringEditor({
  note,
  autoFocus,
  onChange,
  onDelete,
  onDeleteEntry,
  actions,
}: {
  note: Note;
  autoFocus: boolean;
  onChange: (p: Partial<Note>) => void;
  onDelete: () => void;
  onDeleteEntry: (e: Entry) => void;
  actions: ReactNode;
}) {
  const entries = note.entries ?? [];
  const [showAll, setShowAll] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const today = todayKey();
  const tags = tagsOf(note);

  const setEntries = (next: Entry[]) => onChange({ entries: [...next].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt) });
  const addEntry = () => {
    // Today's entry already started and empty: go to it rather than adding another.
    const existing = entries.find((e) => e.date === today && !e.body.trim());
    if (existing) return setFocusId(existing.id);
    const e = newEntry();
    setEntries([e, ...entries]);
    setFocusId(e.id);
  };
  const visible = showAll ? entries : entries.slice(0, SHOWN);
  // The most recent entry before today: the context to read before writing today's.
  const lastTimeId = entries.find((e) => e.date < today)?.id;

  return (
    <div className="editor-inner">
      <div className="editor-bar">
        <span className="editor-meta">
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
        </span>
        <button type="button" className="icon-btn" title="Delete recurring note and all its entries" onClick={onDelete}>
          <Icon.Trash />
        </button>
      </div>
      <div className="editor-scroll">
        <input
          className="note-title"
          value={note.title}
          placeholder="Weekly team sync"
          autoFocus={autoFocus}
          onChange={(e) => onChange({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              setFocusId(entries[0]?.id ?? null);
            }
          }}
        />
        <div className="recur-bar">
          {tags.map((t) => (
            <span key={t} className="tag" style={tagStyle(t)}>
              #{t}
            </span>
          ))}
          <span className="grow" />
          <button type="button" className="btn" onClick={addEntry}>
            <Icon.Plus width={14} height={14} /> New entry
          </button>
        </div>

        {actions}
        <div className="entries">
          {visible.map((e, i) => (
            <EntryBlock
              key={e.id}
              entry={e}
              noteTitle={note.title}
              latest={i === 0}
              lastTime={e.id === lastTimeId}
              focus={focusId === e.id}
              onChange={(p) => setEntries(entries.map((x) => (x.id === e.id ? { ...x, ...p } : x)))}
              onDelete={() => onDeleteEntry(e)}
            />
          ))}
          {entries.length > SHOWN && (
            <button type="button" className="show-earlier" onClick={() => setShowAll((s) => !s)}>
              {showAll ? 'Show fewer' : `Show ${entries.length - SHOWN} earlier ${entries.length - SHOWN === 1 ? 'entry' : 'entries'}`}
            </button>
          )}
          {!entries.length && <p className="empty small">No entries yet. Add one for today.</p>}
        </div>
      </div>
    </div>
  );
}

function EntryBlock({
  entry,
  noteTitle,
  latest,
  lastTime,
  focus,
  onChange,
  onDelete,
}: {
  entry: Entry;
  noteTitle: string;
  latest: boolean;
  lastTime: boolean;
  focus: boolean;
  onChange: (p: Partial<Entry>) => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  const long = new Date(`${entry.date}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <section className={latest ? 'entry latest' : 'entry'}>
      <header className="entry-head">
        <button type="button" className="entry-date" title="Change date" onMouseDown={(e) => e.stopPropagation()} onClick={() => setPicking((p) => !p)}>
          {long}
        </button>
        {entry.date === todayKey() && <span className="entry-pill">Today</span>}
        {lastTime && <span className="entry-pill quiet">Last time</span>}
        {entry.date > todayKey() && <span className="entry-pill quiet">Upcoming</span>}
        <span className="grow" />
        <button type="button" className="icon-btn sm entry-delete" title="Delete entry" onClick={onDelete}>
          <Icon.Trash width={14} height={14} />
        </button>
        {picking && <DatePicker value={entry.date} onPick={(d) => d && onChange({ date: d })} onClose={() => setPicking(false)} />}
      </header>
      <NoteText ref={ref} className="entry-body" value={entry.body} placeholder="What came up this time?" imagePrefix={`${noteTitle} ${entry.date}`} onChange={(v) => onChange({ body: v })} />
    </section>
  );
}

/** To-dos added inside a note. Each gets the note's title as a #tag, so To-Dos groups them under it. */
function NoteActions({ note, data, setData }: { note: Note; data: Data; setData: Dispatch<SetStateAction<Data>> }) {
  const tag = noteTag(note);
  const open = tag ? data.todos.filter((t) => !t.done && todoTags(t).includes(tag)).length : 0;
  return (
    <section className="note-actions">
      <h3 className="note-actions-head">
        Actions
        {tag && (
          <span className="tag" style={tagStyle(tag)}>
            #{tag}
          </span>
        )}
        {open > 0 && <span className="section-count">{open}</span>}
      </h3>
      {tag ? (
        <TodosView key={tag} scope={{ kind: 'note', tag }} data={data} setData={setData} embedded />
      ) : (
        <p className="note-actions-hint">Give the note a title to add actions. They’ll be tagged with it.</p>
      )}
    </section>
  );
}
