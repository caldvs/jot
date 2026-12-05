/**
 * Spaces: each Jot folder is a space (Work, Personal…) with its own name, colour, icon and the parts of Jot it shows.
 * The foot of the sidebar says which space you're in; click it to switch (or ⌃1–⌃9), set this one up, or add one.
 * Switching reloads the window on the other folder, so nothing from one space is ever in the other.
 * See mockups/spaces.html.
 */
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import * as Icon from './icons';
import { folder, type Picked } from './folder';
import { readSpace } from './format';
import { importOld, mergeImport } from './importTodos';
import { COLLECTION_COLORS, FEATURES, SPACE_ICONS, spaceLook, type Data, type Feature, type Space, type SpaceIcon } from './store';
import { useOfferUndo } from './Undo';
import { curtainCancel, curtainDown, spaceReady } from './SpaceCurtain';
import type { SyncState } from './useData';
import { useRemindersContext } from './useReminders';

/** Set once you've said no to importing from the old Todos app, so it isn't offered again. */
const IMPORT_HIDDEN = 'jot.import.hidden';
/** A space just made in an empty folder: what to call it, waiting for the window to reload there. */
const NEW_SPACE = 'jot.newSpace';
const tilde = (p: string) => p.replace(/^\/Users\/[^/]+/, '~');
const lastPart = (p: string) => p.split('/').filter(Boolean).pop() ?? p;
const samePath = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

export const SpaceGlyph = ({ icon, size = 12 }: { icon: SpaceIcon; size?: number }) => {
  const G = { work: Icon.Briefcase, home: Icon.House, star: Icon.Star, folder: Icon.Folder }[icon];
  return <G width={size} height={size} strokeWidth={2.1} />;
};
const Badge = ({ look, small }: { look: { color: string; icon: SpaceIcon }; small?: boolean }) => (
  <span className={`space-badge${small ? ' sm' : ''}`} style={{ background: look.color }}>
    <SpaceGlyph icon={look.icon} size={small ? 11 : 12} />
  </span>
);

