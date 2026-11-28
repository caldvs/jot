/** Where you can go in a space: the ⌘1–5 places, and whether a view is one the space shows. */
import { inNotes } from './folders';
import type { View } from './App';
import { shows, type Data, type Space } from './store';

/** The places ⌘1–5 go to, in sidebar order: Today, To-Dos, Meetings, What I Did, then People (those the space shows). */
export const placesIn = (s: Space | undefined): View[] =>
  [
    { kind: 'today' } as View,
    { kind: 'todos', scope: { kind: 'all' } } as View,
    ...(shows(s, 'meetings') ? [{ kind: 'notes' } as View] : []),
    ...(shows(s, 'done') ? [{ kind: 'done' } as View] : []),
    ...(shows(s, 'people') ? [{ kind: 'people' } as View] : []),
  ];
/** Can this space show that view? (A hidden part, or a collection that's gone, can't.) */
export const viewable = (v: View, d: Data): boolean =>
  v.kind === 'notes' ? shows(d.space, 'meetings') || !!v.tag
  : v.kind === 'done' ? shows(d.space, 'done')
  : v.kind === 'people' ? shows(d.space, 'people')
  : v.kind === 'templates' ? shows(d.space, 'templates')
  : v.kind === 'todos' && v.scope.kind === 'logbook' ? shows(d.space, 'logbook')
  : v.kind === 'pages' ? inNotes(d.collections ?? [], v.collection)
  : true;
export const HOME: View = { kind: 'todos', scope: { kind: 'all' } };
/** A place's ⌘ key in this space ("⌘3"), if it has one. */
export const placeKey = (s: Space | undefined, v: View) => {
  const i = placesIn(s).findIndex((p) => JSON.stringify(p) === JSON.stringify(v));
  return i >= 0 ? `⌘${i + 1}` : undefined;
};
