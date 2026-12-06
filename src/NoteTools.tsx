/**
 * The column of tools down the right of a note, in Notes and in Meetings alike: the line's style, bold and italic,
 * lists and a table, a link, @someone and a picture, then find and the outline, and how many words. The same tools as
 * the bar over selected text (FormatBar.tsx), always there, so you needn't know the markdown. #tags are typed (#), and
 * show as chips under the title. It fades with the rest of the chrome while you type (focusMode.ts).
 *
 * A meeting is several editors (each entry, its Actions and Outcome). Given `root`, the tools act on whichever of them
 * you last wrote in (the newest entry until then), and find, the outline and the word count cover all of them.
 */
import { EditorView } from '@codemirror/view';
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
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

/** Every place `q` appears in the text, ignoring case. */
function matches(v: EditorView, q: string) {
  if (!q) return [];
  const text = v.state.doc.toString().toLowerCase();
  const needle = q.toLowerCase();
  const out: number[] = [];
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) out.push(i);
  return out;
}

/** Words in some markdown: not #tags, pictures or the hidden to-do markers. */
const countWords = (t: string) =>
  t.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/<!-- todo:[\w-]+ -->/g, '').split(/\s+/).filter((w) => w && !w.startsWith('#') && /\w/.test(w)).length;

/** The editors under `root`, top to bottom, each with the date of the meeting entry it's in (if it's in one). */
function editorsIn(root: HTMLElement | null) {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('.cm-editor')]
    .map((el) => ({ ed: EditorView.findFromDOM(el), label: el.closest('.entry')?.querySelector('.entry-date')?.textContent?.trim() ?? '' }))
    .filter((x): x is { ed: EditorView; label: string } => !!x.ed);
}

