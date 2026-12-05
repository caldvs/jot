// The notes and the outcome come apart and back together unchanged, so the editor never loses what's just typed.
import { joinActions, joinOutcome, splitActions, splitOutcome } from '../src/outcome';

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


// An entry's Actions section: apart and back together the same, between the notes and the outcome.
const whole = (notes: string, actions: string, outcome: string) => joinOutcome(joinActions(notes, actions), outcome);
const apart = (body: string) => {
  const { main, outcome } = splitOutcome(body);
  return { ...splitActions(main), outcome };
};
eq('actions: the file', whole('Talked', '- [ ] Send it', 'Done'), 'Talked\n\n## Actions\n- [ ] Send it\n\n## Outcome\nDone');
eq('actions: round trip', apart(whole('Talked\n- ', '- [ ] Send it', 'Done')), { notes: 'Talked\n- ', actions: '- [ ] Send it', outcome: 'Done' });
eq('actions: a just-started box keeps its space', apart(whole('Talked', '- [ ] One\n- [ ] ', '')).actions, '- [ ] One\n- [ ] ');
eq('actions: none, no heading', whole('Talked', '', 'Done'), 'Talked\n\n## Outcome\nDone');
eq('actions: only the last section counts', splitActions('## Actions\nold\n## Plan\nx').actions, '');
eq('actions: boxes in the notes stay in the notes', splitActions('- [ ] inline').notes, '- [ ] inline');

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