/** After switching into a folder you've just made a space of: give it the name and set-up you chose. */
export function useNewSpace(data: Data, setData: Dispatch<SetStateAction<Data>>, path: string | null) {
  useEffect(() => {
    const raw = localStorage.getItem(NEW_SPACE);
    if (!raw || !path) return;
    localStorage.removeItem(NEW_SPACE);
    try {
      const { at, space } = JSON.parse(raw) as { at: string; space: Space };
      // What you just chose wins over a space.json the folder already had (copied from another space, say).
      if (samePath(at, path)) setData((d) => ({ ...d, space }));
    } catch {
      /* ignore */
    }
    // Once, when the folder is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
}

type Known = { path: string; space?: Space };

export function SpaceFooter({ data, setData, sync }: { data: Data; setData: Dispatch<SetStateAction<Data>>; sync: SyncState }) {
  const offerUndo = useOfferUndo();
  const path = sync.folder ?? '';
  const look = spaceLook(data.space, path);
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [known, setKnown] = useState<Known[]>([]);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [old, setOld] = useState<{ path: string; files: { path: string; text: string }[] } | null>(null);
  const [importHidden, setImportHidden] = useState(() => localStorage.getItem(IMPORT_HIDDEN) === '1');
  const ref = useRef<HTMLDivElement>(null);
  // The space is drawn: a switch's curtain can lift.
  useEffect(() => spaceReady(), []);

  // The spaces Jot knows: the Mac app keeps the list; in a browser there's only this folder.
  const load = () => {
    if (!folder?.spaces) return;
    folder
      .spaces()
      .then((list) => setKnown(list.map(([p, text]) => ({ path: p, space: readSpace(text) }))))
      .catch(() => {});
  };
  useEffect(load, []);
  const spaces: Known[] = known.length ? known.map((k) => (samePath(k.path, path) ? { path: k.path, space: data.space } : k)) : path ? [{ path, space: data.space }] : [];

  useEffect(() => {
    if (!folder || data.importedFrom) return;
    folder
      .oldTodos()
      .then((r) => r && r[1].length > 0 && setOld({ path: r[0], files: r[1].map(([p, text]) => ({ path: p, text })) }))
      .catch(() => {});
  }, [data.importedFrom]);

  const close = () => {
    setOpen(false);
    setPicked(null);
    setProblem(null);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  // Switching reloads the window, so everything is read again from the other folder.
  const switchTo = async (to: string, bring = false, made?: Space) => {
    if (samePath(to, path) || !folder?.use) return;
    setBusy(true);
    try {
      // The curtain comes down in the new space's colour first, so the reload behind it doesn't flash (SpaceCurtain).
      await curtainDown(spaceLook(made ?? spaces.find((k) => samePath(k.path, to))?.space, to));
      await folder.use(to, bring);
      window.location.reload();
    } catch (e) {
      curtainCancel();
      setProblem(String(e));
      setOpen(true);
      setBusy(false);
    }
  };
  // ⌃1–⌃9: the spaces in the order the menu lists them.
  const switchRef = useRef(switchTo);
  switchRef.current = switchTo;
  const spacesRef = useRef(spaces);
  spacesRef.current = spaces;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !/^[1-9]$/.test(e.key)) return;
      const to = spacesRef.current[Number(e.key) - 1];
      if (!to) return;
      e.preventDefault();
      void switchRef.current(to.path);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!folder) return null;

  const found = old && !data.importedFrom && !importHidden ? importOld(old.files, data.people) : null;
  const runImport = () => {
    if (!old || !found) return;
    const before = data;
    const result = mergeImport(data, found, old.path);
    // Images first, so the notes that show them find them there.
    folder!.copyIn(old.path, found.images).catch(() => {});
    setData(result.data);
    close();
    offerUndo(`Imported ${result.notes} notes and ${result.todos} to-dos from Todos`, () => setData(before));
  };
  const choose = async () => {
    setProblem(null);
    try {
      const p = await folder!.pick!();
      if (p?.same) setProblem('That’s the space you’re in.');
      else if (p && spaces.some((k) => samePath(k.path, p.path))) await switchTo(p.path);
      else if (p) setPicked(p);
    } catch (e) {
      setProblem(String(e));
    }
  };
  const forget = async (k: Known) => {
    try {
      await folder!.forget!(k.path);
      load();
    } catch (e) {
      setProblem(String(e));
    }
  };

  return (
    <div className="sidebar-foot" ref={ref}>
      {sync.error && (
        <p className="save-error" title={sync.error}>
          Not saved: {sync.error}
        </p>
      )}
      <button type="button" className={`space-btn${open ? ' on' : ''}`} title={`${look.name} · ${tilde(path)}`} aria-expanded={open} onClick={() => (open ? close() : (load(), setOpen(true)))}>
        <Badge look={look} />
        <span className="space-name">{look.name}</span>
        <Icon.UpDown className="space-chev" width={12} height={12} />
      </button>
      {open && (
        <div className="folder-pop space-pop" role="dialog" aria-label="Spaces">
          {picked ? (
            <NewSpace picked={picked} busy={busy} onCancel={() => setPicked(null)} onOpen={(space) => {
              if (space) localStorage.setItem(NEW_SPACE, JSON.stringify({ at: picked.path, space }));
              void switchTo(picked.path, false, space);
            }} />
          ) : (
            <>
              <div className="space-pop-head">Spaces</div>
              {spaces.map((k, i) => {
                const l = spaceLook(k.space, k.path);
                const here = samePath(k.path, path);
                return (
                  <div key={k.path} className={`space-row${here ? ' here' : ''}`}>
                    <button type="button" className="space-row-main" disabled={busy} title={tilde(k.path)} onClick={() => (here ? close() : switchTo(k.path))}>
                      <Badge look={l} small />
                      <span className="space-name">{l.name}</span>
                      {here ? <Icon.Check className="space-tick" width={13} height={13} /> : i < 9 && <kbd>⌃{i + 1}</kbd>}
                    </button>
                    {!here && folder?.forget && (
                      <button type="button" className="icon-btn sm space-forget" title={`Take ${l.name} off this list (its folder stays)`} onClick={() => forget(k)}>
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
              <div className="space-sep" />
              <button type="button" className="space-item" onClick={() => (close(), setSheet(true))}>
                <Icon.Gear width={14} height={14} />
                {look.name} settings…
              </button>
              {folder.pick && (
                <button type="button" className="space-item" onClick={choose}>
                  <Icon.Plus width={14} height={14} />
                  New space…
                </button>
              )}
              <button type="button" className="space-item" onClick={() => (close(), folder!.reveal())}>
                <Icon.Folder width={14} height={14} />
                Show in Finder
              </button>
              {found && (
                <div className="folder-import">
                  <div className="folder-pop-head">From the old Todos app</div>
                  <p className="folder-note">
                    Todos kept {found.notes.length} notes, {found.todos.length} to-dos and {found.people.length} people in <b>{lastPart(old!.path)}</b>. Importing
                    copies them into {look.name}; that folder isn’t changed.
                  </p>
                  <div className="folder-actions">
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => {
                        localStorage.setItem(IMPORT_HIDDEN, '1');
                        setImportHidden(true);
                      }}
                    >
                      Don’t Ask Again
                    </button>
                    <button type="button" className="btn" onClick={runImport}>
                      Import
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          {problem && <p className="save-error">{problem}</p>}
        </div>
      )}
      {sheet && <SpaceSheet space={data.space} path={path} onSave={(space) => setData((d) => ({ ...d, space }))} onClose={() => setSheet(false)} />}
    </div>
  );
}

/**
 * Opening a folder as a new space, named after the folder. One that's been a space before opens as it is. Otherwise you
 * say what it's for (even when it already has notes, say ones copied in): Personal hides meetings and people, Work shows everything.
 */
function NewSpace({ picked, busy, onCancel, onOpen }: { picked: Picked; busy: boolean; onCancel: () => void; onOpen: (space?: Space) => void }) {
  const [simple, setSimple] = useState(true);
  const ask = !picked.hasSpace;
  return (
    <form
      className="space-new"
      onSubmit={(e) => {
        e.preventDefault();
        onOpen(ask ? { color: simple ? '#ff9500' : '#5856d6', icon: simple ? 'home' : 'work', ...(simple ? { hide: ['meetings', 'people', 'done'] as Feature[] } : {}) } : undefined);
      }}
    >
      <div className="folder-pop-head">{ask ? `New space: ${lastPart(picked.path)}` : `Open “${lastPart(picked.path)}”?`}</div>
      <p className="folder-path">{tilde(picked.path)}</p>
      {!ask ? (
        <p className="folder-note">It’s been a space before, so it opens with its own settings. The space you’re in stays as it is.</p>
      ) : (
        <>
          {picked.hasNotes && <p className="folder-note">It already has notes in it. They stay as they are.</p>}
          <div className="space-q">What’s it for?</div>
          <div className="space-kinds" role="radiogroup" aria-label="What it’s for">
            <button type="button" role="radio" aria-checked={simple} className={simple ? 'on' : ''} onClick={() => setSimple(true)}>
              <b>Personal</b>
              <span>Notes and to-dos, nothing else</span>
            </button>
            <button type="button" role="radio" aria-checked={!simple} className={!simple ? 'on' : ''} onClick={() => setSimple(false)}>
              <b>Work</b>
              <span>Meetings, 1:1s and people too</span>
            </button>
          </div>
          <p className="folder-note">It’s named after its folder: rename the folder in Finder to rename it. You can change what it shows later in its settings.</p>
        </>
      )}
      <div className="folder-actions">
        <button type="button" className="text-btn" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn" disabled={busy}>
          {ask ? 'Create' : 'Open'}
        </button>
      </div>
    </form>
  );
}

/** This space's colour, icon and what it shows. Saved in the folder (.jot/space.json). Its name is the folder's. */
function SpaceSheet({ space, path, onSave, onClose }: { space?: Space; path: string; onSave: (s: Space) => void; onClose: () => void }) {
  const look = spaceLook(space, path);
  const [color, setColor] = useState(look.color);
  const [icon, setIcon] = useState<SpaceIcon>(look.icon);
  const [hide, setHide] = useState<Feature[]>(space?.hide ?? []);
  const [meetingsPage, setMeetingsPage] = useState(!!space?.meetingsPage);
  // Notifications are this Mac's, not the folder's: the same in every space.
  const reminders = useRemindersContext();
  // Every change shows at once: there's nothing to save.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    onSave({ color, icon, ...(hide.length ? { hide: FEATURES.map((f) => f.id).filter((f) => hide.includes(f)) } : {}), ...(meetingsPage ? { meetingsPage } : {}) });
  }, [color, icon, hide, meetingsPage]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLFormElement>(null);
  const [pos, setPos] = useState({ x: 16, y: 16 });
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    const side = document.querySelector('.sidebar')?.getBoundingClientRect();
    setPos({ x: Math.min((side?.right ?? 240) + 10, window.innerWidth - r.width - 8), y: Math.max(8, window.innerHeight - r.height - 16) });
  }, []);
  useEffect(() => {
    const away = (e: Event) => !(e.target instanceof Node && box.current?.contains(e.target)) && onClose();
    window.addEventListener('mousedown', away, true);
    return () => window.removeEventListener('mousedown', away, true);
  }, [onClose]);
  const colors = COLLECTION_COLORS.includes(color) ? COLLECTION_COLORS : [color, ...COLLECTION_COLORS.slice(0, -1)];
  return createPortal(
    <form
      ref={box}
      className="space-sheet"
      style={{ left: pos.x, top: pos.y }}
      onSubmit={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="space-sheet-top">
        <Badge look={{ color, icon }} />
        <span className="space-sheet-name" title="Named after its folder: rename the folder in Finder to rename the space">
          {look.name}
        </span>
      </div>
      <div className="space-pick">
        <div className="collection-swatches" role="radiogroup" aria-label="Colour">
          {colors.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={c === color} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
        </div>
        <div className="space-icons" role="radiogroup" aria-label="Icon">
          {SPACE_ICONS.map((i) => (
            <button key={i} type="button" role="radio" aria-checked={i === icon} className={i === icon ? 'on' : ''} onClick={() => setIcon(i)}>
              <SpaceGlyph icon={i} size={14} />
            </button>
          ))}
        </div>
      </div>
      <div className="space-sheet-label">Folder</div>
      <p className="folder-path" title={path}>
        {tilde(path)}
      </p>
      <div className="space-sheet-label">Show in this space</div>
      {FEATURES.map((f) => {
        const on = !hide.includes(f.id);
        return (
          <label key={f.id} className="space-toggle">
            <span>{f.label}</span>
            <input type="checkbox" role="switch" checked={on} onChange={() => setHide((h) => (on ? [...h, f.id] : h.filter((x) => x !== f.id)))} />
          </label>
        );
      })}
      {!hide.includes('meetings') && (
        <>
          <div className="space-sheet-label">Meetings</div>
          <label className="space-toggle">
            <span title="Every meeting in one list, with the one you pick open beside it">Show as a full page</span>
            <input type="checkbox" role="switch" checked={meetingsPage} onChange={() => setMeetingsPage((m) => !m)} />
          </label>
        </>
      )}
      <p className="folder-note space-sheet-note">Turning something off only hides it. Its files stay in the folder and come back when you turn it on.</p>
      {reminders && (
        <>
          <div className="space-sheet-label">On this Mac</div>
          <label className="space-toggle">
            <span title="Reminders for to-dos with a time, and the count of overdue ones on the Dock icon. For every space.">Notifications</span>
            <input type="checkbox" role="switch" checked={reminders.enabled} onChange={() => reminders.setEnabled(!reminders.enabled)} />
          </label>
        </>
      )}
      <div className="collection-sheet-btns">
        <button type="submit" className="btn">
          Done
        </button>
      </div>
    </form>,
    document.body,
  );
}
