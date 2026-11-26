/**
 * Setting up a new regular meeting (a recurring note), a step at a time: its name (and the person, for a 1:1),
 * when it meets, and what each meeting's notes start with. Every step but the first can be skipped,
 * and everything can be changed on the note afterwards.
 * (One-off meetings are plain notes, and don't come here.)
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import * as Icon from './icons';
import { Participants } from './People';
import { parseDay, personFor, todayKey, type Data } from './store';
import { describeSchedule, type Schedule } from './schedule';
import { useScheduleFields } from './ScheduleControl';
import { groupTemplates, templateById, templateText, useTemplates } from './templates';

export type NewMeetingChoice = { title: string; people: string[]; schedule: Schedule | null; template?: string };

const STEPS = ['Name', 'When', 'Notes'];

export function NewMeeting({ data, setData, onCreate, onClose }: { data: Data; setData: Dispatch<SetStateAction<Data>>; onCreate: (c: NewMeetingChoice) => void; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const [regular, setRegular] = useState(true);
  const [template, setTemplate] = useState<string | undefined>();
  const { schedule, fields } = useScheduleFields({ weeks: 1, day: parseDay(todayKey()).getDay() });
  const templates = useTemplates();
  const nameRef = useRef<HTMLInputElement>(null);

  // One person and no name: a 1:1 with them.
  const one = people.length === 1 ? personFor(data.people, people[0]) : undefined;
  const name = title.trim() || (one ? `1:1 with ${one.name}` : '');
  const oneToOne = !!one || /^1:1\b/.test(title.trim());
  // 1:1 templates first for a 1:1, meeting ones first for a group.
  const groups = groupTemplates(templates).sort(([a], [b]) => {
    const first = oneToOne ? '1:1s' : 'Team meetings';
    return (b === first ? 1 : 0) - (a === first ? 1 : 0);
  });

  const create = () => onCreate({ title: name, people, schedule: regular ? schedule : null, template });
  const next = () => {
    if (step === 0 && !name) return nameRef.current?.focus();
    if (step < 2) setStep(step + 1);
    else create();
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // The people field handles its own Return (picking a name) and Escape (closing its list).
      if (e.defaultPrevented || (e.target as Element).closest?.('.participant-add')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        nextRef.current();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const nextRef = useRef(next);
  nextRef.current = next;

  // The template's parts, in a line: "Context · Options · Feedback".
  const preview = template
    ? templateText(template)
        .split('\n')
        .map((l) => l.replace(/^\s*(?:#+|[-*]|\d+\.|- \[ \])\s*/, '').replace(/\{cursor\}|\{date\}|\*\*/g, '').trim())
        .filter((l) => /\w/.test(l))
        .slice(0, 8)
    : [];

  return createPortal(
    <div className="nm-back" onMouseDown={onClose}>
      <div className="nm" role="dialog" aria-label="New regular meeting" onMouseDown={(e) => e.stopPropagation()}>
        <div className="nm-top">
          <span className="nm-icon">
            <Icon.Repeat width={15} height={15} />
          </span>
          <b>{step === 0 ? 'New regular meeting' : name}</b>
          <span className="grow" />
          <span className="nm-steps" aria-label={`Step ${step + 1} of 3`}>
            {STEPS.map((s, i) => (
              <button key={s} type="button" className={i === step ? 'on' : i < step ? 'done' : ''} disabled={i > step} onClick={() => setStep(i)}>
                {s}
              </button>
            ))}
          </span>
        </div>

        {step === 0 && (
          <div className="nm-body">
            <h2>What’s the meeting?</h2>
            <input ref={nameRef} className="nm-name" autoFocus value={title} placeholder={one ? `1:1 with ${one.name}` : 'Weekly team sync'} onChange={(e) => setTitle(e.target.value)} />
            {/* Only a 1:1 keeps a person: a group meeting's people are whoever you @mention in its notes. */}
            <Participants value={people} data={data} setData={setData} label="1:1 with" onChange={(p) => setPeople(p.slice(-1))} />
            <p className="nm-hint">{one ? `A 1:1 with ${one.name}.` : 'For a 1:1, add the person. For a group meeting, leave this empty and @mention people in the notes where it matters.'}</p>
          </div>
        )}

        {step === 1 && (
          <div className="nm-body">
            <h2>When does it meet?</h2>
            {regular ? (
              <div className="nm-sched">{fields}</div>
            ) : (
              <p className="nm-hint">No set schedule. Jot will suggest one once it can see a pattern in the meetings.</p>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="nm-body">
            <h2>Each meeting’s notes start with…</h2>
            <div className="nm-tpls">
              <button type="button" className={!template ? 'nm-tpl on' : 'nm-tpl'} onClick={() => setTemplate(undefined)}>
                <b>Nothing</b>
                <small>A blank page</small>
              </button>
              {groups.flatMap(([group, list]) =>
                list.map((t) => (
                  <button key={t.id} type="button" className={template === t.id ? 'nm-tpl on' : 'nm-tpl'} onClick={() => setTemplate(t.id)}>
                    <b>{t.name}</b>
                    <small>{group}</small>
                  </button>
                )),
              )}
            </div>
            {preview.length > 0 && <div className="nm-peek">{preview.join(' · ')}</div>}
            <p className="nm-hint nm-summary">
              {[name, one ? `with ${one.name}` : '', regular ? describeSchedule(schedule) : 'no set schedule', templateById(template)?.name].filter(Boolean).join(' · ')}
            </p>
          </div>
        )}

        <div className="nm-foot">
          {step > 0 ? (
            <button type="button" className="nm-link" onClick={() => setStep(step - 1)}>
              ‹ Back
            </button>
          ) : (
            <button type="button" className="nm-link" onClick={onClose}>
              Cancel
            </button>
          )}
          <span className="grow" />
          {step === 1 && (
            <button type="button" className="nm-link quiet" onClick={() => setRegular((r) => !r)}>
              {regular ? 'It’s not on a schedule' : 'Set a schedule'}
            </button>
          )}
          <button type="button" className="nm-go" disabled={step === 0 && !name} onClick={next}>
            {step < 2 ? 'Continue' : 'Create meeting'}
            <kbd>↵</kbd>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
