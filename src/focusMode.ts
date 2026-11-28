/**
 * Focus while typing: after a few seconds of steady typing in a note, the sidebar, the notes list and the bar above
 * the note fade, leaving the writing. Moving the pointer, clicking, Esc or leaving the text brings them back.
 * Off unless turned on from the palette (kept per Mac, in localStorage): fading while you write was distracting.
 */
import { useEffect, useState } from 'react';

// A new key: the old one could hold "on" from when it was on by default.
const KEY = 'jot.focusWhileTyping';
/** How long you type before things fade, and how long a pause starts the count again. */
const AFTER_MS = 2500;
const PAUSE_MS = 2000;

export function useFocusMode() {
  const [on, setOnState] = useState(() => localStorage.getItem(KEY) === 'on');
  const [focusing, setFocusing] = useState(false);
  const setOn = (v: boolean) => {
    localStorage.setItem(KEY, v ? 'on' : 'off');
    setOnState(v);
  };

  useEffect(() => {
    if (!on) return setFocusing(false);
    let start = 0;
    let last = 0;
    let faded = false;
    // Where the pointer was when things faded: a nudge of a few pixels doesn't count as moving it.
    let from: { x: number; y: number } | null = null;
    const fade = (v: boolean) => {
      if (v === faded) return;
      faded = v;
      from = null;
      setFocusing(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return fade(false);
      if (e.metaKey || e.ctrlKey || !(e.target as Element | null)?.closest?.('.cm-content')) return;
      const now = performance.now();
      if (now - last > PAUSE_MS) start = now;
      last = now;
      if (now - start > AFTER_MS) fade(true);
    };
    const move = (e: MouseEvent) => {
      if (!faded) return;
      if (!from) from = { x: e.clientX, y: e.clientY };
      else if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) fade(false);
    };
    const back = () => fade(false);
    const left = (e: FocusEvent) => (e.target as Element | null)?.closest?.('.cm-content') && fade(false);
    window.addEventListener('keydown', key, true);
    window.addEventListener('mousemove', move);
    window.addEventListener('mousedown', back, true);
    window.addEventListener('focusout', left);
    window.addEventListener('blur', back);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mousedown', back, true);
      window.removeEventListener('focusout', left);
      window.removeEventListener('blur', back);
    };
  }, [on]);

  return { on, setOn, focusing };
}
