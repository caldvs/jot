/**
 * Setting up a new regular meeting (a recurring note) in two steps: its name (and the person, for a 1:1), then
 * when it meets. The second can be skipped, and both can be changed on the note afterwards.
 * (One-off meetings are plain notes, and don't come here.)
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import * as Icon from './icons';
import { Participants } from './People';
import { parseDay, personFor, todayKey, type Data } from './store';
import { describeSchedule, type Schedule } from './schedule';
import { useScheduleFields } from './ScheduleControl';

export type NewMeetingChoice = { title: string; people: string[]; schedule: Schedule | null };

const STEPS = ['Name', 'When'];

export function NewMeeting({ data, setData, onCreate, onClose }: { data: Data; setData: Dispatch<SetStateAction<Data>>; onCreate: (c: NewMeetingChoice) => void; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const [regular, setRegular] = useState(true);
  const { schedule, fields } = useScheduleFields({ weeks: 1, day: parseDay(todayKey()).getDay() });
  const nameRef = useRef<HTMLInputElement>(null);

  // One person and no name: a 1:1 with them, named after them.
  const one = people.length === 1 ? personFor(data.people, people[0]) : undefined;
  const name = title.trim() || (one ? one.name : '');

  const create = () => onCreate({ title: name, people, schedule: regular ? schedule : null });
  const next = () => {
    if (step === 0 && !name) return nameRef.current?.focus();
    if (step < STEPS.length - 1) setStep(step + 1);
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

  return createPortal(
    <div className="nm-back" onMouseDown={onClose}>
      <div className="nm" role="dialog" aria-label="New regular meeting" onMouseDown={(e) => e.stopPropagation()}>
        <div className="nm-top">
          <span className="nm-icon">
            <Icon.Repeat width={15} height={15} />
          </span>
          <b>{step === 0 ? 'New regular meeting' : name}</b>
          <span className="grow" />
          <span className="nm-steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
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
            <input ref={nameRef} className="nm-name" autoFocus value={title} placeholder={one ? one.name : 'Weekly team sync'} onChange={(e) => setTitle(e.target.value)} />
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
            <p className="nm-hint nm-summary">{[name, one ? `with ${one.name}` : '', regular ? describeSchedule(schedule) : 'no set schedule'].filter(Boolean).join(' · ')}</p>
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
            {step < STEPS.length - 1 ? 'Continue' : 'Create meeting'}
            <kbd>↵</kbd>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
