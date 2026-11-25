/**
 * The formatting bars for note text:
 *   FormatBar     — across the top of a note: lists, template, picture, link and @mention.
 *   SelectionBar  — over selected text: style, bold, italic, underline, strike, highlight, link, #tag, @mention.
 * Both act on the note's editor you were last in (see MarkdownEditor) and only write markdown (formatting.ts).
 */
import { EditorView } from '@codemirror/view';
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BLOCK_STYLES, formatState, insertLink, setStyle, toggleList, toggleMark, typeTrigger, type BlockStyle, type FormatState, type ListKind, type Mark } from './formatting';
import { imagePrefixOf, insertImages, lastEditor, subscribeEditors } from './MarkdownEditor';
import { IMAGE_EXT } from './NoteImage';
import { canSaveTemplates, groupTemplates, insertTemplate, saveTemplate, useTemplates } from './templates';

/**
 * The format bar's icons, drawn on a 20-point grid in the manner of SF Symbols: one even stroke, round ends,
 * solid dots and real numerals where those read better than lines.
 */
const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="1.35" fill="currentColor" stroke="none" />;
const numeral = (n: string, y: number) => (
  <text x="4" y={y} textAnchor="middle" fontSize="6.4" fontWeight="600" fontFamily="-apple-system, 'SF Pro Text', sans-serif" fill="currentColor" stroke="none">
    {n}
  </text>
);
const I = {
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
  image: (
    <>
      <rect x="2.5" y="3.5" width="15" height="13" rx="2.6" />
      <circle cx="7" cy="8" r="1.4" />
      <path d="m2.8 14.6 4-3.6 3 2.6 2.5-2 4.9 4" />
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
  template: (
    <>
      <path d="M11.5 2.5H6A2.5 2.5 0 0 0 3.5 5v10A2.5 2.5 0 0 0 6 17.5h8a2.5 2.5 0 0 0 2.5-2.5V7.5Z" />
      <path d="M11.5 2.5v3.2a1.8 1.8 0 0 0 1.8 1.8h3.2M7 11h6M7 14h4" />
    </>
  ),
};

function Btn({ title, on, onPress, children }: { title: string; on?: boolean; onPress: () => void; children: ReactNode }) {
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
const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    {children}
  </svg>
);
const Sep = () => <span className="fmt-sep" />;

/**
 * Where a menu under a button in the note bar goes. The bar hides what overflows it (so it stays one line),
 * which would clip a menu inside it, so menus are placed against the window instead.
 */
function useMenuSpot(box: React.RefObject<HTMLElement | null>, open: boolean) {
  const [spot, setSpot] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !box.current) return setSpot(null);
    const r = box.current.getBoundingClientRect();
    setSpot({ top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - 260) });
  }, [open, box]);
  return spot ? ({ position: 'fixed', top: spot.top, left: spot.left } as const) : ({ visibility: 'hidden' } as const);
}

