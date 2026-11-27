/**
 * The bar at the foot of a note in Notes: the line's style, bold and italic, lists, a table or a picture, a link,
 * @someone and #tag, and how many words. The same tools as the bar over selected text (FormatBar.tsx), always there,
 * so you needn't know the markdown. It fades with the rest of the chrome while you type (focusMode.ts).
 */
import type { EditorView } from '@codemirror/view';
import { useEffect, useReducer } from 'react';
import { Btn, I, LIST_BUTTONS, MARK_BUTTONS, Sep, StyleMenu, Svg } from './FormatBar';
import { formatState, insertLink, toggleList, toggleMark, typeTrigger } from './formatting';
import { insertBlock } from './editorMenus';

const TABLE = (
  <>
    <rect x="3" y="3.5" width="14" height="13" rx="2.2" />
    <path d="M3 8h14M3 12.25h14M10 8v8.5" />
  </>
);
const PICTURE = (
  <>
    <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
    <circle cx="7" cy="8" r="1.4" />
    <path d="m3 14.5 4-3.5 3 2.5 2.5-2 4.5 3.7" />
  </>
);

export function NoteTools({ view, words }: { view: () => EditorView | null; words: number }) {
  // The bar shows what's on where the cursor is: draw again as the selection moves.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    document.addEventListener('selectionchange', redraw);
    return () => document.removeEventListener('selectionchange', redraw);
  }, []);
  const v = view();
  const st = v ? formatState(v.state) : null;
  // Each button acts on the note's text, where its cursor last was.
  const run = (f: (v: EditorView) => void) => () => {
    const ed = view();
    if (ed) f(ed);
  };
  const marks = MARK_BUTTONS.filter((b) => b.mark === 'bold' || b.mark === 'italic');
  return (
    <div className="note-tools" role="toolbar" aria-label="Note tools" onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}>
      <StyleMenu view={view} current={st?.style ?? 'body'} />
      <Sep />
      {marks.map((b) => (
        <Btn key={b.mark} title={b.title} on={st?.marks[b.mark]} onPress={run((ed) => toggleMark(ed, b.mark))}>
          {b.glyph}
        </Btn>
      ))}
      <Sep />
      {[...LIST_BUTTONS].reverse().map((b) => (
        <Btn key={b.kind} title={b.title} on={st?.list === b.kind} onPress={run((ed) => toggleList(ed, b.kind))}>
          <Svg>{b.icon}</Svg>
        </Btn>
      ))}
      <Btn title="Table" onPress={run((ed) => insertBlock(ed, 'table'))}>
        <Svg>{TABLE}</Svg>
      </Btn>
      <Btn title="Picture" onPress={run((ed) => insertBlock(ed, 'picture'))}>
        <Svg>{PICTURE}</Svg>
      </Btn>
      <Sep />
      <Btn title="Link (⌘K)" onPress={run(insertLink)}>
        <Svg>{I.link}</Svg>
      </Btn>
      <Btn title="Mention someone" onPress={run((ed) => typeTrigger(ed, '@'))}>
        <Svg>{I.at}</Svg>
      </Btn>
      <Btn title="Tag" onPress={run((ed) => typeTrigger(ed, '#'))}>
        <span className="fmt-hash">#</span>
      </Btn>
      <span className="note-tools-words">
        {words} {words === 1 ? 'word' : 'words'}
      </span>
    </div>
  );
}