export function NoteTools({ view, root, words }: { view?: () => EditorView | null; root?: () => HTMLElement | null; words?: number }) {
  // The bar shows what's on where the cursor is: draw again as the selection moves.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    document.addEventListener('selectionchange', redraw);
    return () => document.removeEventListener('selectionchange', redraw);
  }, []);
  // In a meeting: the editor you last wrote in.
  const last = useRef<EditorView | null>(null);
  useEffect(() => {
    if (!root) return;
    const onFocus = (e: FocusEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('.cm-editor') as HTMLElement | null;
      const r = root();
      if (el && r?.contains(el)) last.current = EditorView.findFromDOM(el);
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [root]);
  const all = () => (root ? editorsIn(root()) : (() => { const v = view?.(); return v ? [{ ed: v, label: '' }] : []; })());
  const current = (): EditorView | null => {
    if (view) return view();
    const l = last.current;
    if (l && l.dom.isConnected) return l;
    return all()[0]?.ed ?? null;
  };

  const [outlineAt, setOutlineAt] = useState<{ x: number; y: number } | null>(null);
  // Find in the note: what's typed, and which of its matches is selected.
  const [find, setFind] = useState<string | null>(null);
  const [hit, setHit] = useState(0);
  const findBox = useRef<HTMLInputElement>(null);
  const v = current();
  const st = v ? formatState(v.state) : null;
  // Each button acts on the text where the cursor last was.
  const run = (f: (v: EditorView) => void) => () => {
    const ed = current();
    if (ed) f(ed);
  };
  const marks = MARK_BUTTONS.filter((b) => b.mark === 'bold' || b.mark === 'italic');
  const lists = LIST_BUTTONS.filter((b) => b.kind !== 'number');
  const found = (q: string) => all().flatMap(({ ed }) => matches(ed, q).map((at) => ({ ed, at })));
  const hits = find ? found(find) : [];
  const count = words ?? all().reduce((n, { ed }) => n + countWords(ed.state.doc.toString()), 0);

  // ⌘F in the note finds in it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.key !== 'f') return;
      const t = e.target as HTMLElement | null;
      const r = root?.();
      if (!(r ? t && r.contains(t) : t?.closest?.('.note-body'))) return;
      e.preventDefault();
      e.stopPropagation();
      setFind((f) => f ?? '');
      setTimeout(() => findBox.current?.select());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [root]);

  // Selects match `i` (wrapping round) and scrolls to it, in whichever editor it's in.
  const show = (i: number, q = find ?? '') => {
    const list = found(q);
    if (!list.length) return setHit(0);
    const n = ((i % list.length) + list.length) % list.length;
    setHit(n);
    const { ed, at } = list[n];
    ed.dispatch({ selection: { anchor: at, head: at + q.length }, scrollIntoView: true });
  };
  const closeFind = () => {
    setFind(null);
    current()?.focus();
  };

  const outline: MenuItem[] = (() => {
    const items: MenuItem[] = [];
    let label: string | null = null;
    for (const { ed, label: l } of all()) {
      const hs = headings(ed);
      if (!hs.length) continue;
      // In a meeting, each entry's headings sit under its date.
      if (l && l !== label) items.push({ kind: 'head', label: l });
      label = l;
      for (const h of hs)
        items.push({
          label: `${' '.repeat(h.level - 1)}${h.text}`,
          run: () => {
            ed.dispatch({ selection: { anchor: h.at }, scrollIntoView: true });
            ed.focus();
          },
        });
    }
    if (!items.length) return [{ kind: 'head', label: 'No headings yet' }];
    return items[0].kind === 'head' ? items : [{ kind: 'head', label: 'Outline' }, ...items];
  })();

  const findTitle = root ? 'Find in meeting (⌘F)' : 'Find in note (⌘F)';
  const toggleFind = () => {
    setFind((f) => (f === null ? '' : null));
    setHit(0);
  };
  // Opens to the left of the column (the menu keeps itself on screen).
  const openOutline = (el: Element) => {
    const r = el.getBoundingClientRect();
    setOutlineAt({ x: r.left - 228, y: r.top });
  };

  // How many of the column's groups fit: lists, then inserts, then find and outline, then the word count. In a short
  // window the last ones go first, into More (···). Heights are a button's 29px, a divider's 9px and the padding.
  const [shown, setShown] = useState(4);
  const self = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = self.current?.parentElement ?? null; // the note's pane
    if (!box) return;
    const fit = () => {
      const room = box.clientHeight - 2 * 62; // clear of the top bar, and the same below
      const need = [8 + 28 + 9 + 58, 9 + 87, 9 + 87, 9 + 58, 34];
      const more = 9 + 29;
      let total = need[0];
      let n = 0;
      for (let g = 1; g < need.length; g++) {
        const last = g === need.length - 1;
        if (total + need[g] + (last ? 0 : more) > room) break;
        total += need[g];
        n = g;
      }
      setShown(n);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  const [moreAt, setMoreAt] = useState<{ x: number; y: number } | null>(null);
  // What's left out of the column, in a menu.
  const more: MenuItem[] = [
    ...(shown < 1
      ? [
          ...[...lists].reverse().map((b): MenuItem => ({ label: b.title.replace(/ \(.*\)$/, ''), hint: b.title.match(/\((.*)\)/)?.[1], checked: st?.list === b.kind, run: run((ed) => toggleList(ed, b.kind)) })),
          { label: 'Table', run: run((ed) => insertBlock(ed, 'table')) } as MenuItem,
          { kind: 'sep' } as MenuItem,
        ]
      : []),
    ...(shown < 2
      ? [
          { label: 'Link', hint: '⌘K', run: run(insertLink) } as MenuItem,
          { label: 'Mention someone', hint: '@', run: run((ed) => typeTrigger(ed, '@')) } as MenuItem,
          { label: 'Add a picture', run: run((ed) => insertBlock(ed, 'picture')) } as MenuItem,
          { kind: 'sep' } as MenuItem,
        ]
      : []),
    ...(shown < 3
      ? [
          { label: root ? 'Find in meeting' : 'Find in note', hint: '⌘F', run: toggleFind } as MenuItem,
          { label: 'Outline', run: () => self.current && openOutline(self.current) } as MenuItem,
          { kind: 'sep' } as MenuItem,
        ]
      : []),
    { kind: 'head', label: `${count} ${count === 1 ? 'word' : 'words'}` },
  ];

  return (
    <div ref={self} className="note-tools side" role="toolbar" aria-orientation="vertical" aria-label="Note tools" onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}>
      {find !== null && (
        // Finding: a field beside the column until Done or Escape.
        <span className="note-find">
          <Icon.Search width={14} height={14} />
          <input
            ref={findBox}
            autoFocus
            value={find}
            placeholder={root ? 'Find in meeting' : 'Find in note'}
            aria-label={root ? 'Find in meeting' : 'Find in note'}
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
          <span className="note-find-count">{find ? (hits.length ? `${Math.min(hit + 1, hits.length)} of ${hits.length}` : 'None') : ''}</span>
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
      )}
      <StyleMenu view={current} current={st?.style ?? 'body'} />
      <Sep />
      {marks.map((b) => (
        <Btn key={b.mark} title={b.title} on={st?.marks[b.mark]} onPress={run((ed) => toggleMark(ed, b.mark))}>
          {b.glyph}
        </Btn>
      ))}
      {shown >= 1 && (
        <>
          <Sep />
          {[...lists].reverse().map((b) => (
            <Btn key={b.kind} title={b.title} on={st?.list === b.kind} onPress={run((ed) => toggleList(ed, b.kind))}>
              <Svg>{b.icon}</Svg>
            </Btn>
          ))}
          <Btn title="Table" onPress={run((ed) => insertBlock(ed, 'table'))}>
            <Svg>{TABLE}</Svg>
          </Btn>
        </>
      )}
      {shown >= 2 && (
        <>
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
        </>
      )}
      {shown >= 3 && (
        <>
          <Sep />
          <Btn title={findTitle} on={find !== null} onPress={toggleFind}>
            <Icon.Search width={16} height={16} />
          </Btn>
          <button
            type="button"
            className={outlineAt ? 'fmt-btn on' : 'fmt-btn'}
            title="Outline"
            aria-label="Outline"
            aria-haspopup="menu"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => openOutline(e.currentTarget)}
          >
            <Icon.Outline width={16} height={16} />
          </button>
        </>
      )}
      {shown < 4 && (
        <>
          <Sep />
          <button
            type="button"
            className={moreAt ? 'fmt-btn on' : 'fmt-btn'}
            title="More"
            aria-label="More"
            aria-haspopup="menu"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMoreAt({ x: r.left - 228, y: r.top });
            }}
          >
            <Icon.More width={16} height={16} />
          </button>
        </>
      )}
      {shown >= 4 && (
        <span className="note-tools-words" title={`${count} ${count === 1 ? 'word' : 'words'}`}>
          {count}
          <small>{count === 1 ? 'word' : 'words'}</small>
        </span>
      )}
      {moreAt && <ContextMenu at={moreAt} items={more} onClose={() => setMoreAt(null)} />}
      {outlineAt && <ContextMenu at={outlineAt} items={outline} onClose={() => setOutlineAt(null)} />}
    </div>
  );
}
