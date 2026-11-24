import { useEffect, useRef, useState } from 'react';
import { addDays, dayKey, parseDay, todayKey } from './store';

/** A small glass popover: quick picks, a month grid and Clear. Stays open until you choose or click away. */
export function DatePicker({ value, onPick, onClose }: { value?: string; onPick: (day: string | undefined) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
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
    onPick(d);
    onClose();
  };
  // Next Monday, or a week today if today is Monday.
  const nextWeek = addDays(((8 - new Date().getDay()) % 7) || 7);

  return (
    <div className="datepicker" ref={ref} role="dialog" aria-label="Choose a date">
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
              className={['dp-day', d === value && 'on', d === today && 'today', d < today && 'past'].filter(Boolean).join(' ')}
              onClick={() => pick(d)}
            >
              {Number(d.slice(8))}
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
      {value && (
        <button type="button" className="dp-clear" onClick={() => pick(undefined)}>
          Clear date
        </button>
      )}
    </div>
  );
}
