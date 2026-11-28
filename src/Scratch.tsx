/**
 * The scratch pad: ⌃⌥N from any app (in a meeting, say) opens a big floating pad, on the display Jot's window is
 * on. The text starts large and shrinks to fit as you type. It's never written anywhere: Save puts it into a meeting
 * (a new one, one from today, a 1:1 or a recurring meeting) as an attachment; Discard throws it away. Esc or ⌃⌥N
 * again just tucks the pad away, text and all, until Jot quits. It runs in its own window; the main window does the
 * saving (scratchSave.ts, App.tsx).
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import { hasDrawing, type ScratchGroup, type ScratchSave, type ScratchTarget } from './scratchSave';
import { EMPTY_SCENE } from './boards';

const BoardCanvas = lazy(() => import('./BoardCanvas'));

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
const tauri = (window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__;
const invoke = tauri?.invoke;

const BIG = 56;
const SMALL = 17;
const GROUPS: { id: ScratchGroup; label: string }[] = [
  { id: 'new', label: '' },
  { id: 'today', label: 'Today' },
  { id: 'one', label: '1:1s' },
  { id: 'recurring', label: 'Meetings' },
];

/** The largest font size (BIG down to SMALL) at which the text fits the field without scrolling. */
function fit(el: HTMLTextAreaElement) {
  let lo = SMALL;
  let hi = BIG;
  const fits = (px: number) => {
    el.style.fontSize = `${px}px`;
    return el.scrollHeight <= el.clientHeight + 1;
  };
  if (fits(hi)) return;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  fits(lo);
}

