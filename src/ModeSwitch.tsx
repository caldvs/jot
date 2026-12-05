/**
 * The switch at the top of the sidebar between Jot's two halves. Desk is the day's tools (Today, To-Dos, Meetings,
 * People, What I Did, scratch pads, whiteboards); Library is the folders of notes you keep. The sidebar shows one at
 * a time. When you're in the Library, Desk shows how many to-dos are due, so nothing waits unseen.
 */
import * as Icon from './icons';
import type { Mode } from './layout';

export type { Mode };

export function ModeSwitch({ mode, onChange, due, rail }: { mode: Mode; onChange: (m: Mode) => void; due?: number; rail?: boolean }) {
  const tab = (m: Mode, label: string, icon: JSX.Element, about: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      className={`mode-tab${mode === m ? ' on' : ''}`}
      title={about}
      aria-label={rail ? label : undefined}
      onClick={() => onChange(m)}
    >
      {icon}
      <span className="mode-label">{label}</span>
      {m === 'desk' && mode !== 'desk' && !!due && <span className="mode-due">{due}</span>}
    </button>
  );
  return (
    <div className="mode-switch" role="tablist" aria-label="Desk or Library">
      {tab('desk', 'Desk', <Icon.Calendar width={14} height={14} className="c-red" />, 'Today, to-dos, meetings and the rest of your day')}
      {tab('library', 'Library', <Icon.Folder width={14} height={14} className="c-indigo" />, 'Your folders of notes')}
    </div>
  );
}
