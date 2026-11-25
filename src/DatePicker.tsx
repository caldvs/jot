import { useEffect, useRef, useState } from 'react';
import { addDays, dayKey, parseDay, todayKey } from './store';

/** With a time too: a day is chosen first, then a time, then Set. */
export type TimedPick = {
  /** The time already set, "2026-11-27T09:00". */
  at?: string;
  onSet: (day: string, time: string) => void;
  /** Shown as "Remove the time" when one is set. */
  onClear?: () => void;
};

const TIMES = ['09:00', '12:00', '15:00', '17:00'];

/**
 * A small glass popover: quick picks, a month grid and Clear. Stays open until you choose or click away.
 * With `timed`, it also asks for a time.
 */
export function DatePicker({ value, onPick, onClose, timed }: { value?: string; onPick?: (day: string | undefined) => void; onClose: () => void; timed?: TimedPick }) {
  const ref = useRef<HTMLDivElement>(null);
  if (timed?.at) value = timed.at.slice(0, 10);
  const [sel, setSel] = useState(value ?? todayKey());
  const [time, setTime] = useState(timed?.at?.slice(11, 16) ?? nextHour());
  const start = value ? parseDay(value) : new Date();
  const [month, setMonth] = useState(new Date(start.getFullYear(), start.getMonth(), 1));
  const today = todayKey();

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // Weeks start on Monday.
  const lead = (month.getDay() + 6) % 7;
  const daysIn = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (string | null)[] = [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length: daysIn }, (_, i) => dayKey(new Date(month.getFullYear(), month.getMonth(), i + 1))),
  ];
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const pick = (d: string | undefined) => {
    if (timed && d) return setSel(d);
    if (timed) timed.onClear?.();
    else onPick?.(d);
    onClose();
  };
  const shown = timed ? sel : value;
  const set = () => {
    if (!/^\d{2}:\d{2}$/.test(time)) return;
    timed!.onSet(sel, time);
    onClose();
  };
  // Next Monday, or a week today if today is Monday.
  const nextWeek = addDays(((8 - new Date().getDay()) % 7) || 7);

  return (
    <div className={timed ? 'datepicker timed' : 'datepicker'} ref={ref} role="dialog" aria-label={timed ? 'Choose a day and time' : 'Choose a date'}>
      <div className="dp-quick">
        <button type="button" onClick={() => pick(today)}>Today</button>
        <button type="button" onClick={() => pick(addDays(1))}>Tomorrow</button>
        <button type="button" onClick={() => pick(nextWeek)}>Next week</button>
      </div>
      <div className="dp-head">
        <button type="button" className="dp-nav" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
        <span>{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span>
        <button type="button" className="dp-nav" onClick={() => shift(1)} aria-label="Next month">›</button>
      </div>
      <div className="dp-grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span key={i} className="dp-dow">{d}</span>
        ))}
        {cells.map((d, i) =>
          d ? (
            <button
              key={d}
              type="button"
              className={['dp-day', d === shown && 'on', d === today && 'today', d < today && 'past'].filter(Boolean).join(' ')}
              onClick={() => pick(d)}
            >
              {Number(d.slice(8))}
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
      {timed && (
        <form
          className="dp-time"
          onSubmit={(e) => {
            e.preventDefault();
            set();
          }}
        >
          <div className="dp-times">
            {TIMES.map((t) => (
              <button key={t} type="button" className={t === time ? 'on' : undefined} onClick={() => setTime(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className="dp-time-row">
            <input type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} required />
            <button type="submit" className="dp-set">
              Set
            </button>
          </div>
        </form>
      )}
      {value && (
        <button type="button" className="dp-clear" onClick={() => pick(undefined)}>
          {timed ? 'Remove the time' : 'Clear date'}
        </button>
      )}
    </div>
  );
}

const two = (n: number) => String(n).padStart(2, '0');
/** The next whole hour, as a starting time. */
const nextHour = () => `${two((new Date().getHours() + 1) % 24)}:00`;
