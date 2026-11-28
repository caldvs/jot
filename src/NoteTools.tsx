/**
 * The bar at the foot of a note in Notes: the line's style, bold and italic, lists and a table, a link, @someone and a
 * picture, then find in the note and its outline, and how many words. The same tools as the bar over selected text
 * (FormatBar.tsx), always there, so you needn't know the markdown. #tags are typed (#), and show as chips under the
 * title. It fades with the rest of the chrome while you type (focusMode.ts).
 */
import type { EditorView } from '@codemirror/view';
import { useEffect, useReducer, useRef, useState } from 'react';
import { Btn, LIST_BUTTONS, MARK_BUTTONS, Sep, StyleMenu, Svg } from './FormatBar';
import { formatState, insertLink, toggleList, toggleMark, typeTrigger } from './formatting';
import { insertBlock } from './editorMenus';
import { ContextMenu, type MenuItem } from './ContextMenu';
import * as Icon from './icons';

const TABLE = (
  <>
    <rect x="3" y="3.5" width="14" height="13" rx="2.2" />
    <path d="M3 8h14M3 12.25h14M10 8v8.5" />
  </>
);
const LINK = <path d="M8.5 11.5a3.2 3.2 0 0 0 4.6.2l2.4-2.4a3.2 3.2 0 0 0-4.6-4.6l-1 1M11.5 8.5a3.2 3.2 0 0 0-4.6-.2l-2.4 2.4a3.2 3.2 0 0 0 4.6 4.6l1-1" />;

/** The note's headings, in order: what the outline lists. */
function headings(v: EditorView) {
  const out: { level: number; text: string; at: number }[] = [];
  for (let i = 1; i <= v.state.doc.lines; i++) {
    const line = v.state.doc.line(i);
    const m = /^(#{1,3})\s+(.+)$/.exec(line.text);
    if (m) out.push({ level: m[1].length, text: m[2].trim(), at: line.from });
  }
  return out;
}

/** Every place `q` appears in the note, ignoring case. */
function matches(v: EditorView, q: string) {
  if (!q) return [];
  const text = v.state.doc.toString().toLowerCase();
  const needle = q.toLowerCase();
  const out: number[] = [];
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) out.push(i);
  return out;
}

