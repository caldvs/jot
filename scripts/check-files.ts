// Checks links to files on this Mac in notes (fileLinks.ts), without touching the disk:  npm run check -- files
import { filePath, fileKind, fileLinks, isFileAddress, linkTo, noteDir, normalise } from '../src/fileLinks';
import { fromFiles, toFiles } from '../src/format';
import { TOP } from '../src/folders';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

// What counts as a file.
eq('a PDF beside the note', isFileAddress('offer.pdf'), true);
eq('from the home folder', isFileAddress('~/Documents/offer.pdf'), true);
eq('a full path', isFileAddress('/Volumes/Drive/plan.key'), true);
eq('file://', isFileAddress('file:///Users/me/a%20b.pdf'), true);
eq('a folder up and out', isFileAddress('../../../Finance/Banking'), true);
eq('in angle brackets', isFileAddress('<../My files/offer.docx>'), true);
eq('not a web address', isFileAddress('https://example.com/offer.pdf'), false);
eq('not mail', isFileAddress('mailto:sam@example.com'), false);
eq('not another note', isFileAddress('../ideas/Plan.md'), false);
eq('not a place in the note', isFileAddress('#heading'), false);
eq('not an app', isFileAddress('Calculator.app'), false);
eq('not a script', isFileAddress('../tools/run.command'), false);

// Finding them in text: spaces inside <>, never a picture, never escaped.
const text = [
  '    [solicitor-details.pdf](<../../../../Property/155 One Vesta Street/files for target/solicitor-details.pdf>)',
  'See [the plan](~/Documents/plan.docx) and [Jot](https://jot.app).',
  '![](attachments/photo.png) \\[not](a.pdf)',
].join('\n');
eq(
  'file links in text',
  fileLinks(text).map((l) => [l.name, l.address, text.slice(l.from, l.to).startsWith('[')]),
  [
    ['solicitor-details.pdf', '../../../../Property/155 One Vesta Street/files for target/solicitor-details.pdf', true],
    ['the plan', '~/Documents/plan.docx', true],
  ],
);

// The path to ask the folder for.
const dir = 'pages/Property/homeowner stuff';
eq('relative to the note, out of the Jot folder', filePath('../../../../Property/files for target/a.pdf', dir), '../Property/files for target/a.pdf');
eq('beside the note', filePath('a.pdf', dir), 'pages/Property/homeowner stuff/a.pdf');
eq('attachments/ is from the Jot folder', filePath('attachments/a.pdf', dir), 'attachments/a.pdf');
eq('home folder kept', filePath('<~/Documents/./x/../a b.pdf>', dir), '~/Documents/a b.pdf');
eq('file:// decoded', filePath('file:///Users/me/My%20files/a.pdf', dir), '/Users/me/My files/a.pdf');
eq('percent-escaped relative', filePath('../My%20files/a.pdf', 'notes'), 'My files/a.pdf');
eq('normalise keeps leading ..', normalise('a/../../b/./c'), '../b/c');

// Writing a link.
eq('in the home folder: ~/ in brackets', linkTo('/Users/me/Documents/My files/a.pdf', '/Users/me'), '[a.pdf](<~/Documents/My files/a.pdf>)');
eq('no spaces: no brackets', linkTo('/Users/me/a.pdf', '/Users/me/'), '[a.pdf](~/a.pdf)');
eq('outside home: the full path', linkTo('/Volumes/Drive/a.pdf', '/Users/me'), '[a.pdf](/Volumes/Drive/a.pdf)');
eq('brackets in a name escaped', linkTo('attachments/x.pdf', '', 'Offer [final].pdf'), '[Offer \\[final\\].pdf](attachments/x.pdf)');

eq('kinds', ['a.PDF', 'b.docx', 'c.numbers', 'd.key', 'Banking', 'e.bin'].map(fileKind), ['pdf', 'doc', 'sheet', 'slides', 'folder', 'file']);

// A note's folder.
const cols = [
  { id: 'p', name: 'Property', color: '#000', createdAt: 1 },
  { id: 'h', name: 'homeowner stuff', color: '#000', createdAt: 2, parent: 'p' },
];
eq('a note in a folder in a folder', noteDir({ title: 'x', collection: 'h' }, cols), 'pages/Property/homeowner stuff');
eq('a note in no folder', noteDir({ title: 'x', collection: TOP }, cols), 'pages');
eq('a meeting', noteDir({ title: 'x' }, cols), 'notes');
eq('a recurring note', noteDir({ title: '1:1 with Sam', entries: [] }, cols), 'recurring/1-1 with Sam');

// Files Jot keeps: a dropped PDF's link follows the note's depth in the file, and comes back the same.
const body = 'Offer:\n\n[offer final.pdf](<attachments/offer final.pdf>)\n\n[elsewhere](<../../../Property/a.pdf>)';
const data = { todos: [], notes: [{ id: 'n1', title: 'Deeds', body, createdAt: 1, updatedAt: 1, collection: 'h' }], people: [], trash: [], collections: cols };
const files = toFiles(data as never);
const file = [...files].find(([p]) => p.endsWith('Deeds.md'))!;
eq('attachment link in the file is relative to it', /\]\(<([^>]+)>\)/.exec(file[1])![1], '../../../attachments/offer final.pdf');
eq('other file links are left as written', file[1].includes('[elsewhere](<../../../Property/a.pdf>)'), true);
eq('and read back as they were', fromFiles(files).notes[0].body, body);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
