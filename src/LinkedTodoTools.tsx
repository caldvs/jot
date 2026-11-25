/**
 * A meeting's actions are checklist lines in its notes (see actions.ts). In the editor each one shows as the to-do it
 * is: its date at the end of the line, and on hover the to-do's date, reminder and "Show in To-Dos" buttons. This
 * gives the editor what those need, and draws the date picker and reminder menu they open.
 */
import { useCallback, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { relink } from './actions';
import { ContextMenu } from './ContextMenu';
import { DatePicker } from './DatePicker';
import type { LinkedTodos } from './MarkdownEditor';
import { remindItems, WhenAt } from './Remind';
import { remindOf } from './reminders';
import { dayLabel, todayKey, type Data, type Todo } from './store';
import { useRemindersContext } from './useReminders';

type Open = { id: string; kind: 'date' | 'remind' | 'time'; at: DOMRect };

export function useLinkedTodos(data: Data, setData: Dispatch<SetStateAction<Data>>, entryId: string) {
  const [open, setOpen] = useState<Open | null>(null);
  const reminders = useRemindersContext();
  const close = useCallback(() => setOpen(null), []);

  const todos = useMemo<LinkedTodos>(() => {
    const byId = new Map(data.todos.map((t) => [t.id, t]));
    return {
      get: (id) => {
        const t = byId.get(id);
        if (!t) return undefined;
        const dated = !!t.due && !t.done;
        return {
          done: t.done,
          ...(dated ? { label: `${dayLabel(t.due!)}${t.dueTime ? ` ${t.dueTime}` : ''}`, late: t.due! < todayKey(), remind: !!remindOf(t) } : {}),
        };
      },
      tool: (id, kind, at) => {
        if (kind === 'open') window.dispatchEvent(new CustomEvent('jot:show-todo', { detail: id }));
        else setOpen((o) => (o?.id === id && o.kind === kind ? null : { id, kind, at }));
      },
      relink: () => setData((d) => relink(d, entryId)),
    };
  }, [data.todos, entryId, setData]);

  const todo = open && data.todos.find((t) => t.id === open.id);
  const set = (p: Partial<Todo>) => open && setData((d) => ({ ...d, todos: d.todos.map((t) => (t.id === open.id ? { ...t, ...p } : t)) }));

  let popup = null;
  if (open && todo) {
    const { at } = open;
    // The pickers hang from the button's right edge, as they do from a to-do row.
    // In the page itself: the pane's blur would otherwise make "fixed" mean fixed to the pane.
    const anchored = (picker: ReactNode) => createPortal(<div style={{ position: 'fixed', left: at.right, top: at.top, width: 0, height: at.height, zIndex: 40 }}>{picker}</div>, document.body);
    if (open.kind === 'date')
      popup = anchored(<DatePicker value={todo.due} onPick={(d) => (set(d ? { due: d } : { due: undefined, dueTime: undefined }), close())} onClose={close} />);
    else if (open.kind === 'time')
      popup = anchored(
        <DatePicker
          timed={{
            at: todo.due && todo.dueTime ? `${todo.due}T${todo.dueTime}` : undefined,
            onSet: (day, time) => set({ due: day, dueTime: time }),
            onClear: todo.dueTime ? () => set({ dueTime: undefined }) : undefined,
          }}
          onClose={close}
        />,
      );
    else if (reminders)
      popup = (
        <ContextMenu
          at={{ x: at.left, y: at.bottom + 4 }}
          items={remindItems(todo, reminders, () => setOpen({ ...open, kind: 'time' }))}
          onClose={close}
          footer={todo.dueTime ? undefined : <WhenAt r={reminders} onSet={set} onDone={close} />}
        />
      );
  }
  return { todos, popup };
}
