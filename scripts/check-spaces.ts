// Checks a folder's space settings (.jot/space.json) survive the folder and a merge:  npm run check -- spaces
import { fromFiles, readSpace, toFiles } from '../src/format';
import { mergeData } from '../src/merge';
import { shows, spaceLook, type Data } from '../src/store';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

const plain: Data = { todos: [], notes: [], people: [], trash: [] };
const personal: Data = { ...plain, space: { color: '#ff9500', icon: 'home', hide: ['meetings', 'people', 'done'] } };

eq('no space: no file', toFiles(plain).has('.jot/space.json'), false);
eq('no space: none read back', fromFiles(toFiles(plain)).space, undefined);
eq('kept in .jot/space.json', fromFiles(toFiles(personal)).space, personal.space);
eq('junk is dropped', readSpace('{"name":"X","color":"red","icon":"rocket","hide":["people","nonsense"],"extra":1}'), { hide: ['people'] });
eq('meetings as a page: kept', fromFiles(toFiles({ ...plain, space: { meetingsPage: true } })).space, { meetingsPage: true });
eq('meetings as a page: only true counts', readSpace('{"meetingsPage":"yes"}'), {});
eq('broken file ignored', readSpace('{not json'), undefined);
eq('shows what is not hidden', [shows(personal.space, 'logbook'), shows(personal.space, 'people'), shows(undefined, 'meetings')], [true, false, true]);
eq('a space is named after its folder', [spaceLook(undefined, '/Users/me/Documents/Jot Work').name, spaceLook(personal.space, '/Users/me/Documents/notes-personal').name], ['Jot Work', 'notes-personal']);
eq('an old name in the file is ignored', readSpace('{"name":"dev-folder","icon":"home"}'), { icon: 'home' });
const reiconed = { ...personal, space: { ...personal.space, icon: 'star' as const } };
const recoloured = { ...personal, space: { ...personal.space, color: '#34a853' } };
eq('merge: one side changed it', mergeData(personal, reiconed, personal).space?.icon, 'star');
eq('merge: both changed it, mine wins', mergeData(personal, reiconed, recoloured).space, reiconed.space);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
