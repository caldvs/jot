/**
 * A recurring note's "Repeats" line: its schedule as a chip, a one-click suggestion when Jot can see the
 * pace already, or "Set a schedule". Each opens a small popover: how often, which day, what time, and
 * (every few weeks) which week it starts, with the next three dates to check it by.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Icon from './icons';
import { dayLabel, parseDay, todayKey, type Note } from './store';
import { describeSchedule, formatRepeats, guessSchedule, meetingDates, scheduleOf, upcomingDates, type Schedule } from './schedule';

const short = (k: string) => parseDay(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const DAY_KEYS: [number, string][] = [[1, 'M'], [2, 'T'], [3, 'W'], [4, 'T'], [5, 'F'], [6, 'S'], [0, 'S']];
const HOW_OFTEN: [number, string][] = [[1, 'Weekly'], [2, '2 weeks'], [4, '4 weeks'], [0, 'Monthly']];
const WHICH: [number, string][] = [[1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'], [-1, 'Last']];

/** Where a new schedule starts: what Jot can see, else weekly on the day of the last meeting (or today). */
export function startingSchedule(n: Note): Schedule {
  const guess = guessSchedule(n);
  if (guess) return guess;
  const last = (n.entries ?? []).find((e) => e.body.trim())?.date ?? todayKey();
  return { weeks: 1, day: parseDay(last).getDay() };
}

