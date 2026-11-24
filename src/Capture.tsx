/**
 * The quick capture box: ⌃⌥J from any app. Type a to-do (with #tags, @people, ! as usual) or a note
 * (its first line becomes the title), press Return, and it's in Jot. Tab switches between the two.
 * It runs in its own small window; what's typed goes to the main window, which adds it (App.tsx).
 */
import { useEffect, useRef, useState } from 'react';
import * as Icon from './icons';

type Kind = 'todo' | 'note';
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
const invoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__?.invoke;
const KIND_KEY = 'jot.capture.kind';

export function Capture() {
  const [kind, setKind] = useState<Kind>(() => (localStorage.getItem(KIND_KEY) === 'note' ? 'note' : 'todo'));
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => localStorage.setItem(KIND_KEY, kind), [kind]);

  // Each time the box opens: ready to type.
  useEffect(() => {
    const ready = () => {
      field.current?.focus();
      field.current?.select();
    };
    ready();
    window.addEventListener('focus', ready);
    return () => window.removeEventListener('focus', ready);
  }, []);

  const close = () => invoke?.('hide_capture');
  const submit = async () => {
    const t = text.trim();
    if (!t) return close();
    await invoke?.('capture', { kind, text: t });
    setText('');
  };

  return (
    <div className="capture">
      <div className="capture-row">
        <span className={`capture-icon ${kind}`}>{kind === 'todo' ? <Icon.Todos width={20} height={20} /> : <Icon.Note width={20} height={20} />}</span>
        <textarea
          ref={field}
          rows={1}
          value={text}
          placeholder={kind === 'todo' ? 'New to-do — #tag, @person, ! for high' : 'New note — the first line is its title'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              close();
            } else if (e.key === 'Tab') {
              e.preventDefault();
              setKind((k) => (k === 'todo' ? 'note' : 'todo'));
            }
          }}
        />
      </div>
      <div className="capture-foot" data-tauri-drag-region>
        <span className="capture-kinds" role="radiogroup" aria-label="Add as">
          {(['todo', 'note'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => setKind(k)}>
              {k === 'todo' ? 'To-do' : 'Note'}
            </button>
          ))}
        </span>
        <span className="capture-keys" data-tauri-drag-region>
          <kbd>⇥</kbd> switch · <kbd>⇧↵</kbd> new line · <kbd>↵</kbd> add · <kbd>esc</kbd>
        </span>
      </div>
    </div>
  );
}

/** Is this the capture window? (Its window label in the app; ?capture in a browser, to look at it.) */
export function isCaptureWindow() {
  const label = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata?.currentWindow?.label;
  return label === 'capture' || new URLSearchParams(location.search).has('capture');
}
