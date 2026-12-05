// Checks pictures in notes brought in from Notion and Obsidian end up linked from attachments/:  npm run check -- pictures
import { bringInPictures, outsidePictures } from '../src/bringInPictures';
import { fromFiles, toFiles, type Files } from '../src/format';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

const page = (title: string, body: string) => `---\nid: ${title.toLowerCase().replace(/\W+/g, '')}\ncreated: 2024-11-04T11:13:00\nupdated: 2024-11-04T11:13:00\n---\n# ${title}\n\n${body}\n`;
const files: Files = new Map([
  ['pages/Vehicle/_collection.md', '---\nid: dir-Vehicle\ncreated: 2024-11-04T11:13:00\n---\n# Vehicle\n'],
  // A Notion export: a path from the page, out of the Jot folder, with spaces in angle brackets.
  ['pages/Vehicle/Car photos.md', page('Car photos', 'At the dealer:\n\n![Untitled](<../../../Vehicle/Purchase/Photo - Car at Dealer.png>)\n\nAnd %20-encoded:\n\n![VIN](../../../Vehicle/Registration/Photo%20-%20VIN%20Plate.png)')],
  // Obsidian embeds by name, and one that's nowhere to be found.
  ['pages/Vehicle/Tyres.md', page('Tyres', '![[Tyre Pressures.jpeg]]\n\n![[Gone.png|300]]\n\n![[Monzo export.csv]]')],
  // A Notion file block, folders deep: "File: [name](<path>)", climbing out of the Jot folder and back down.
  ['pages/Career/cinch/Threat epic.md', page('Threat epic', 'Before.\n\nFile: [Screenshot_2024-01-26_at_14.40.29.png](<../../../../Career/cinch/Threat epic/Screenshot_2024-01-26_at_14.40.29.png>)\n\nFile: [spec.pdf](<../../../../Career/cinch/Threat epic/spec.pdf>)')],
  // Already Jot's own, a web picture, and one in a code block: all left alone.
  ['pages/Vehicle/Mine.md', page('Mine', '![](../../attachments/mine-20261123-222358.png)\n\n![](https://example.com/x.png)\n\n```\n![[Not me.png]]\n```')],
]);

eq('what is wanted', outsidePictures(files), [
  { from: '../Vehicle/Purchase/Photo - Car at Dealer.png', to: 'attachments/car-photos-photo-car-at-dealer.png' },
  { from: '../Vehicle/Registration/Photo - VIN Plate.png', to: 'attachments/car-photos-photo-vin-plate.png' },
  { from: 'name:Tyre Pressures.jpeg', to: 'attachments/tyres-tyre-pressures.jpeg' },
  { from: 'name:Gone.png', to: 'attachments/tyres-gone.png' },
  { from: '../Career/cinch/Threat epic/Screenshot_2024-01-26_at_14.40.29.png', to: 'attachments/threat-epic-screenshot-2024-01-26-at-14-40-29.png' },
]);

(async () => {
  const asked: [string, string][][] = [];
  // Stands in for the folder: copies all but Gone.png, and the VIN plate's name is taken by another picture.
  const bring = async (items: [string, string][]) => (asked.push(items), items.map(([from, to]) => (from.includes('Gone') ? null : to.includes('vin') ? to.replace('.png', '-2.png') : to)));
  const changes = await bringInPictures(files, bring);
  for (const [p, t] of changes) files.set(p, t);
  eq('notes rewritten', changes.map(([p]) => p).sort(), ['pages/Career/cinch/Threat epic.md', 'pages/Vehicle/Car photos.md', 'pages/Vehicle/Tyres.md']);
  eq('a Notion file block that is a picture becomes the picture; a PDF stays a link', files.get('pages/Career/cinch/Threat epic.md')!.split('\n\n').slice(1), [
    'Before.',
    '![Screenshot_2024-01-26_at_14.40.29.png](../../../attachments/threat-epic-screenshot-2024-01-26-at-14-40-29.png)',
    'File: [spec.pdf](<../../../../Career/cinch/Threat epic/spec.pdf>)\n',
  ]);
  eq('Notion links point at attachments/, relative to the file', /At the dealer:\n\n(.*)\n\nAnd %20-encoded:\n\n(.*)\n/.exec(files.get('pages/Vehicle/Car photos.md')!)?.slice(1), [
    '![Untitled](../../attachments/car-photos-photo-car-at-dealer.png)',
    '![VIN](../../attachments/car-photos-photo-vin-plate-2.png)',
  ]);
  eq('Obsidian embed found; missing one and a non-picture kept', files.get('pages/Vehicle/Tyres.md')!.split('\n\n').slice(1), ['![](../../attachments/tyres-tyre-pressures.jpeg)', '![[Gone.png|300]]', '![[Monzo export.csv]]\n']);

  // In Jot's data the links are from the folder, which is what the editor draws as a picture; and they save back.
  const data = fromFiles(files);
  const body = (t: string) => data.notes.find((n) => n.title === t)?.body;
  eq('in the data', body('Tyres')?.split('\n')[0], '![](attachments/tyres-tyre-pressures.jpeg)');
  const again = toFiles(data);
  eq('round trip', ['Car photos', 'Tyres', 'Mine'].map((t) => again.get(`pages/Vehicle/${t}.md`) === files.get(`pages/Vehicle/${t}.md`)), [true, true, true]);

  // Next time: only the missing picture is still outside, and it isn't looked for again this session.
  eq('nothing new wanted', outsidePictures(files).map((w) => w.from), ['name:Gone.png']);
  eq('missing one not asked for again', (await bringInPictures(files, bring), asked.length), 1);

  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nall ok');
})();