/** The line under a recurring note's title. */
export function RepeatsRow({ note, onChange }: { note: Note; onChange: (repeats: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const schedule = scheduleOf(note);
  const guess = schedule ? null : guessSchedule(note);
  const next = schedule && upcomingDates(schedule, 1)[0];
  return (
    <div className="repeats">
      <span className="repeats-label">Repeats</span>
      <span className="repeats-anchor">
        {schedule ? (
          <button type="button" className={open ? 'repeats-chip set on' : 'repeats-chip set'} title="Change or remove the schedule" onClick={() => setOpen((o) => !o)}>
            <Icon.Repeat width={13} height={13} />
            {describeSchedule(schedule)}
            {next && <span className="repeats-next">· next {dayLabel(next).replace(/^(Today|Tomorrow)$/, (w) => w.toLowerCase())}</span>}
          </button>
        ) : guess ? (
          <span className="repeats-suggest">
            <Icon.Repeat width={13} height={13} />
            <b>{describeSchedule(guess)}?</b>
            <button type="button" className="repeats-yes" onClick={() => onChange(formatRepeats(guess))}>
              Use this
            </button>
            <button type="button" className="repeats-change" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              Change…
            </button>
          </span>
        ) : (
          <button type="button" className={open ? 'repeats-chip on' : 'repeats-chip'} onClick={() => setOpen((o) => !o)}>
            <Icon.Repeat width={13} height={13} /> Set a schedule
          </button>
        )}
        {open && (
          <SchedulePop
            initial={schedule ?? startingSchedule(note)}
            existing={!!schedule}
            onSave={(s) => {
              onChange(s ? formatRepeats(s) : undefined);
              setOpen(false);
            }}
            onClose={() => setOpen(false)}
          />
        )}
      </span>
    </div>
  );
}

/** The schedule as one part of a meeting's control strip: "Every Wednesday ⌄", or "Doesn't repeat". */
export function ScheduleSeg({ note, onChange }: { note: Note; onChange: (repeats: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const schedule = scheduleOf(note);
  const next = schedule && upcomingDates(schedule, 1)[0];
  return (
    <span className="seg-anchor">
      <button
        type="button"
        className={`seg${open ? ' on' : ''}${schedule ? '' : ' unset'}`}
        title={schedule ? `Repeats ${describeSchedule(schedule).toLowerCase()}${next ? `; next ${dayLabel(next).toLowerCase()}` : ''}` : 'Set when this meeting repeats'}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon.Repeat width={14} height={14} />
        <span className="seg-label">{schedule ? describeSchedule(schedule, false) : 'Doesn’t repeat'}</span>
        <svg className="seg-chev" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
          <path d="M2 3.5l3 3 3-3" />
        </svg>
      </button>
      {open && (
        <SchedulePop
          initial={schedule ?? startingSchedule(note)}
          existing={!!schedule}
          onSave={(s) => {
            onChange(s ? formatRepeats(s) : undefined);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}

/** The schedule popover. `onSave(null)` removes it. */
export function SchedulePop({ initial, existing, onSave, onClose }: { initial: Schedule; existing: boolean; onSave: (s: Schedule | null) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const { schedule, fields } = useScheduleFields(initial);

  // Opens upwards when there isn't room below.
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8 && r.top - r.height - 40 > 0) setUp(true);
  }, []);
  useEffect(() => {
    // Anywhere but the popover and what opened it (which toggles it itself).
    const away = (e: MouseEvent) => !box.current?.parentElement?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);

  return (
    <div ref={box} className={up ? 'sched-pop up' : 'sched-pop'} role="dialog" aria-label="Schedule">
      {fields}
      <div className="sched-foot">
        {existing ? (
          <button type="button" className="sched-link danger" onClick={() => onSave(null)}>
            Remove schedule
          </button>
        ) : (
          <button type="button" className="sched-link" onClick={onClose}>
            Cancel
          </button>
        )}
        <button type="button" className="sched-save" onClick={() => onSave(schedule)}>
          {existing ? 'Save' : 'Set schedule'}
        </button>
      </div>
    </div>
  );
}

/** The schedule's controls (how often, day, which week, time) and the schedule they make. */
export function useScheduleFields(initial: Schedule) {
  const today = todayKey();
  const [weeks, setWeeks] = useState(initial.weeks);
  const [day, setDay] = useState(initial.day);
  const [nth, setNth] = useState(initial.nth ?? 1);
  const [at, setAt] = useState(initial.at ?? '');
  // Every few weeks: which of the next few of that weekday is a meeting.
  const [from, setFrom] = useState<string | undefined>(initial.from);

  // The choices for "Starting": the next `weeks` of the chosen weekday, from today.
  const starts = weeks > 1 ? meetingDates({ weeks: 1, day }, today, weeks) : [];
  // The start in step with what was set before, else the first.
  const start = weeks > 1 ? (starts.find((k) => from && meetingDates({ weeks, day, from }, today, 1)[0] === k) ?? starts[0]) : undefined;
  const schedule: Schedule = { weeks, day, ...(weeks === 0 ? { nth } : {}), ...(at ? { at } : {}), ...(start ? { from: start } : {}) };
  const coming = upcomingDates(schedule, 3);

  const fields = (
    <>
      <div className="sched-lab">How often</div>
      <div className="sched-seg">
        {HOW_OFTEN.map(([w, label]) => (
          <button key={w} type="button" className={weeks === w ? 'on' : ''} onClick={() => setWeeks(w)}>
            {label}
          </button>
        ))}
      </div>
      <div className="sched-lab">On</div>
      <div className="sched-days">
        {DAY_KEYS.map(([d, label]) => (
          <button key={d} type="button" className={`${day === d ? 'on' : ''}${d === 0 || d === 6 ? ' we' : ''}`} aria-label={parseDay(meetingDates({ weeks: 1, day: d }, today, 1)[0]).toLocaleDateString('en-GB', { weekday: 'long' })} onClick={() => setDay(d)}>
            {label}
          </button>
        ))}
      </div>
      {weeks === 0 && (
        <>
          <div className="sched-lab">Which one in the month</div>
          <div className="sched-seg five">
            {WHICH.map(([n, label]) => (
              <button key={n} type="button" className={nth === n ? 'on' : ''} onClick={() => setNth(n)}>
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      {weeks > 1 && (
        <>
          <div className="sched-lab">Starting</div>
          <div className="sched-starts">
            {starts.map((k) => (
              <button key={k} type="button" className={k === start ? 'on' : ''} onClick={() => setFrom(k)}>
                {dayLabel(k, true)}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="sched-lab">At</div>
      <div className="sched-time">
        <input type="time" step={300} value={at} onChange={(e) => setAt(e.target.value)} aria-label="Start time" />
        {at ? (
          <button type="button" className="sched-link" onClick={() => setAt('')}>
            No set time
          </button>
        ) : (
          <span className="sched-hint">Optional</span>
        )}
      </div>
      <div className="sched-next">
        Next three: {coming.map((k, i) => (i === 0 ? <b key={k}>{dayLabel(k, true)}</b> : <span key={k}> · {short(k)}</span>))}
      </div>
    </>
  );
  return { schedule, fields };
}