export function Scratch() {
  const [text, setText] = useState('');
  /** The whiteboard side's drawing (Excalidraw JSON), kept here until saved or discarded. */
  const [scene, setScene] = useState(EMPTY_SCENE);
  const [side, setSide] = useState<'note' | 'board'>('note');
  const [saving, setSaving] = useState(false);
  const [sure, setSure] = useState(false);
  /** "Saved to …", shown until you start typing again. */
  const [flash, setFlash] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  /** Hands over what's just been drawn, before saving. */
  const flushBoard = useRef<(() => void) | null>(null);
  const drawn = hasDrawing(scene);
  const something = !!text.trim() || drawn;

  // Each time the pad opens (on the note side): the cursor at the end, ready to type.
  useEffect(() => {
    const ready = () => {
      if (saving || side !== 'note') return;
      const el = field.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    };
    ready();
    window.addEventListener('focus', ready);
    return () => window.removeEventListener('focus', ready);
  }, [saving, side]);

  // Big to begin with, smaller as it fills (and again when the window's resized).
  useLayoutEffect(() => {
    if (field.current) fit(field.current);
  }, [text, saving, side]);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const ro = new ResizeObserver(() => fit(el));
    ro.observe(el);
    return () => ro.disconnect();
  }, [side]);

  const startSave = () => {
    flushBoard.current?.();
    // The drawing's state lands on the next render: open the picker then.
    setTimeout(() => setSaving(true));
  };
  // ⌘S saves and ⌘1 / ⌘2 switch sides, from either side (Excalidraw doesn't get them).
  const keys = useRef({ startSave, setSide, side, saving });
  keys.current = { startSave, setSide, side, saving };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc on the whiteboard side tucks the pad away too, unless Excalidraw needs it (typing a label, a menu or dialog open).
      if (e.key === 'Escape' && keys.current.side === 'board' && !keys.current.saving && !e.metaKey && !e.altKey && !e.ctrlKey) {
        const t = e.target as HTMLElement | null;
        const typing = !!t?.closest('textarea, input, [contenteditable="true"]');
        const popup = document.querySelector('.scratch-board :is(.Modal, .dropdown-menu, .popover, .context-menu, .HelpDialog)');
        if (typing || popup) return;
        e.preventDefault();
        e.stopPropagation();
        void invoke?.('hide_scratch');
        return;
      }
      if (!e.metaKey || e.altKey || e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === 's' || (k === 'enter' && !e.shiftKey)) keys.current.startSave();
      else if (k === '1') keys.current.setSide('note');
      else if (k === '2') keys.current.setSide('board');
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const hide = () => invoke?.('hide_scratch');
  /** Bumped to start the whiteboard side afresh (after saving or discarding). */
  const [sideKey, setSideKey] = useState(0);
  const sideKeyRef = useRef(sideKey);
  sideKeyRef.current = sideKey;
  /** Both sides emptied, for good: a drawing still on its way in from the old board is dropped. */
  const clear = () => {
    flushBoard.current = null;
    sideKeyRef.current += 1;
    setSideKey((k) => k + 1);
    setText('');
    setScene(EMPTY_SCENE);
  };
  // Discard asks once ("Discard for good?") and stays asking until you click it or move away from it.
  const discard = () => {
    if (!something) return;
    if (!sure) return setSure(true);
    setSure(false);
    clear();
    if (side === 'note') field.current?.focus();
  };
  const saved = (said: string, ok: boolean) => {
    setSaving(false);
    setFlash(said);
    if (!ok) return;
    clear();
    setSide('note');
    // Jot's window comes forward at the meeting it went into.
    void invoke?.('scratch_saved');
  };

  return (
    <div className={`scratch${side === 'board' ? ' on-board' : ''}`}>
      <div className="scratch-bar" data-tauri-drag-region>
        {/* Only something to say: where it saved, or that it couldn't. */}
        <span className="scratch-note" data-tauri-drag-region>
          {flash}
        </span>
        <span className="scratch-sides" role="tablist" aria-label="Side">
          {(['note', 'board'] as const).map((s, i) => (
            <button key={s} type="button" role="tab" aria-selected={side === s} className={side === s ? 'on' : ''} title={`${s === 'note' ? 'Note' : 'Whiteboard'}  ⌘${i + 1}`} onClick={() => setSide(s)}>
              {s === 'note' ? 'Note' : 'Whiteboard'}
              {side !== s && (s === 'note' ? !!text.trim() : drawn) && <i className="scratch-has" aria-label="has something" />}
            </button>
          ))}
        </span>
      </div>
      {side === 'note' ? (
        <textarea
          ref={field}
          className="scratch-text"
          value={text}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          autoComplete="off"
          onChange={(e) => {
            setText(e.target.value);
            setSure(false);
            setFlash('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              hide();
            }
          }}
        />
      ) : (
        <Suspense fallback={<div className="scratch-board board-loading">Opening the whiteboard…</div>}>
          <div className="scratch-board">
            <BoardCanvas
              key={sideKey}
              scene={scene}
              name="Scratch whiteboard"
              flushRef={flushBoard}
              onSave={(s) => {
                // From a board that's since been discarded or saved: too late, drop it.
                if (sideKey !== sideKeyRef.current) return;
                setScene(s);
                setSure(false);
                setFlash('');
              }}
            />
          </div>
        </Suspense>
      )}
      <div className="scratch-foot" data-tauri-drag-region>
        <span className="scratch-keys" data-tauri-drag-region>
          <kbd>esc</kbd> tuck away · <kbd>⌘1</kbd> note · <kbd>⌘2</kbd> whiteboard · <kbd>⌘S</kbd> save {drawn && text.trim() ? 'both' : ''}
        </span>
        <button type="button" className={sure ? 'scratch-btn danger' : 'scratch-btn'} disabled={!something} onClick={discard} onMouseLeave={() => setSure(false)}>
          {sure ? 'Discard for good?' : 'Discard'}
        </button>
        <button type="button" className="scratch-btn primary" disabled={!something} onClick={startSave}>
          Save…
        </button>
      </div>
      <ResizeEdges />
      {saving && <SavePicker text={text} scene={drawn ? scene : undefined} onCancel={() => setSaving(false)} onSaved={saved} />}
    </div>
  );
}

