/**
 * The switch at the top of the sidebar between Jot's two halves. Desk is the day's tools (To-Dos, Meetings, What I Did,
 * People, scratch pads, whiteboards); Library is the folders of notes you keep. The sidebar shows one at a time.
 * When you're in the Library, Desk shows how many to-dos are due, quietly, so nothing waits unseen.
 * Desk is a sun (your day), so the briefcase only ever means a work space. ⌥⌘1 and ⌥⌘2 switch (App.tsx): ⌘1–5 already
 * go to places and ⌃1–9 to spaces. On the rail the pair lies across the top with a rule under it, so it reads as one
 * switch and not as two more places.
 */
import * as Icon from './icons';
import type { Mode } from './layout';

export type { Mode };

export function ModeSwitch({ mode, onChange, due, rail }: { mode: Mode; onChange: (m: Mode) => void; due?: number; rail?: boolean }) {
  const tab = (m: Mode, label: string, icon: JSX.Element, about: string, key: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      className={`mode-tab${mode === m ? ' on' : ''}`}
      title={`${label}  ${key}\n${about}`}
      aria-label={rail ? label : undefined}
      onClick={() => onChange(m)}
    >
      {icon}
      <span className="mode-label">{label}</span>
      {m === 'desk' && mode !== 'desk' && !!due && <span className="mode-due">{due}</span>}
    </button>
  );
  return (
    <div className="mode">
      <div className="mode-switch" role="tablist" aria-label="Desk or Library">
        {tab('desk', 'Desk', <Icon.Sun width={14} height={14} className="c-sun" />, 'To-dos, meetings and the rest of your day', '⌥⌘1')}
        {tab('library', 'Library', <Icon.Folder width={14} height={14} className="c-indigo" />, 'Your folders of notes', '⌥⌘2')}
      </div>
      {!rail && <p className="mode-hint">⌥⌘1 Desk · ⌥⌘2 Library</p>}
    </div>
  );
}
