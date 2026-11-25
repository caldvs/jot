/**
 * A to-do's date and time in the list, and its reminder: the date chip (with the time, coloured by how
 * close it is, and a bell when it will notify), the extra When choices (a meeting's next time, a day and
 * time), and "Remind me" (how long before the time).
 */
import { useState } from 'react';
import type { MenuItem } from './ContextMenu';
import * as Icon from './icons';
import { clock, dueAt, meetingsFor, readTime, REMIND_CHOICES, remindOf, stagesFor, DEFAULT_REMIND, urgencyOf, whenFromMeeting, whenLabel, type Meeting } from './reminders';
import { dayKey, dayLabel, todayKey, type Todo } from './store';
import { useRemindersContext, type Reminders } from './useReminders';

/** The date chip: "Fri", or with a time "Fri 17:00", "in 25 min", "Overdue · 11:00". */
export function DueChip({ todo }: { todo: Todo }) {
  const r = useRemindersContext();
  if (!todo.due || todo.done) return null;
  const at = dueAt(todo);
  if (!at || !r) {
    const late = todo.due < todayKey();
    return <span className={late ? 'due red' : 'due'}>{dayLabel(todo.due)}{todo.dueTime ? ` ${todo.dueTime}` : ''}</span>;
  }
  const urgency = urgencyOf(at, r.now);
  const label =
    urgency === 'overdue'
      ? `${todo.due === dayKey(r.now) ? 'Overdue' : dayLabel(todo.due)} · ${clock(at)}`
      : urgency === 'later' || urgency === 'tomorrow'
        ? `${dayLabel(todo.due)} ${clock(at)}`
        : whenLabel(at, r.now);
  const on = remindOf(todo);
  const tip = on
    ? `Notifies:\n${stagesFor(todo)
        .map((s) => `${s.at <= r.now ? '✓' : '○'} ${s.label} (${whenLabel(s.at, r.now)})${s.sound ? ', with sound' : ''}`)
        .join('\n')}${r.enabled ? '' : '\n\nNotifications are off (⌘K › Turn reminder notifications on).'}`
    : 'No reminder';
  return (
    <span className={`due-time ${urgency}`} title={tip}>
      {on && <Icon.Bell width={11} height={11} />}
      {label}
    </span>
  );
}

/** Extra choices for When: the next time of the to-do's meetings, a day and time, removing the time. */
export function whenItems(todo: Todo, r: Reminders, set: (p: Partial<Todo>) => void, pickTime: () => void): MenuItem[] {
  const now = r.now;
  const meetingItem = (m: Meeting): MenuItem => {
    const w = whenFromMeeting(m);
    return {
      label: `Next ${m.title}`,
      hint: whenLabel(m.next!, now, m.timed),
      icon: <Icon.Repeat width={13} height={13} />,
      checked: todo.due === w.due && todo.dueTime === w.dueTime ? true : undefined,
      run: () => set(w),
    };
  };
  const own = meetingsFor(todo, r.meetings, r.people).filter((m) => m.next);
  const others = r.meetings.filter((m) => m.next && !own.includes(m)).sort((a, b) => a.next!.getTime() - b.next!.getTime());
  return [
    ...own.map(meetingItem),
    ...(others.length ? [{ kind: 'sub', label: own.length ? 'Another meeting' : 'Next meeting', icon: <Icon.Repeat width={13} height={13} />, items: others.map(meetingItem) } as MenuItem] : []),
    { label: todo.dueTime ? 'Change day and time…' : 'Pick a day and time…', icon: <Icon.Clock width={13} height={13} />, run: pickTime },
    ...(todo.dueTime ? [{ label: 'Remove the time', run: () => set({ dueTime: undefined }) } as MenuItem] : []),
  ];
}

/** "Remind me": how long before the to-do's time. Without a time, the way to give it one. */
export function remindItems(todo: Todo, r: Reminders, pickTime: () => void): MenuItem[] {
  if (!todo.dueTime || !todo.due)
    return [
      { kind: 'head', label: 'Give it a time to be reminded' },
      { label: 'Pick a day and time…', icon: <Icon.Clock width={13} height={13} />, run: pickTime },
    ];
  const current = todo.remind ?? DEFAULT_REMIND;
  const at = dueAt(todo)!;
  const set = (v: string | undefined) => r.setRemind(todo.id, v);
  const items: MenuItem[] = [
    { kind: 'head', label: `Due ${whenLabel(at, r.now)}` },
    ...REMIND_CHOICES.map(
      (c): MenuItem => ({ label: c.label, hint: c.value === DEFAULT_REMIND ? 'usual' : undefined, checked: current === c.value ? true : undefined, run: () => set(c.value === DEFAULT_REMIND ? undefined : c.value) }),
    ),
    { kind: 'sep' },
    { label: 'No reminder', checked: current === 'off' ? true : undefined, run: () => set('off') },
  ];
  const stages = stagesFor(todo);
  if (stages.length) {
    items.push({ kind: 'sep' }, { kind: 'head', label: 'Notifies' });
    for (const s of stages) items.push({ label: `${s.label}${s.sound ? ' · with sound' : ''}`, hint: whenLabel(s.at, r.now), icon: s.at <= r.now ? '✓' : <Icon.Bell width={12} height={12} />, disabled: true, run: () => {} });
  }
  return items;
}

/** A field at the foot of a menu for a day and time typed out: "fri 5pm", "in 2h", "27/11 9:00". */
export function WhenAt({ r, onSet, onDone }: { r: Reminders; onSet: (p: Partial<Todo>) => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  return (
    <form
      className={bad ? 'ctx-new remind-at bad' : 'ctx-new remind-at'}
      onSubmit={(e) => {
        e.preventDefault();
        const at = readTime(text, r.now);
        if (!at) return setBad(true);
        onSet({ due: dayKey(at), dueTime: clock(at) });
        onDone();
      }}
    >
      <Icon.Clock width={13} height={13} />
      <input
        placeholder="fri 5pm, in 2h, 27/11 9:00"
        value={text}
        aria-invalid={bad}
        title={bad ? 'Try a time like “fri 5pm”, “in 2h” or “27/11 9:00”' : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setBad(false);
        }}
      />
    </form>
  );
}