/** Where to save (the note and the whiteboard, whichever have something): type to filter, ↑↓ and Return to choose. What's typed also names a new meeting. */
function SavePicker({ text, scene, onCancel, onSaved }: { text: string; scene?: string; onCancel: () => void; onSaved: (said: string, ok: boolean) => void }) {
  const [targets, setTargets] = useState<ScratchTarget[] | null>(null);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // Ask the main window where the text can go.
  useEffect(() => {
    if (!tauri) {
      setTargets([{ id: 'new', group: 'new', title: 'New meeting' }]);
      return;
    }
    const off = listen<ScratchTarget[]>('jot:scratch-targets', ({ payload }) => setTargets(payload));
    void off.then(() => emitTo('main', 'jot:scratch-targets-request'));
    return () => void off.then((f) => f());
  }, []);
  useEffect(() => input.current?.focus(), []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (targets ?? []).filter((t) => t.group === 'new' || !q || t.title.toLowerCase().includes(q));
  }, [targets, query]);
  useEffect(() => setAt(0), [query]);
  useEffect(() => {
    list.current?.querySelector('.scratch-pick.on')?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const choose = async (t: ScratchTarget) => {
    const named = t.id === 'new' && query.trim() ? { title: query.trim() } : {};
    if (!tauri) return onSaved('Saved', true);
    const done = listen<[string, boolean]>('jot:scratch-saved', ({ payload: [said, ok] }) => {
      void done.then((f) => f());
      onSaved(said, ok);
    });
    await done;
    await emitTo('main', 'jot:scratch-save', { id: t.id, text, ...named, ...(scene ? { scene } : {}) } satisfies ScratchSave);
  };

  let row = -1;
  return (
    <div className="scratch-save" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="scratch-panel">
        <input
          ref={input}
          className="scratch-find"
          value={query}
          placeholder="Save to… type to find a meeting, or to name a new one"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setAt((i) => Math.min(i + 1, shown.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setAt((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (shown[at]) void choose(shown[at]);
            }
          }}
        />
        <div className="scratch-picks" ref={list}>
          {targets === null && <div className="scratch-empty">Looking for meetings…</div>}
          {GROUPS.map((g) => {
            const items = shown.filter((t) => t.group === g.id);
            if (!items.length) return null;
            return (
              <div key={g.id}>
                {g.label && <div className="scratch-group">{g.label}</div>}
                {items.map((t) => {
                  const i = ++row;
                  return (
                    <button key={t.id} type="button" className={i === at ? 'scratch-pick on' : 'scratch-pick'} onMouseEnter={() => setAt(i)} onClick={() => void choose(t)}>
                      <span className={t.badge ? 'scratch-face' : 'scratch-face plus'} style={t.badge ? { background: t.badge.color } : undefined}>
                        {t.badge?.text ?? (t.id === 'new' ? '+' : t.id === 'loose' ? '≡' : '•')}
                      </span>
                      <span className="scratch-pick-title">{t.id === 'new' && query.trim() ? `${t.title} “${query.trim()}”` : t.title}</span>
                      {t.hint && <span className="scratch-pick-hint">{t.hint}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** The window has no frame: these strips along its edges and corners resize it, as a frame's would. */
const EDGES = ['North', 'South', 'East', 'West', 'NorthEast', 'NorthWest', 'SouthEast', 'SouthWest'] as const;
function ResizeEdges() {
  if (!invoke) return null;
  return (
    <>
      {EDGES.map((d) => (
        <span
          key={d}
          className={`scratch-edge ${d.toLowerCase()}`}
          aria-hidden="true"
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            void invoke('plugin:window|start_resize_dragging', { label: 'scratch', value: d });
          }}
        />
      ))}
    </>
  );
}

/** Is this the scratch pad's window? (Its window label in the app; ?scratch in a browser, to look at it.) */
export function isScratchWindow() {
  const label = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata?.currentWindow?.label;
  return label === 'scratch' || new URLSearchParams(location.search).has('scratch');
}
