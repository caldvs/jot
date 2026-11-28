// The notes and the outcome come apart and back together unchanged, so the editor never loses what's just typed.
import { joinOutcome, splitOutcome } from '../src/outcome';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};
const round = (main: string) => splitOutcome(joinOutcome(main, 'Shipped it')).main;

eq('a new bullet keeps its space', round('AI\n- one\n- '), 'AI\n- one\n- ');
eq('a new empty line stays', round('AI\n- one\n'), 'AI\n- one\n');
eq('plain notes come back the same', round('AI\n- one'), 'AI\n- one');
eq('no notes, just an outcome', splitOutcome(joinOutcome('', 'Shipped it')), { main: '', outcome: 'Shipped it' });
eq('the file: one blank line before the heading', joinOutcome('AI', ' Shipped it '), 'AI\n\n## Outcome\nShipped it');
eq('no outcome: the notes alone', joinOutcome('AI\n- ', ''), 'AI\n- ');

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
