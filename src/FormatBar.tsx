/**
 * The formatting bars for note text:
 *   FormatBar     — across the top of a note: style, lists, picture, link, @mention, undo and redo.
 *   SelectionBar  — over selected text: style, bold, italic, underline, strike, highlight, link, #tag, @mention.
 * Both act on the note's editor you were last in (see MarkdownEditor) and only write markdown (formatting.ts).
 */
import { EditorView } from '@codemirror/view';
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BLOCK_STYLES, formatState, insertLink, redo, setStyle, toggleList, toggleMark, typeTrigger, undo, type BlockStyle, type FormatState, type ListKind, type Mark } from './formatting';
import { imagePrefixOf, insertImages, lastEditor, subscribeEditors } from './MarkdownEditor';
import { IMAGE_EXT } from './NoteImage';
import { canSaveTemplates, groupTemplates, insertTemplate, saveTemplate, useTemplates } from './templates';

const I = {
  bullets: <path d="M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01" />,
  numbers: <path d="M6 4h8M6 8h8M6 12h8M2 3l1-.5V6M1.8 9.6c.4-.6 1.8-.6 1.8.3 0 .7-1.8 1.4-1.8 2.2h1.9" />,
  task: (
    <>
      <rect x="1.5" y="2.5" width="5" height="5" rx="1.3" />
      <rect x="1.5" y="8.5" width="5" height="5" rx="1.3" />
      <path d="M2.8 5l1 1 1.6-1.8M9 5h5.5M9 11h5.5" />
    </>
  ),
  image: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
      <circle cx="5.5" cy="6.5" r="1.2" />
      <path d="M2 12l4-3.5 3 2.5 2-1.5 3.5 2.5" />
    </>
  ),
  link: <path d="M6.5 9.5l3-3M7 4.5l1.3-1.3a2.8 2.8 0 014 4L11 8.5M9 11.5l-1.3 1.3a2.8 2.8 0 01-4-4L5 7.5" />,
  at: (
    <>
      <circle cx="8" cy="8" r="2.6" />
      <path d="M10.6 8v1.2a1.9 1.9 0 003.8 0V8A6.4 6.4 0 108 14.4" />
    </>
  ),
  undo: <path d="M5.5 3.5L2.5 6.5l3 3M2.5 6.5h7a4 4 0 010 8H7" />,
  redo: <path d="M10.5 3.5l3 3-3 3M13.5 6.5h-7a4 4 0 000 8H9" />,
  highlight: (
    <>
      <path d="M9.5 2.5l4 4-6 6H3.5v-4z" />
      <path d="M2 14.6h12" stroke="#f5c400" strokeWidth="2.2" />
    </>
  ),
  caret: <path d="M2 3.5l3 3 3-3" />,
  template: (
    <>
      <rect x="2" y="1.5" width="12" height="13" rx="2" />
      <path d="M5 5h6M5 8h6M5 11h3.5" />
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
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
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
                <button type="button" className="fmt-menu-item quiet" onMouseDown={(e) => e.preventDefault()} onClick={() => setNaming('')} disabled={!view()?.state.doc.length}>
                  <span>Save this text as a template…</span>
                </button>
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
      <StyleMenu view={target} current={st?.style ?? 'body'} />
      <Sep />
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
      <Sep />
      <Btn title="Undo (⌘Z)" onPress={act(undo)}>
        <Svg>{I.undo}</Svg>
      </Btn>
      <Btn title="Redo (⇧⌘Z)" onPress={act(redo)}>
        <Svg>{I.redo}</Svg>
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