export function NoteTools({ view, words }: { view: () => EditorView | null; words: number }) {
  // The bar shows what's on where the cursor is: draw again as the selection moves.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    document.addEventListener('selectionchange', redraw);
    return () => document.removeEventListener('selectionchange', redraw);
  }, []);
  const [outlineAt, setOutlineAt] = useState<{ x: number; y: number } | null>(null);
  // Find in the note: what's typed, and which of its matches is selected.
  const [find, setFind] = useState<string | null>(null);
  const [hit, setHit] = useState(0);
  const findBox = useRef<HTMLInputElement>(null);
  const v = view();
  const st = v ? formatState(v.state) : null;
  // Each button acts on the note's text, where its cursor last was.
  const run = (f: (v: EditorView) => void) => () => {
    const ed = view();
    if (ed) f(ed);
  };
  const marks = MARK_BUTTONS.filter((b) => b.mark === 'bold' || b.mark === 'italic');
  const lists = LIST_BUTTONS.filter((b) => b.kind !== 'number');
  const found = v && find ? matches(v, find) : [];

  // ⌘F in a note finds in it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.key !== 'f' || !(e.target as HTMLElement | null)?.closest?.('.note-body')) return;
      e.preventDefault();
      e.stopPropagation();
      setFind((f) => f ?? '');
      setTimeout(() => findBox.current?.select());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Selects match `i` (wrapping round) and scrolls to it.
  const show = (i: number, q = find ?? '') => {
    const ed = view();
    const all = ed ? matches(ed, q) : [];
    if (!ed || !all.length) return setHit(0);
    const n = ((i % all.length) + all.length) % all.length;
    setHit(n);
    ed.dispatch({ selection: { anchor: all[n], head: all[n] + q.length }, scrollIntoView: true });
  };
  const closeFind = () => {
    setFind(null);
    view()?.focus();
  };

  const outline: MenuItem[] = (() => {
    const hs = v ? headings(v) : [];
    if (!hs.length) return [{ kind: 'head', label: 'No headings yet' }];
    return [
      { kind: 'head', label: 'Outline' },
      ...hs.map((h) => ({
        label: `${' '.repeat(h.level - 1)}${h.text}`,
        run: () => {
          const ed = view();
          if (!ed) return;
          ed.dispatch({ selection: { anchor: h.at }, scrollIntoView: true });
          ed.focus();
        },
      })),
    ];
  })();

  return (
    <div className="note-tools" role="toolbar" aria-label="Note tools" onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}>
      {find !== null ? (
        // Finding: the field takes the bar's place until Done or Escape.
        <span className="note-find">
          <Icon.Search width={14} height={14} />
          <input
            ref={findBox}
            autoFocus
            value={find}
            placeholder="Find in note"
            aria-label="Find in note"
            onChange={(e) => {
              setFind(e.target.value);
              show(0, e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                show(hit + (e.shiftKey ? -1 : 1));
              }
              if (e.key === 'Escape') closeFind();
            }}
          />
          <span className="note-find-count">{find ? (found.length ? `${Math.min(hit + 1, found.length)} of ${found.length}` : 'None') : ''}</span>
          <Btn title="Previous (⇧↩)" onPress={() => show(hit - 1)}>
            <Icon.ChevronRight width={14} height={14} style={{ transform: 'rotate(-90deg)' }} />
          </Btn>
          <Btn title="Next (↩)" onPress={() => show(hit + 1)}>
            <Icon.ChevronRight width={14} height={14} style={{ transform: 'rotate(90deg)' }} />
          </Btn>
          <button type="button" className="text-btn" onClick={closeFind}>
            Done
          </button>
        </span>
      ) : (
        <>
          <StyleMenu view={view} current={st?.style ?? 'body'} />
          <Sep />
          {marks.map((b) => (
            <Btn key={b.mark} title={b.title} on={st?.marks[b.mark]} onPress={run((ed) => toggleMark(ed, b.mark))}>
              {b.glyph}
            </Btn>
          ))}
          <Sep />
          {[...lists].reverse().map((b) => (
            <Btn key={b.kind} title={b.title} on={st?.list === b.kind} onPress={run((ed) => toggleList(ed, b.kind))}>
              <Svg>{b.icon}</Svg>
            </Btn>
          ))}
          <Btn title="Table" onPress={run((ed) => insertBlock(ed, 'table'))}>
            <Svg>{TABLE}</Svg>
          </Btn>
          <Sep />
          <Btn title="Link (⌘K)" onPress={run(insertLink)}>
            <Svg>{LINK}</Svg>
          </Btn>
          <Btn title="Mention someone (@)" onPress={run((ed) => typeTrigger(ed, '@'))}>
            <Icon.Person width={16} height={16} />
          </Btn>
          <Btn title="Add a picture" onPress={run((ed) => insertBlock(ed, 'picture'))}>
            <Icon.Paperclip width={16} height={16} />
          </Btn>
          <Sep />
          <Btn
            title="Find in note (⌘F)"
            onPress={() => {
              setFind('');
              setHit(0);
            }}
          >
            <Icon.Search width={16} height={16} />
          </Btn>
          <button
            type="button"
            className={outlineAt ? 'fmt-btn on' : 'fmt-btn'}
            title="Outline"
            aria-label="Outline"
            aria-haspopup="menu"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              // Opens upward from the bar (the menu keeps itself on screen).
              const r = e.currentTarget.getBoundingClientRect();
              setOutlineAt({ x: r.left, y: r.top - 8 - 30 * outline.length });
            }}
          >
            <Icon.Outline width={16} height={16} />
          </button>
          <span className="note-tools-words">
            {words} {words === 1 ? 'word' : 'words'}
          </span>
        </>
      )}
      {outlineAt && <ContextMenu at={outlineAt} items={outline} onClose={() => setOutlineAt(null)} />}
    </div>
  );
}
