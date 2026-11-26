/**
 * The change of space. Switching reloads the window on the other folder (see Spaces.tsx), which would flash an empty
 * window. Instead a soft curtain in the new space's colour fades in, showing its badge and name. It's still up when the
 * window comes back, and lifts once the new space has loaded, while the window settles in under it.
 */
import { useEffect, useLayoutEffect, useState } from 'react';
import { SpaceGlyph } from './Spaces';
import type { SpaceIcon } from './store';

type Look = { name: string; color: string; icon: SpaceIcon };
const KEY = 'jot.switching';
/** How long the curtain takes to come down before the reload. */
const IN_MS = 240;

let ready = false;
const READY = 'jot:space-ready';
const START = 'jot:switching';

/** Brings the curtain down for a switch to `look`; resolves once it's down, so the window can reload behind it. */
export function curtainDown(look: Look) {
  sessionStorage.setItem(KEY, JSON.stringify({ ...look, at: Date.now() }));
  window.dispatchEvent(new CustomEvent(START, { detail: look }));
  return new Promise<void>((done) =>
    setTimeout(() => {
      // Keep the curtain as drawn, so the page can put it back the moment it reloads, before the app's code has loaded
      // (index.html): otherwise there's a blank frame or two between the windows, which flickers.
      const card = document.querySelector('.space-curtain-card')?.outerHTML;
      if (card) sessionStorage.setItem(KEY, JSON.stringify({ ...look, at: Date.now(), card }));
      done();
    }, IN_MS),
  );
}
/** The space has loaded (its sidebar is drawn): the curtain can lift. */
export function spaceReady() {
  ready = true;
  window.dispatchEvent(new Event(READY));
}
/** Takes the curtain away at once, when a switch fails. */
export function curtainCancel() {
  sessionStorage.removeItem(KEY);
  window.dispatchEvent(new Event(READY));
}

/** A switch that was under way when the window reloaded (only a recent one: never a stale curtain). */
function arriving(): Look | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as (Look & { at: number }) | null;
    return s && Date.now() - s.at < 8000 ? s : null;
  } catch {
    return null;
  }
}

export function SpaceCurtain() {
  const [look, setLook] = useState<Look | null>(arriving);
  // down: coming down before the reload; up: already there after it; lifting: fading away.
  const [phase, setPhase] = useState<'down' | 'up' | 'lifting'>('up');

  // This curtain is drawn now, exactly over the page's stand-in (index.html): take that away.
  useLayoutEffect(() => document.getElementById('space-preload')?.remove(), []);

  useEffect(() => {
    if (look && phase === 'up') document.documentElement.classList.add('space-arriving');
    const lift = () => {
      if (!sessionStorage.getItem(KEY) && !look) return;
      sessionStorage.removeItem(KEY);
      // A moment to show the name, then away; the window settles in as it goes.
      setTimeout(() => {
        setPhase('lifting');
        document.documentElement.classList.remove('space-arriving');
      }, 160);
      setTimeout(() => setLook(null), 160 + 420);
    };
    const start = (e: Event) => {
      setLook((e as CustomEvent<Look>).detail);
      setPhase('down');
    };
    window.addEventListener(START, start);
    window.addEventListener(READY, lift);
    // The space may have loaded before this was listening.
    if (ready && look && phase === 'up') lift();
    // Never left up: if the space doesn't load, it lifts anyway.
    const stuck = look && phase === 'up' ? setTimeout(lift, 6000) : undefined;
    return () => {
      window.removeEventListener(START, start);
      window.removeEventListener(READY, lift);
      clearTimeout(stuck);
    };
  }, [look, phase]);

  if (!look) return null;
  return (
    <div className={`space-curtain ${phase}`} style={{ ['--space' as string]: look.color }} aria-live="polite">
      <div className="space-curtain-card">
        <span className="space-curtain-badge">
          <SpaceGlyph icon={look.icon} size={22} />
        </span>
        <span className="space-curtain-name">{look.name}</span>
      </div>
    </div>
  );
}
