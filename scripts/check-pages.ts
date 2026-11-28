// Checks Notes' collections survive the folder and a merge:  npm run check -- pages
import { fromFiles, toFiles } from '../src/format';
import { mergeData } from '../src/merge';
import { restore, trashNote, type Data, type Note } from '../src/store';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

const note = (id: string, title: string, more: Partial<Note> = {}): Note => ({ id, title, body: `About ${title}`, createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000, ...more });
const data: Data = {
  todos: [],
  people: [],
  trash: [],
  collections: [
    { id: 'eng', name: 'Engineering', color: '#007aff', createdAt: 1_700_000_000_000 },
    { id: 'per', name: 'Personal', color: '#34a853', createdAt: 1_700_000_001_000 },
    { id: 'empty', name: 'Design', color: '#af52de', createdAt: 1_700_000_002_000 },
  ],
  notes: [note('a', 'Git shortcuts', { collection: 'eng' }), note('b', 'Lisbon ideas', { collection: 'per' }), note('c', 'Chat about requirements'), note('d', 'Book notes', { collection: '_top' })],
};

const files = toFiles(data);
const paths = [...files.keys()].filter((p) => /^(notes|pages)\//.test(p)).sort();
eq('where the files go', paths, [
  'notes/Chat about requirements.md',
  'pages/Book notes.md',
  'pages/Design/_collection.md',
  'pages/Engineering/Git shortcuts.md',
  'pages/Engineering/_collection.md',
  'pages/Personal/Lisbon ideas.md',
  'pages/Personal/_collection.md',
]);
const back = fromFiles(files);
eq('collections read back', back.collections?.map((c) => `${c.id}:${c.name}:${c.color}`), ['eng:Engineering:#007aff', 'per:Personal:#34a853', 'empty:Design:#af52de']);
eq('notes keep their collection', back.notes.map((n) => `${n.title}:${n.collection ?? '-'}`).sort(), ['Book notes:_top', 'Chat about requirements:-', 'Git shortcuts:eng', 'Lisbon ideas:per']);
eq('a note in no folder stays in Notes', back.notes.find((n) => n.id === 'd')?.collection, '_top');
eq('round trip is stable', [...toFiles(back)].sort().join('\n'), [...files].sort().join('\n'));

// A folder made by hand, with no _collection.md.
const hand = fromFiles(new Map([['pages/Recipes/Sourdough.md', '# Sourdough\n\nFlour, water, salt.\n']]));
eq('a hand-made folder is a collection', hand.collections?.map((c) => `${c.id}:${c.name}`), ['dir-Recipes:Recipes']);
eq('…with its note in it', hand.notes.map((n) => `${n.title}:${n.collection}`), ['Sourdough:dir-Recipes']);
eq('…and the same id next time', fromFiles(new Map([['pages/Recipes/Sourdough.md', '# Sourdough\n']])).collections?.[0].id, 'dir-Recipes');

// Renaming a collection moves its folder.
const renamed = toFiles({ ...data, collections: data.collections!.map((c) => (c.id === 'eng' ? { ...c, name: 'Work' } : c)) });
eq('a renamed collection is a new folder', [...renamed.keys()].filter((p) => p.startsWith('pages/Work/')).sort(), ['pages/Work/Git shortcuts.md', 'pages/Work/_collection.md']);

// Two apps: one adds a collection, the other moves a note into Personal.
const mine = { ...back, collections: [...back.collections!, { id: 'new', name: 'Recipes', color: '#ff9500', createdAt: 5 }] };
const theirs = { ...back, notes: back.notes.map((n) => (n.id === 'c' ? { ...n, collection: 'per' } : n)) };
const merged = mergeData(back, mine, theirs);
eq('merge keeps both', [merged.collections?.length, merged.notes.find((n) => n.id === 'c')?.collection], [4, 'per']);

// A note restored after its collection was deleted lands back in Meetings.
const trashed = trashNote(data, 'b');
const gone = { ...trashed, collections: trashed.collections!.filter((c) => c.id !== 'per') };
eq('restored without its collection', restore(gone, 'b').notes.find((n) => n.id === 'b')?.collection, undefined);
eq('restored with its collection', restore(trashed, 'b').notes.find((n) => n.id === 'b')?.collection, 'per');

// Folders inside folders.
const nested: Data = {
  todos: [],
  people: [],
  trash: [],
  collections: [
    { id: 'home', name: 'Home', color: '#ff9500', createdAt: 1 },
    { id: 'house', name: 'House', color: '#ff9500', createdAt: 2, parent: 'home' },
    { id: 'reno', name: 'Renovation', color: '#ff9500', createdAt: 3, parent: 'house' },
    { id: 'empty', name: 'Garden', color: '#ff9500', createdAt: 4, parent: 'house' },
  ],
  notes: [note('q', 'Boiler quotes', { collection: 'reno', body: '![](attachments/quote.png)' }), note('m', 'Meter readings', { collection: 'house' })],
};
const nf = toFiles(nested);
eq('nested folders on disk', [...nf.keys()].filter((p) => p.startsWith('pages/')).sort(), [
  'pages/Home/House/Garden/_collection.md',
  'pages/Home/House/Meter readings.md',
  'pages/Home/House/Renovation/Boiler quotes.md',
  'pages/Home/House/Renovation/_collection.md',
  'pages/Home/House/_collection.md',
  'pages/Home/_collection.md',
]);
eq('a picture link climbs out of every folder', nf.get('pages/Home/House/Renovation/Boiler quotes.md')?.includes('](../../../../attachments/quote.png)'), true);
eq('only the top folder has a colour', [nf.get('pages/Home/_collection.md')?.includes('color:'), nf.get('pages/Home/House/_collection.md')?.includes('color:')], [true, false]);
const nb = fromFiles(nf);
eq('nested folders read back', nb.collections?.map((c) => `${c.id}<${c.parent ?? '-'}:${c.color}`).sort(), ['empty<house:#ff9500', 'home<-:#ff9500', 'house<home:#ff9500', 'reno<house:#ff9500']);
eq('notes land in their folder', nb.notes.map((n) => `${n.title}:${n.collection}`).sort(), ['Boiler quotes:reno', 'Meter readings:house']);
eq('…with the picture link as Jot keeps it', nb.notes.find((n) => n.id === 'q')?.body, '![](attachments/quote.png)');
eq('nested round trip is stable', [...toFiles(nb)].sort().join('\n'), [...nf].sort().join('\n'));
const byHand = fromFiles(new Map([['pages/Work/Interviews/Questions.md', '# Questions\n']]));
eq('hand-made folders inside folders', byHand.collections?.map((c) => `${c.id}<${c.parent ?? '-'}`).sort(), ['dir-Work/Interviews<dir-Work', 'dir-Work<-']);
const loop = toFiles({ ...nested, collections: [{ id: 'x', name: 'X', color: '#000', createdAt: 1, parent: 'y' }, { id: 'y', name: 'Y', color: '#000', createdAt: 2, parent: 'x' }], notes: [] });
eq('folders inside each other are still written', [...loop.keys()].filter((p) => p.startsWith('pages/')).length, 2);

// Files made elsewhere (Obsidian): a name that isn't the title, or no "# Title" line, is kept until the note's renamed.
const obsidian = new Map([
  ['pages/Career/2025-04-10.md', '---\nid: d1\ncreated: 2025-04-10T09:00:00\nupdated: 2025-04-10T09:00:00\ntags: [ebay]\n---\n# 2025-04-10 - Upgrade by UaaS\n\nShipped it.\n'],
  ['pages/Career/Tyre pressures.md', '---\nid: d2\ncreated: 2025-04-10T09:00:00\nupdated: 2025-04-10T09:00:00\n---\nFront 33, back 30.\n'],
]);
const ob = fromFiles(obsidian);
eq('a file Jot didn’t name keeps its name and has no heading added', [...toFiles(ob)].filter(([p]) => p.startsWith('pages/Career/') && !p.endsWith('_collection.md')), [...obsidian]);
const obRenamed = toFiles({ ...ob, notes: ob.notes.map((n) => (n.id === 'd2' ? { ...n, title: 'Tyres' } : n)) });
eq('…until it’s renamed: then it’s named after its title, with the heading', obRenamed.get('pages/Career/Tyres.md')?.split('---\n')[2], '# Tyres\n\nFront 33, back 30.\n');

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