/** "Body ▾": the line's style, with a menu to change it. */
function StyleMenu({ view, current }: { view: () => EditorView | null; current: BlockStyle }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const label = BLOCK_STYLES.find((s) => s.id === current)?.label ?? 'Body';
  const spot = useMenuSpot(box, open && !box.current?.closest('.fmt-float'));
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
        <span className="fmt-menu" role="menu" style={box.current?.closest('.fmt-float') ? undefined : spot}>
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

/** The template button: pick one to put it in the note, or save the note's text as a new one. */
function TemplateMenu({ view }: { view: () => EditorView | null }) {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const templates = useTemplates();
  const spot = useMenuSpot(box, open);
  useEffect(() => {
    if (!open) return setNaming(null);
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const save = async () => {
    const v = view();
    const name = naming?.trim();
    if (!v || !name) return;
    await saveTemplate(name, v.state.doc.toString());
    setOpen(false);
  };
  return (
    <span className="fmt-style" ref={box}>
      <Btn title="Insert a template (or type / on an empty line)" on={open} onPress={() => setOpen((o) => !o)}>
        <Svg>{I.template}</Svg>
      </Btn>
      {open && (
        <span className="fmt-menu tpl-menu" role="menu" style={spot}>
          <span className="tpl-scroll">
            {groupTemplates(templates).map(([group, list]) => (
              <span key={group} className="tpl-group">
                <span className="tpl-head">{group}</span>
                {list.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitem"
                    className="fmt-menu-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const v = view();
                      if (v) insertTemplate(v, t);
                      setOpen(false);
                    }}
                  >
                    <span>{t.name}</span>
                  </button>
                ))}
              </span>
            ))}
          </span>
          {canSaveTemplates && (
            <span className="tpl-foot">
              {naming === null ? (
                <>
                  <button type="button" className="fmt-menu-item quiet" onMouseDown={(e) => e.preventDefault()} onClick={() => setNaming('')} disabled={!view()?.state.doc.length}>
                    <span>Save this text as a template…</span>
                  </button>
                  <button type="button" className="fmt-menu-item quiet" onClick={() => (setOpen(false), window.dispatchEvent(new CustomEvent('jot:manage-templates')))}>
                    <span>Edit templates…</span>
                  </button>
                </>
              ) : (
                <form
                  className="tpl-name"
                  onSubmit={(e) => {
                    e.preventDefault();
                    save();
                  }}
                >
                  <input autoFocus placeholder="Template name" value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNaming(null)} />
                  <button type="submit" className="btn sm" disabled={!naming.trim()}>
                    Save
                  </button>
                </form>
              )}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

const MARK_BUTTONS: { mark: Mark; title: string; glyph: ReactNode }[] = [
  { mark: 'bold', title: 'Bold (⌘B)', glyph: <b>B</b> },
  { mark: 'italic', title: 'Italic (⌘I)', glyph: <i>I</i> },
  { mark: 'underline', title: 'Underline (⌘U)', glyph: <u>U</u> },
  { mark: 'strike', title: 'Strikethrough (⇧⌘X)', glyph: <s>S</s> },
  { mark: 'highlight', title: 'Highlight (⇧⌘H)', glyph: <Svg>{I.highlight}</Svg> },
];
const LIST_BUTTONS: { kind: ListKind; title: string; icon: ReactNode }[] = [
  { kind: 'bullet', title: 'Bulleted list (⇧⌘8)', icon: I.bullets },
  { kind: 'number', title: 'Numbered list (⇧⌘7)', icon: I.numbers },
  { kind: 'task', title: 'Checklist (⇧⌘9)', icon: I.task },
];

/** Re-renders when the editor you're in changes or moves. */
function useEditorTick() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useEffect(() => subscribeEditors(tick), []);
}

/** The bar across the top of a note. Acts on the note's editor you were last in, else its first one. */
export function FormatBar() {
  useEditorTick();
  const bar = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const target = (): EditorView | null => {
    const scope = bar.current?.closest('.editor-inner');
    if (!scope) return null;
    const last = lastEditor();
    if (last && scope.contains(last.dom)) return last;
    const el = scope.querySelector<HTMLElement>('.cm-editor');
    return el ? EditorView.findFromDOM(el) : null;
  };
  const v = target();
  const st: FormatState | null = v ? formatState(v.state) : null;
  const act = (f: (v: EditorView) => void) => () => {
    const t = target();
    if (t) f(t);
  };
  return (
    <div className="fmt-bar" ref={bar} role="toolbar" aria-label="Formatting">
      {/* Text style (⌘⌥1–3, ⌘⌥0) and undo (⌘Z) have shortcuts, and the style is in the bar over a selection. */}
      {LIST_BUTTONS.map((b) => (
        <Btn key={b.kind} title={b.title} on={st?.list === b.kind} onPress={act((v) => toggleList(v, b.kind))}>
          <Svg>{b.icon}</Svg>
        </Btn>
      ))}
      <Sep />
      <TemplateMenu view={target} />
      <Btn title="Add a picture" onPress={() => file.current?.click()}>
        <Svg>{I.image}</Svg>
      </Btn>
      <Btn title="Link (select text, then ⌘K)" onPress={act(insertLink)}>
        <Svg>{I.link}</Svg>
      </Btn>
      <Btn title="Mention someone" onPress={act((v) => typeTrigger(v, '@'))}>
        <Svg>{I.at}</Svg>
      </Btn>
      <input
        ref={file}
        type="file"
        accept={Object.keys(IMAGE_EXT).join(',')}
        multiple
        hidden
        onChange={(e) => {
          const t = target();
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (t && files.length) insertImages(t, files, t.state.doc.lineAt(t.state.selection.main.head).to, imagePrefixOf(t));
        }}
      />
    </div>
  );
}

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
