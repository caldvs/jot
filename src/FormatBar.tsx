/**
 * The bar over selected text: style, bold, italic, underline, strike, highlight, lists, link, #tag, @mention.
 * It only writes markdown (formatting.ts). A note in Notes also has a bar of the same tools at its foot (NoteTools.tsx);
 * / on a line still has every block, and templates.
 */
import type { EditorView } from '@codemirror/view';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BLOCK_STYLES, formatState, insertLink, setStyle, toggleList, toggleMark, typeTrigger, type BlockStyle, type ListKind, type Mark } from './formatting';

/**
 * The bar's icons, drawn on a 20-point grid in the manner of SF Symbols: one even stroke, round ends,
 * solid dots and real numerals where those read better than lines.
 */
const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="1.35" fill="currentColor" stroke="none" />;
const numeral = (n: string, y: number) => (
  <text x="4" y={y} textAnchor="middle" fontSize="6.4" fontWeight="600" fontFamily="-apple-system, 'SF Pro Text', sans-serif" fill="currentColor" stroke="none">
    {n}
  </text>
);
export const I = {
  bullets: (
    <>
      {dot(4, 5)}
      {dot(4, 10)}
      {dot(4, 15)}
      <path d="M8 5h9M8 10h9M8 15h9" />
    </>
  ),
  numbers: (
    <>
      {numeral('1', 7.3)}
      {numeral('2', 12.3)}
      {numeral('3', 17.3)}
      <path d="M8 5h9M8 10h9M8 15h9" />
    </>
  ),
  task: (
    <>
      <rect x="2.5" y="3" width="5.5" height="5.5" rx="1.6" />
      <path d="m3.9 5.8 1.2 1.2 2-2.4" />
      <rect x="2.5" y="11.5" width="5.5" height="5.5" rx="1.6" />
      <path d="M10.5 5.75h7M10.5 14.25h7" />
    </>
  ),
  link: (
    <>
      <path d="m8.6 11.4 2.8-2.8" />
      <path d="M9.2 6.1 10.6 4.7a3.1 3.1 0 0 1 4.4 4.4l-1.4 1.4" />
      <path d="M10.8 13.9 9.4 15.3A3.1 3.1 0 0 1 5 10.9l1.4-1.4" />
    </>
  ),
  at: (
    <>
      <circle cx="10" cy="10" r="3" />
      <path d="M13 10v1.3a2.2 2.2 0 0 0 4.4 0V10a7.4 7.4 0 1 0-3 5.95" />
    </>
  ),
  highlight: (
    <>
      <path d="m11.8 3.3 4.9 4.9-7.1 7.1H4.7v-4.9Z" />
      <path d="M2.5 18h15" stroke="#f5c400" strokeWidth="2.4" />
    </>
  ),
  caret: <path d="M2 3.5l3 3 3-3" />,
};

export function Btn({ title, on, onPress, children }: { title: string; on?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={on ? 'fmt-btn on' : 'fmt-btn'}
      title={title}
      aria-label={title}
      aria-pressed={on}
      // Keep the cursor (and selection) in the text while pressing.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPress}
    >
      {children}
    </button>
  );
}
export const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    {children}
  </svg>
);
export const Sep = () => <span className="fmt-sep" />;

/** "Body ▾": the line's style, with a menu to change it. */
export function StyleMenu({ view, current }: { view: () => EditorView | null; current: BlockStyle }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const label = BLOCK_STYLES.find((s) => s.id === current)?.label ?? 'Body';
  return (
    <span className="fmt-style" ref={box}>
      <button type="button" className="fmt-style-btn" title="Text style" aria-haspopup="menu" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}>
        <span className="fmt-aa">Aa</span>
        {label}
        <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
          {I.caret}
        </svg>
      </button>
      {open && (
        <span className="fmt-menu" role="menu">
          {BLOCK_STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={s.id === current}
              className={`fmt-menu-item s-${s.id}${s.id === current ? ' on' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const v = view();
                if (v) setStyle(v, s.id);
                setOpen(false);
              }}
            >
              <span>{s.label}</span>
              {s.keys && <kbd>{s.keys}</kbd>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

export const MARK_BUTTONS: { mark: Mark; title: string; glyph: ReactNode }[] = [
  { mark: 'bold', title: 'Bold (⌘B)', glyph: <b>B</b> },
  { mark: 'italic', title: 'Italic (⌘I)', glyph: <i>I</i> },
  { mark: 'underline', title: 'Underline (⌘U)', glyph: <u>U</u> },
  { mark: 'strike', title: 'Strikethrough (⇧⌘X)', glyph: <s>S</s> },
  { mark: 'highlight', title: 'Highlight (⇧⌘H)', glyph: <Svg>{I.highlight}</Svg> },
];
export const LIST_BUTTONS: { kind: ListKind; title: string; icon: ReactNode }[] = [
  { kind: 'bullet', title: 'Bulleted list (⇧⌘8)', icon: I.bullets },
  { kind: 'number', title: 'Numbered list (⇧⌘7)', icon: I.numbers },
  { kind: 'task', title: 'Checklist (⇧⌘9)', icon: I.task },
];

/** The small bar over selected text, placed just above it. */
export function SelectionBar({ view, at }: { view: EditorView; at: { left: number; top: number } }) {
  const st = formatState(view.state);
  const get = () => view;
  return createPortal(
    <div className="fmt-float" style={{ left: at.left, top: at.top }} role="toolbar" aria-label="Format selection" onMouseDown={(e) => e.preventDefault()}>
      <StyleMenu view={get} current={st.style} />
      <Sep />
      {MARK_BUTTONS.map((b) => (
        <Btn key={b.mark} title={b.title} on={st.marks[b.mark]} onPress={() => toggleMark(view, b.mark)}>
          {b.glyph}
        </Btn>
      ))}
      <Sep />
      {LIST_BUTTONS.map((b) => (
        <Btn key={b.kind} title={b.title} on={st.list === b.kind} onPress={() => toggleList(view, b.kind)}>
          <Svg>{b.icon}</Svg>
        </Btn>
      ))}
      <Sep />
      <Btn title="Link (⌘K)" onPress={() => insertLink(view)}>
        <Svg>{I.link}</Svg>
      </Btn>
      <Btn title="Tag" onPress={() => typeTrigger(view, '#')}>
        <span className="fmt-hash">#</span>
      </Btn>
      <Btn title="Mention someone" onPress={() => typeTrigger(view, '@')}>
        <Svg>{I.at}</Svg>
      </Btn>
    </div>,
    document.body,
  );
}
