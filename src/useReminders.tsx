/**
 * Keeps reminders going: works out the notifications due over the next day and a half and hands them to
 * the Mac app, which shows them on time even while the window is hidden (src-tauri/src/alerts.rs).
 * In a browser (npm run dev) they're shown with the browser's notifications instead, while the tab is open.
 * Also sets the Dock badge to the number of open to-dos whose time has passed. Turning notifications off (⌘K, or
 * the switch in a space's settings) stops both; it's for this Mac, in every space.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { alertsFor, meetingsOf, overdueCount, type Alert, type Meeting } from './reminders';
import type { Data, Person } from './store';

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
const invoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__?.invoke;

export type Reminders = {
  /** The current time, ticking every half minute, so chips change colour as their moment nears. */
  now: Date;
  meetings: Meeting[];
  people: Person[];
  setRemind: (todoId: string, remind: string | undefined) => void;
  /** Whether Jot notifies at all: reminders and the Dock badge (reminders still show on to-dos when off). */
  enabled: boolean;
  setEnabled: (on: boolean) => void;
  test: () => void;
};

const Ctx = createContext<Reminders | null>(null);
export const RemindersProvider = Ctx.Provider;
/** Null outside the main window (the quick capture box has none). */
export const useRemindersContext = () => useContext(Ctx);

const KEY = 'jot.notify';

function showInBrowser(a: Pick<Alert, 'title' | 'body'>) {
  if (typeof Notification === 'undefined') return;
  const show = () => new Notification(a.title, { body: a.body });
  if (Notification.permission === 'granted') show();
  else if (Notification.permission !== 'denied') void Notification.requestPermission().then((p) => p === 'granted' && show());
}

export function useReminders(data: Data, setData: Dispatch<SetStateAction<Data>>): Reminders {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(tick, 30_000);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', tick);
    };
  }, []);

  const [enabled, setEnabledState] = useState(() => localStorage.getItem(KEY) !== 'off');
  const setEnabled = (on: boolean) => {
    localStorage.setItem(KEY, on ? 'on' : 'off');
    setEnabledState(on);
  };

  const meetings = useMemo(() => meetingsOf(data.notes, now), [data.notes, now]);
  const alerts = useMemo(() => (enabled ? alertsFor(data.todos, meetings, now) : []), [enabled, data.todos, meetings, now]);
  const json = JSON.stringify(alerts);

  // Hand the list over only when it has changed.
  const sent = useRef('');
  useEffect(() => {
    if (!invoke || json === sent.current) return;
    sent.current = json;
    invoke('schedule_alerts', { alerts }).catch((e) => console.error('Could not schedule reminders', e));
  }, [json, alerts]);

  // In a browser: a timer for each, shown once.
  const shown = useRef(new Set<string>());
  useEffect(() => {
    if (invoke) return;
    const timers = alerts
      .filter((a) => !shown.current.has(a.key))
      .map((a) =>
        setTimeout(() => {
          shown.current.add(a.key);
          showInBrowser(a);
        }, Math.max(0, a.at - Date.now())),
      );
    return () => timers.forEach(clearTimeout);
  }, [json]); // eslint-disable-line react-hooks/exhaustive-deps

  const badge = enabled ? overdueCount(data, now) : 0;
  useEffect(() => {
    if (!invoke) return;
    invoke('plugin:window|set_badge_count', { label: 'main', value: badge || null }).catch(() => {});
  }, [badge]);

  return {
    now,
    meetings,
    people: data.people,
    setRemind: (id, remind) => setData((d) => ({ ...d, todos: d.todos.map((t) => (t.id === id ? { ...t, remind } : t)) })),
    enabled,
    setEnabled,
    test: () => {
      const a = { title: 'Jot reminders are on', body: 'This is how a reminder will look.' };
      if (invoke) invoke('test_alert', a).catch((e) => console.error('Could not send a notification', e));
      else showInBrowser(a);
    },
  };
}
