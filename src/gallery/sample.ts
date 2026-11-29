/**
 * Made-up data for the component gallery (gallery.html): a week of to-dos, meetings, a 1:1, folders of notes, people and
 * a Trash, with dates around today so Today, due chips and What I Did have something to show. Each story gets its own
 * copy, so changing one never touches another, the app, or the files in the Jot folder.
 */
import { TOP } from '../folders';
import { addDays, todayKey, type Data } from '../store';

const now = Date.now();
const hours = (h: number) => now - h * 3_600_000;
const days = (d: number) => now - d * 86_400_000;

export function sampleData(): Data {
  return {
    people: [
      { id: 'p1', name: 'Sam Rivera', handle: 'sam', createdAt: days(40), details: 'Engineering manager, Platform.' },
      { id: 'p2', name: 'Maya Okafor', handle: 'maya', createdAt: days(30), details: 'Product designer.' },
      { id: 'p3', name: 'Pete Lindqvist', handle: 'pete', createdAt: days(20) },
      { id: 'p4', name: 'Anna Chen', handle: 'anna', createdAt: days(10), details: 'Design lead.' },
    ],
    todos: [
      { id: 't1', title: 'Reply to @anna about the kickoff #work !!', done: false, due: todayKey(), dueTime: '16:00', createdAt: days(2) },
      { id: 't2', title: 'Review the search revamp PR #platform', done: false, startedAt: hours(3), due: todayKey(), createdAt: days(1) },
      { id: 't3', title: 'Book the team offsite', done: false, due: addDays(3), createdAt: days(4) },
      { id: 't4', title: 'Send the Q3 report to finance !', done: false, due: addDays(-1), createdAt: days(5) },
      { id: 't5', title: 'Read https://example.com/design-notes before Thursday', done: false, createdAt: days(1) },
      { id: 't6', title: 'Draft hiring plan with @sam #platform', done: true, doneAt: hours(5), createdAt: days(6) },
      { id: 't7', title: 'Pick up dry cleaning', done: true, doneAt: days(1), createdAt: days(3) },
      { id: 't8', title: 'Ship the onboarding flow #work', done: true, doneAt: days(2), createdAt: days(9) },
    ],
    collections: [
      { id: 'c-work', name: 'Work', color: '#007aff', createdAt: days(60) },
      { id: 'c-proj', name: 'Projects', color: '#007aff', createdAt: days(59), parent: 'c-work' },
      { id: 'c-personal', name: 'Personal', color: '#34a853', createdAt: days(58) },
      { id: 'c-travel', name: 'Travel', color: '#34a853', createdAt: days(57), parent: 'c-personal' },
    ],
    notes: [
      {
        id: 'n-search',
        title: 'Search revamp',
        body: 'Replace the keyword search with one that ranks by recency and matches across notes, to-dos and meetings. Owner is @sam.\n\n## Decisions\n\n- Index on the device, not a server\n- Reuse the tokenizer from the sync rewrite\n\n## Open questions\n\n- [ ] How do we rank people?\n- [x] Do we keep ⌘F?\n\n#platform',
        createdAt: days(24),
        updatedAt: hours(2),
        collection: 'c-proj',
      },
      { id: 'n-limits', title: 'API rate limits', body: '| Endpoint | Limit |\n| --- | --- |\n| /search | 30/min |\n| /notes | 120/min |', createdAt: days(20), updatedAt: days(3), collection: 'c-proj' },
      { id: 'n-weekly', title: 'Weekly planning', body: 'Focus: ship the onboarding flow.\nRisks: design review slipping to Friday.', createdAt: days(6), updatedAt: days(5), collection: 'c-work' },
      { id: 'n-lisbon', title: 'Lisbon ideas', body: '- Tram 28 early\n- Time Out Market\n- Day trip to Sintra', createdAt: days(14), updatedAt: days(14), collection: 'c-travel' },
      { id: 'n-books', title: 'Book notes', body: 'Reading list for the quarter.', createdAt: days(3), updatedAt: days(3), collection: TOP },
      {
        id: 'n-review',
        title: 'Design review with Anna',
        body: 'Walked through the new note page with @anna.\n\n- [ ] Tighten the tree spacing #work\n- [ ] Try a wider column\n\nOutcome: ship it behind a flag.',
        createdAt: hours(26),
        updatedAt: hours(25),
        people: ['anna', 'maya'],
      },
      {
        id: 'n-1to1',
        title: '1:1 with Sam',
        body: '',
        createdAt: days(30),
        updatedAt: days(2),
        actionTag: '1-1-with-sam',
        people: ['sam'],
        repeats: `every 1 weeks on ${['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()]} at 10:00 from ${addDays(-28)}`,
        entries: [
          { id: 'e2', date: addDays(-7), body: 'Talked about the hiring plan.\n\n- [ ] Share the draft with @sam #1-1-with-sam', createdAt: days(7) },
          { id: 'e1', date: addDays(-14), body: 'Goals for the quarter. Sam wants the search revamp out by December.', createdAt: days(14) },
        ],
      },
    ],
    // Saved into the last 1:1 (e2): a scratch pad, a whiteboard with no name (shown by its first text) and a named one.
    scratches: [{ id: 'sc1', for: 'e2', text: 'Hiring plan\n- two seniors in Q1\n- one designer', createdAt: days(7), updatedAt: days(7) }],
    boards: [
      { id: 'b1', for: 'e2', title: '', createdAt: days(7), updatedAt: days(7), scene: scene([text('Team shape', 0, 0), box(0, 50, 140, 70), box(180, 50, 140, 70), arrow(145, 85, 30)]) },
      { id: 'b2', for: 'e2', title: 'Interview loop', createdAt: days(7), updatedAt: days(7), scene: scene([ellipse(0, 0, 120, 70), arrow(125, 35, 50), box(180, 0, 120, 70), arrow(305, 35, 50), box(360, 0, 120, 70)]) },
    ],
    trash: [
      { deletedAt: hours(4), kind: 'todo', item: { id: 'x1', title: 'Old reminder to call the bank', done: false, createdAt: days(12) } },
      { deletedAt: days(1), kind: 'note', item: { id: 'x2', title: 'Scratch notes', body: 'Nothing worth keeping.', createdAt: days(8), updatedAt: days(8) } },
    ],
  };
}

// Enough of Excalidraw's own JSON to draw a sample whiteboard.
const base = { angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], seed: 1, version: 1, versionNonce: 1, isDeleted: false };
let n = 0;
const el = (type: string, x: number, y: number, width: number, height: number, more = {}) => ({ id: `s${n++}`, type, x, y, width, height, ...base, ...more });
const box = (x: number, y: number, w: number, h: number) => el('rectangle', x, y, w, h);
const ellipse = (x: number, y: number, w: number, h: number) => el('ellipse', x, y, w, h);
const arrow = (x: number, y: number, dx: number) => el('arrow', x, y, dx, 0, { points: [[0, 0], [dx, 0]], endArrowhead: 'arrow' });
const text = (t: string, x: number, y: number) => el('text', x, y, t.length * 13, 30, { text: t, originalText: t, fontSize: 24, fontFamily: 5, lineHeight: 1.25 });
const scene = (elements: object[]) => JSON.stringify({ type: 'excalidraw', version: 2, source: 'jot', elements, appState: { viewBackgroundColor: '#ffffff' }, files: {} });
