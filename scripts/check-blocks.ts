// Checks moving blocks in note text (drag handles, ⌥⌘↑/↓):  npm run check:blocks
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import { blockAt, blockStarts, moveBlock, nudge } from '../src/blockDrag';

const view = (doc: string, cursor = 0) => {
  const v = {
    state: EditorState.create({ doc, selection: EditorSelection.cursor(cursor) }),
    dispatch(spec: TransactionSpec) {
      v.state = v.state.update(spec).state;
    },
  };
  return v as unknown as Parameters<typeof moveBlock>[0];
};
let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};
const line = (v: ReturnType<typeof view>, n: number) => v.state.doc.line(n).from;

const doc = ['# Plan', 'Intro', '- one', '  - one.a', '- two', '', '## Later', 'x', '```', 'code', '```', 'end'].join('\n');
const s = EditorState.create({ doc });
eq('heading is its own element', s.doc.sliceString(blockAt(s, 7).from, blockAt(s, 7).to), '## Later');
const t = EditorState.create({ doc: ['Before', '| A | B |', '| --- | --- |', '| 1 | 2 |', 'After'].join('\n') });
eq('a table is one element', t.doc.sliceString(blockAt(t, 2).from, blockAt(t, 2).to), '| A | B |\n| --- | --- |\n| 1 | 2 |');
eq('table element starts', blockStarts(t), [1, 2, 5]);
eq('list item carries sub-items', s.doc.sliceString(blockAt(s, 3).from, blockAt(s, 3).to), '- one\n  - one.a');
eq('code block is one block', s.doc.sliceString(blockAt(s, 9).from, blockAt(s, 9).to), '```\ncode\n```');
eq('block starts', blockStarts(s), [1, 2, 3, 5, 7, 8, 9, 12]);

let v = view(doc);
moveBlock(v, blockAt(v.state, 5), line(v, 3));
eq('drag "- two" above "- one"', v.state.doc.toString(), ['# Plan', 'Intro', '- two', '- one', '  - one.a', '', '## Later', 'x', '```', 'code', '```', 'end'].join('\n'));
eq('cursor at moved block', v.state.selection.main.head, line(v, 3));

v = view(doc);
moveBlock(v, blockAt(v.state, 3), v.state.doc.length);
eq('drag list item to the end', v.state.doc.toString(), ['# Plan', 'Intro', '- two', '', '## Later', 'x', '```', 'code', '```', 'end', '- one', '  - one.a'].join('\n'));

v = view(doc);
moveBlock(v, blockAt(v.state, 12), line(v, 2));
eq('drag the last line up', v.state.doc.toString(), ['# Plan', 'end', 'Intro', '- one', '  - one.a', '- two', '', '## Later', 'x', '```', 'code', '```'].join('\n'));

v = view(doc);
moveBlock(v, blockAt(v.state, 7), line(v, 8));
eq('dropping a heading onto itself does nothing', v.state.doc.toString(), doc);

v = view(doc, line(view(doc), 5));
nudge(v, -1);
eq('⌥⌘↑ moves "- two" above "- one" (with its sub-item)', v.state.doc.toString(), ['# Plan', 'Intro', '- two', '- one', '  - one.a', '', '## Later', 'x', '```', 'code', '```', 'end'].join('\n'));

v = view(doc, 7);
nudge(v, 1);
eq('⌥⌘↓ moves "Intro" below "- one" and its sub-item', v.state.doc.toString(), ['# Plan', '- one', '  - one.a', 'Intro', '- two', '', '## Later', 'x', '```', 'code', '```', 'end'].join('\n'));

process.exit(failed ? 1 : 0);
