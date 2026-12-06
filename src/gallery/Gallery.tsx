/**
 * Jot's component gallery: every component in the app, live, in its real styles, on made-up data (sample.ts).
 * Open it with the dev server running: http://localhost:5181/gallery.html. Edit a component and its story updates.
 *
 * Each story is a function of `data` and `setData` from its own copy of the sample, so pressing, typing and ticking work
 * and nothing is saved: the Jot folder is never read or written here. (The space menu's folder
 * commands are the exception: they act on the dev folder, as they would in the app.)
 *
 * To add a component: add a story to STORIES under its group, with a frame that matches where it sits in the app.
 */
import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import * as Icon from '../icons';
import { sampleData } from './sample';
import { tagStyle, type Data, type Todo } from '../store';
import { RemindersProvider, useReminders } from '../useReminders';
import { ContextMenu, type MenuItem } from '../ContextMenu';
import { DatePicker } from '../DatePicker';
import { SchedulePop, ScheduleSeg } from '../ScheduleControl';
import { CopyMenu } from '../NoteControls';
import { DueChip } from '../Remind';
import { ModeSwitch, type Mode } from '../ModeSwitch';
import { PriorityButton, TitleWithLinks, TodoRow } from '../TodoRow';
import { TodoBoard } from '../TodoBoard';
import { MentionPill, Participants, ParticipantsChip, PeopleView, WithMentions } from '../People';
import { MarkdownEditor, type MarkdownEditorHandle } from '../MarkdownEditor';
import { NoteTools } from '../NoteTools';
import { NoteEditor } from '../NoteEditor';
import { OutcomeLine, RecurringEditor } from '../MeetingEditor';
import { CollectionsNav } from '../Collections';
import { TodosView } from '../TodosView';
import { NotesView } from '../NotesView';
import { PagesView } from '../PagesView';
import { DoneView } from '../DoneView';
import { TrashView } from '../TrashView';
import { NewMeeting } from '../NewMeeting';
import { Palette, type PaletteActions } from '../Palette';
import { Capture } from '../Capture';
import { ScratchAttachments } from '../ScratchAttachments';
import { TOP } from '../folders';
import { priorityOf, type Priority } from '../store';

type Live = { data: Data; setData: Dispatch<SetStateAction<Data>> };
/** Where a story sits: on a plain card, in the sidebar, in the content pane, or as a note page in Notes. */
type Frame = 'card' | 'sidebar' | 'content' | 'note';
type Story = { name: string; about: string; frame?: Frame; height?: number; render: (l: Live) => ReactNode };
type Group = { id: string; name: string; about: string; stories: Story[] };

const noop = () => {};

// ---- Small helpers the stories share ----

/** A button that opens something (a menu, a sheet) and closes it again. */
function Opener({ label, children }: { label: string; children: (close: () => void, at: { x: number; y: number }) => ReactNode }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        type="button"
        className="btn secondary"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ x: r.left, y: r.bottom + 6 });
        }}
      >
        {label}
      </button>
      {pos && children(() => setPos(null), pos)}
    </>
  );
}

/** A labelled row of examples, for showing a component's states side by side. */
const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="g-row">
    <span className="g-row-label">{label}</span>
    <div className="g-row-items">{children}</div>
  </div>
);

/** Editor with the tools down its right, as every note has them. */
function EditorWithTools({ data }: Live) {
  const ref = useRef<MarkdownEditorHandle>(null);
  const [text, setText] = useState(data.notes.find((n) => n.id === 'n-search')!.body);
  const [, ready] = useState(false);
  useEffect(() => ready(true), []);
  const words = text.split(/\s+/).filter(Boolean).length;
  return (
    <div className="g-editor" style={{ position: 'relative', paddingRight: 56, minHeight: 470 }}>
      <MarkdownEditor ref={ref} className="note-body" label="Note" value={text} onChange={setText} people={data.people} lineHint="Type / for to-dos, headings, tables and more" />
      <NoteTools view={() => ref.current?.view() ?? null} words={words} />
    </div>
  );
}

/** File links: one that's on every Mac, a made-up one that isn't there, and the kinds' icons. */
const FILE_TEXT = [
  'The energy guide is [ENERGY STAR.pdf](</System/Library/ProductDocuments/ProductGuides/ENERGY STAR.pdf>), and the budget is in [Budget 2027.numbers](<~/Documents/Made up/Budget 2027.numbers>).',
  '',
  '[ENERGY STAR.pdf](</System/Library/ProductDocuments/ProductGuides/ENERGY STAR.pdf>)',
  '',
  '[solicitor-details.pdf](<../../../../Property/Made up/solicitor-details.pdf>)',
  '',
  'Kinds: [a.pdf](a.pdf) [b.docx](b.docx) [c.xlsx](c.xlsx) [d.key](d.key) [e.txt](e.txt) [f.zip](f.zip) [Banking](../../../Banking)',
].join('\n');
function FileLinksDemo() {
  const [text, setText] = useState(FILE_TEXT);
  return (
    <div className="g-editor">
      <MarkdownEditor className="note-body" label="Note" value={text} onChange={setText} fileDir="pages/Property/homeowner stuff" />
    </div>
  );
}

const paletteActions: PaletteActions = {
  go: noop,
  openNote: noop,
  newEntry: noop,
  newNote: noop,
  openPerson: noop,
  search: noop,
  toggleSidebar: noop,
  reminders: { on: true, toggle: noop, test: noop },
  focusTyping: { on: false, toggle: noop },
};

const menuItems: MenuItem[] = [
  { kind: 'head', label: 'Move to' },
  { label: 'Meetings', icon: <Icon.Meetings width={14} height={14} className="c-indigo" />, run: noop },
  { label: 'Work', icon: <Icon.Folder width={14} height={14} className="tree-folder" />, run: noop },
  { label: ' Projects', icon: <Icon.Folder width={14} height={14} className="tree-folder" />, hint: '⌘P', run: noop },
  { kind: 'sep' },
  { label: 'Show done', checked: true, run: noop },
  { label: 'Unavailable', disabled: true, run: noop },
  { kind: 'sep' },
  { label: 'Delete', danger: true, run: noop },
];

const todo = (t: Partial<Todo> & { title: string }): Todo => ({ id: t.title, done: false, createdAt: Date.now(), ...t });
const today = new Date().toISOString().slice(0, 10);

// ---- The stories, by group ----

const STORIES: Group[] = [
  {
    id: 'foundations',
    name: 'Foundations',
    about: 'Colours, type and icons: the tokens every component is drawn from (styles.css, icons.tsx).',
    stories: [
      {
        name: 'Colours',
        about: 'The :root colour tokens. Text colours run ink → ink-2 → quiet → hint → faint.',
        render: () => <Swatches />,
      },
      {
        name: 'Type',
        about: 'The sizes used across the app: page and note titles, section heads, body and meta text.',
        render: () => (
          <div className="g-type">
            <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.025em' }}>Note title · 34 / 800</div>
            <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-0.02em' }}>Page heading · 28 / 700</div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>Heading 1 · 22 / 700</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>Heading 2 · 18 / 700</div>
            <div style={{ fontSize: 17 }}>Note body · 17 / 400</div>
            <div style={{ fontSize: 14, fontWeight: 500 }}>Sidebar and rows · 14 / 500</div>
            <div style={{ fontSize: 13, color: 'var(--quiet)' }}>Meta and buttons · 13</div>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--faint)' }}>Group label · 11.5 / 600</div>
          </div>
        ),
      },
      {
        name: 'Icons',
        about: 'Every icon in icons.tsx, drawn on a 24-unit grid with a 1.8 stroke, in currentColor.',
        render: () => (
          <div className="g-icons">
            {Object.entries(Icon).map(([name, I]) => (
              <figure key={name}>
                <I width={20} height={20} />
                <figcaption>{name}</figcaption>
              </figure>
            ))}
          </div>
        ),
      },
    ],
  },
  {
    id: 'controls',
    name: 'Controls',
    about: 'Buttons, chips and the small pieces rows and editors are made from.',
    stories: [
      {
        name: 'Buttons',
        about: '.btn for the main action, .btn.secondary beside it, .text-btn for words in a bar, .icon-btn for icons.',
        render: () => (
          <>
            <Row label=".btn">
              <button type="button" className="btn">
                New Note
              </button>
              <button type="button" className="btn secondary">
                Cancel
              </button>
              <button type="button" className="btn" disabled>
                Disabled
              </button>
            </Row>
            <Row label=".text-btn">
              <button type="button" className="text-btn">
                Copy
              </button>
              <button type="button" className="text-btn">
                <Icon.Folder width={14} height={14} /> Move
              </button>
              <button type="button" className="text-btn">
                <Icon.Repeat width={14} height={14} /> Make recurring
              </button>
            </Row>
            <Row label=".icon-btn">
              <button type="button" className="icon-btn" title="Copy">
                <Icon.Copy />
              </button>
              <button type="button" className="icon-btn" title="Delete">
                <Icon.Trash />
              </button>
              <button type="button" className="icon-btn sm" title="Small">
                <Icon.Plus width={13} height={13} />
              </button>
            </Row>
            <Row label="DEV badge">
              <span className="dev-badge">DEV</span>
            </Row>
          </>
        ),
      },
      {
        name: 'Tags',
        about: 'A #tag as a chip: each tag keeps its own colour wherever it shows (tagStyle).',
        render: () => (
          <Row label=".tag">
            {['work', 'platform', 'health', 'ideas', '1-1-with-sam'].map((t) => (
              <span key={t} className="tag" style={tagStyle(t)}>
                #{t}
              </span>
            ))}
          </Row>
        ),
      },
      {
        name: 'Due chip',
        about: 'When a to-do is due: red once it’s late, with its time when it has one (Remind.tsx).',
        render: () => (
          <Row label="DueChip">
            <DueChip todo={todo({ title: 'a', due: today, dueTime: '16:00' })} />
            <DueChip todo={todo({ title: 'b', due: today })} />
            <DueChip todo={todo({ title: 'c', due: '2026-12-02' })} />
            <DueChip todo={todo({ title: 'd', due: '2026-11-20' })} />
          </Row>
        ),
      },
      {
        name: 'Desk or Library',
        about: 'The switch at the top of the sidebar (ModeSwitch.tsx), open and as the rail. Desk is a sun; ⌥⌘1 and ⌥⌘2 switch. In the Library, Desk shows how many to-dos are due.',
        render: () => <ModeDemo />,
      },
      {
        name: 'Priority',
        about: 'Press to step through: none, ! important, !! urgent, ? someday. It’s written in the to-do’s title.',
        render: () => <PriorityDemo />,
      },
      {
        name: 'Mentions and links',
        about: '@handles become name pills; links in a to-do’s title become a site chip.',
        render: ({ data }) => (
          <>
            <Row label="MentionPill">
              <MentionPill handle="sam" people={data.people} />
              <MentionPill handle="anna" people={data.people} />
              <MentionPill handle="nobody" people={data.people} />
            </Row>
            <Row label="WithMentions">
              <span>
                <WithMentions text="Ask @maya and @pete about the offsite" people={data.people} />
              </span>
            </Row>
            <Row label="TitleWithLinks">
              <span>
                <TitleWithLinks text="Read https://github.com/caldvs/todos/pull/12 with @sam" people={data.people} />
              </span>
            </Row>
          </>
        ),
      },
    ],
  },
  {
    id: 'menus',
    name: 'Menus and popovers',
    about: 'Everything that opens over the page.',
    stories: [
      {
        name: 'Context menu',
        about: 'Right-click menus and ⋯ menus (ContextMenu.tsx): a heading, icons, a tick, a shortcut, a separator, danger.',
        render: () => <Opener label="Open the menu">{(close, pos) => <ContextMenu at={pos} items={menuItems} onClose={close} />}</Opener>,
      },
      {
        name: 'Date picker',
        about: 'Choosing a to-do’s day, and with `timed` its time too (DatePicker.tsx).',
        height: 400,
        render: () => (
          <div className="g-pops">
            <div className="g-pop-slot">
              <DatePicker value={today} onPick={noop} onClose={noop} />
            </div>
            <div className="g-pop-slot">
              <DatePicker value={today} onClose={noop} timed={{ at: `${today}T16:00`, onSet: noop }} />
            </div>
          </div>
        ),
      },
      {
        name: 'Schedule',
        about: 'How often a recurring meeting happens (ScheduleControl.tsx): the segment, and the popover it opens.',
        height: 420,
        render: ({ data, setData }) => {
          const note = data.notes.find((n) => n.id === 'n-1to1')!;
          return (
            <div className="g-pops">
              <ScheduleSeg note={note} onChange={(repeats) => setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === note.id ? { ...n, repeats } : n)) }))} />
              <div className="g-pop-slot">
                <SchedulePop initial={{ weeks: 1, day: 3, at: '10:00' }} existing onSave={noop} onClose={noop} />
              </div>
            </div>
          );
        },
      },
      {
        name: 'Copy menu',
        about: 'Copy for Teams, as an icon or as a word.',
        height: 300,
        render: () => (
          <Row label="">
            <CopyMenu make={() => 'Copied'} />
            <CopyMenu label make={() => 'Copied'} />
          </Row>
        ),
      },
      {
        name: 'Palette',
        about: '⌘K: go anywhere, find any note or person, make something (Palette.tsx).',
        render: ({ data, setData }) => <Opener label="Open the palette">{(close) => <Palette data={data} setData={setData} onClose={close} actions={paletteActions} />}</Opener>,
      },
      {
        name: 'New meeting',
        about: 'The two steps to a recurring meeting: name and people, then when (NewMeeting.tsx).',
        render: ({ data, setData }) => <Opener label="New meeting…">{(close) => <NewMeeting data={data} setData={setData} onCreate={close} onClose={close} />}</Opener>,
      },
    ],
  },
  {
    id: 'people',
    name: 'People',
    about: 'Who’s who: the people picker and the People page (People.tsx).',
    stories: [
      {
        name: 'Participants',
        about: 'Who a note is with. The chip shows faces; the list is the panel it opens.',
        height: 380,
        render: ({ data, setData }) => <ParticipantsDemo data={data} setData={setData} />,
      },
      { name: 'People page', about: 'Everyone, with their details and what mentions them.', frame: 'content', height: 620, render: ({ data, setData }) => <PeopleView data={data} setData={setData} /> },
    ],
  },
  {
    id: 'todos',
    name: 'To-dos',
    about: 'Rows, the board and the to-do views (TodoRow.tsx, TodoBoard.tsx, TodosView.tsx).',
    stories: [
      {
        name: 'To-do row',
        about: 'One to-do in each state: open, due with a time, started, late, with a link, done.',
        frame: 'content',
        height: 360,
        render: ({ data, setData }) => (
          <div className="page">
            <ul className="todo-list">
              {data.todos.slice(0, 7).map((t) => (
                <TodoRow
                  key={t.id}
                  todo={t}
                  people={data.people}
                  categories={[]}
                  onToggle={() => setData((d) => ({ ...d, todos: d.todos.map((x) => (x.id === t.id ? { ...x, done: !x.done, doneAt: x.done ? undefined : Date.now() } : x)) }))}
                  onChange={(p) => setData((d) => ({ ...d, todos: d.todos.map((x) => (x.id === t.id ? { ...x, ...p } : x)) }))}
                  onDelete={() => setData((d) => ({ ...d, todos: d.todos.filter((x) => x.id !== t.id) }))}
                />
              ))}
            </ul>
          </div>
        ),
      },
      {
        name: 'Board',
        about: 'To Do, In Progress and Done as columns; drag a card across to move it.',
        frame: 'content',
        height: 520,
        render: ({ data, setData }) => (
          <div className="page">
            <TodoBoard
              todos={data.todos}
              people={data.people}
              order={(a, b) => (a.due ?? '9').localeCompare(b.due ?? '9')}
              onChange={(id, p) => setData((d) => ({ ...d, todos: d.todos.map((x) => (x.id === id ? { ...x, ...p } : x)) }))}
              onDelete={(id) => setData((d) => ({ ...d, todos: d.todos.filter((x) => x.id !== id) }))}
            />
          </div>
        ),
      },
      { name: 'To-Dos', about: 'Every open to-do: Now on top (the ones marked high or urgent, or with the sun on hover), then the groups busiest first, then Everything else. Group by note turns the groups off and on; Grid and List change only how it is laid out.', frame: 'content', height: 760, render: ({ data, setData }) => <TodosView scope={{ kind: 'all' }} data={data} setData={setData} layout="list" /> },
      { name: 'To-Dos as a grid', about: 'The same groups as cards, 3 across when wide, 2 in a normal window, 1 when narrow.', frame: 'content', height: 640, render: ({ data, setData }) => <TodosView scope={{ kind: 'all' }} data={data} setData={setData} layout="grid" /> },
      { name: 'Logbook', about: 'Everything done, newest first, with when.', frame: 'content', height: 520, render: ({ data, setData }) => <TodosView scope={{ kind: 'logbook' }} data={data} setData={setData} /> },
    ],
  },
  {
    id: 'editor',
    name: 'Writing',
    about: 'The markdown editor and what sits around it (MarkdownEditor.tsx, NoteTools.tsx, FormatBar.tsx).',
    stories: [
      {
        name: 'Editor and tools bar',
        about: 'Live markdown: headings, lists, to-dos, tables, @mentions and #tags. Select text for the format bar; the bar below is always there.',
        height: 520,
        render: (l) => <EditorWithTools {...l} />,
      },
      {
        name: 'File links',
        about:
          'Links to files on this Mac (fileLinks.ts, fileView.ts): a chip in a sentence, a card with a Quick Look picture on a line of its own. Click to open in its own app, ⌥-click for Finder. A file that has moved shows greyed out. Arrow next to one to edit the link.',
        height: 380,
        render: () => <FileLinksDemo />,
      },
      {
        name: 'Outcome line',
        about: 'What came of a meeting, under its notes. It shows in What I Did.',
        render: ({ data }) => <OutcomeDemo data={data} />,
      },
      {
        name: 'Scratch pads and whiteboards',
        about: 'What was saved into a meeting, under its notes (ScratchAttachments.tsx). A whiteboard with no name shows its first text. Click a whiteboard to draw in it below; in the Mac app, drag it into Teams as a picture. Right-click one to discard it (Discard.tsx): a sheet says which note it goes from, and Undo puts it back.',
        height: 560,
        render: ({ data, setData }) => (
          <div className="editor">
            <ScratchAttachments owner="e2" data={data} setData={setData} onMoveIn={noop} />
          </div>
        ),
      },
    ],
  },
  {
    id: 'notes',
    name: 'Notes and meetings',
    about: 'A note page in Notes, a one-off meeting, a recurring one, and the lists they live in.',
    stories: [
      {
        name: 'Note page',
        about: 'A note in a folder: its path, title, meta, the text, and the tools bar (NoteEditor.tsx, page).',
        frame: 'note',
        height: 640,
        render: ({ data, setData }) => <NotePage id="n-search" data={data} setData={setData} page />,
      },
      {
        name: 'Note in no folder',
        about: 'A note in Notes itself: its path reads Notes.',
        frame: 'note',
        height: 420,
        render: ({ data, setData }) => <NotePage id="n-books" data={data} setData={setData} page />,
      },
      {
        name: 'Meeting note',
        about: 'A one-off meeting: the day down the side, who was there, the text and its outcome.',
        frame: 'note',
        height: 560,
        render: ({ data, setData }) => <NotePage id="n-review" data={data} setData={setData} />,
      },
      {
        name: 'Recurring meeting',
        about: 'A 1:1: one dated entry per meeting, newest first, with its schedule (MeetingEditor.tsx).',
        frame: 'note',
        height: 680,
        render: ({ data, setData }) => {
          const note = data.notes.find((n) => n.id === 'n-1to1')!;
          return (
            <div className="editor">
              <RecurringEditor
                note={note}
                data={data}
                setData={setData}
                autoFocus={false}
                onChange={(p) => setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === note.id ? { ...n, ...p } : n)) }))}
                onDelete={noop}
                onDeleteEntry={noop}
                actions={null}
              />
            </div>
          );
        },
      },
      { name: 'Meetings', about: 'Every meeting and 1:1, newest first, with the open one beside the list.', frame: 'content', height: 640, render: ({ data, setData }) => <NotesView data={data} setData={setData} /> },
      {
        name: 'Meetings as a page',
        about: 'The space setting “Show as a full page”: every meeting a row (MeetingsPage.tsx); a meeting’s notes slide over the right of the page.',
        frame: 'content',
        height: 640,
        render: ({ data, setData }) => <NotesView data={{ ...data, space: { ...data.space, meetingsPage: true } }} setData={setData} />,
      },
      { name: 'Folder', about: 'A folder in Notes, showing its latest note (PagesView.tsx).', frame: 'content', height: 600, render: ({ data, setData }) => <PagesView collection="c-proj" data={data} setData={setData} onOpenFolder={noop} /> },
      { name: 'Notes in no folder', about: 'Notes’ own top level.', frame: 'content', height: 420, render: ({ data, setData }) => <PagesView collection={TOP} data={data} setData={setData} onOpenFolder={noop} /> },
    ],
  },
  {
    id: 'sidebar',
    name: 'Sidebar',
    about: 'The Notes tree (Collections.tsx).',
    stories: [
      {
        name: 'Notes tree',
        about: 'Folders and notes A–Z, notes in no folder after them. Hover a folder for + and ⋯; drag notes and folders; the heading has New note, New folder and open/close all.',
        frame: 'sidebar',
        height: 460,
        render: ({ data, setData }) => <TreeDemo data={data} setData={setData} />,
      },
    ],
  },
  {
    id: 'record',
    name: 'Record and Trash',
    about: 'What I Did, and the Trash.',
    stories: [
      { name: 'What I Did', about: 'What got done and which meetings happened, by week.', frame: 'content', height: 640, render: ({ data }) => <DoneView data={data} openNote={noop} /> },
      { name: 'Trash', about: 'Deleted to-dos, notes and entries, to put back or delete for good.', frame: 'content', height: 420, render: ({ data, setData }) => <TrashView data={data} setData={setData} /> },
      { name: 'Quick capture', about: 'The ⌥Space box: a to-do or a note, from anywhere (Capture.tsx).', height: 200, render: () => <div className="g-capture"><Capture /></div> },
    ],
  },
];

// ---- Stories with a little state of their own ----

function Swatches() {
  const names = ['ink', 'ink-2', 'quiet', 'hint', 'faint', 'hair', 'fill', 'hover', 'edge', 'blue', 'tint', 'red', 'orange', 'green', 'indigo', 'purple', 'purple-deep', 'purple-ink', 'glass'];
  const css = getComputedStyle(document.documentElement);
  return (
    <div className="g-swatches">
      {names.map((n) => (
        <figure key={n}>
          <span style={{ background: `var(--${n})` }} />
          <figcaption>
            --{n}
            <small>{css.getPropertyValue(`--${n}`).trim()}</small>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

function PriorityDemo() {
  const [p, setP] = useState<Priority>(0);
  return (
    <Row label="PriorityButton">
      <PriorityButton value={p} onChange={setP} />
      <span className="g-note">{['someday (?)', 'none', 'important (!)', 'urgent (!!)'][p + 1]}</span>
      <span className="g-note">from a title: {priorityOf(todo({ title: 'Ship it !!' }))}</span>
    </Row>
  );
}

function ParticipantsDemo({ data, setData }: Live) {
  const [who, setWho] = useState<string[]>(['anna', 'maya']);
  return (
    <div className="g-pops">
      <Row label="Chip">
        <ParticipantsChip value={who} data={data} setData={setData} label="With" onChange={setWho} />
      </Row>
      <div className="g-pop-slot g-list">
        <Participants value={who} data={data} setData={setData} onChange={setWho} list />
      </div>
    </div>
  );
}

function ModeDemo() {
  const [mode, setMode] = useState<Mode>('library');
  return (
    <Row label="ModeSwitch">
      <div style={{ width: 228 }}>
        <ModeSwitch mode={mode} onChange={setMode} due={4} />
      </div>
      <div className="window rail" style={{ width: 92, height: 'auto', display: 'block', padding: '8px 8px 0' }}>
        <ModeSwitch mode={mode} onChange={setMode} due={4} rail />
      </div>
    </Row>
  );
}

function OutcomeDemo({ data }: Pick<Live, 'data'>) {
  const [o, setO] = useState('Ship it behind a flag, @anna to follow up.');
  return (
    <div className="g-editor">
      <OutcomeLine value={o} data={data} onChange={setO} onAddPerson={() => null} />
    </div>
  );
}

function NotePage({ id, data, setData, page }: Live & { id: string; page?: boolean }) {
  const note = data.notes.find((n) => n.id === id);
  if (!note) return <p className="g-note">Deleted. Reload the page to bring it back.</p>;
  return (
    <div className="editor">
      <NoteEditor
        note={note}
        data={data}
        setData={setData}
        autoFocus={false}
        page={page}
        onChange={(p) => setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? { ...n, ...p, updatedAt: Date.now() } : n)) }))}
        onDelete={() => setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== id) }))}
        onMove={(collection) => setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? { ...n, collection } : n)) }))}
        actions={null}
      />
    </div>
  );
}

function TreeDemo({ data, setData }: Live) {
  const [current, setCurrent] = useState<string | null>('c-proj');
  return <CollectionsNav data={data} setData={setData} current={current} onOpen={setCurrent} onOpenNote={(id) => window.dispatchEvent(new CustomEvent('jot:page-shown', { detail: id }))} onGone={() => setCurrent(null)} rail={false} />;
}

// ---- The gallery ----

/** One story's own copy of the sample data, with reminders as the app has them. */
function Stage({ story }: { story: Story }) {
  const [data, setData] = useState(sampleData);
  const reminders = useReminders(data, setData);
  const body = story.render({ data, setData });
  const frame = story.frame ?? 'card';
  return (
    <RemindersProvider value={reminders}>
      <div className={`g-stage g-${frame}`} style={story.height ? { height: story.height } : undefined}>
        {frame === 'card' ? (
          <div className="g-card">{body}</div>
        ) : frame === 'sidebar' ? (
          <div className="window g-window">
            <aside className="sidebar">
              <nav className="nav-scroll">{body}</nav>
            </aside>
          </div>
        ) : frame === 'note' ? (
          <div className="window g-window">
            <main className="content">
              <div className="notes pages">{body}</div>
            </main>
          </div>
        ) : (
          <div className="window g-window">
            <main className="content">{body}</main>
          </div>
        )}
      </div>
    </RemindersProvider>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function Gallery() {
  const [hash, setHash] = useState(() => location.hash.slice(1));
  const [q, setQ] = useState('');
  useEffect(() => {
    const on = () => setHash(location.hash.slice(1));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const [groupId, storyId] = hash.split('/');
  const group = STORIES.find((g) => g.id === groupId) ?? STORIES[0];
  // Scroll to the story picked in the list.
  useEffect(() => {
    if (storyId) document.getElementById(`s-${storyId}`)?.scrollIntoView({ block: 'start' });
    else document.querySelector('.g-main')?.scrollTo({ top: 0 });
  }, [groupId, storyId]);
  const count = useMemo(() => STORIES.reduce((n, g) => n + g.stories.length, 0), []);
  const match = (s: Story, g: Group) => !q || `${g.name} ${s.name} ${s.about}`.toLowerCase().includes(q.toLowerCase());

  return (
    <div className="g-shell">
      <nav className="g-nav">
        <div className="g-brand">
          <Icon.Note width={18} height={18} className="c-orange" />
          <b>Jot components</b>
          <small>{count}</small>
        </div>
        <label className="search g-search">
          <Icon.Search width={14} height={14} />
          <input placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {STORIES.map((g) => {
          const shown = g.stories.filter((s) => match(s, g));
          if (!shown.length) return null;
          return (
            <div key={g.id} className="g-nav-group">
              <a href={`#${g.id}`} className={`g-nav-head${g.id === group.id && !storyId ? ' on' : ''}`}>
                {g.name}
              </a>
              {shown.map((s) => (
                <a key={s.name} href={`#${g.id}/${slug(s.name)}`} className={`g-nav-item${g.id === group.id && storyId === slug(s.name) ? ' on' : ''}`}>
                  {s.name}
                </a>
              ))}
            </div>
          );
        })}
      </nav>
      <main className="g-main">
        <header className="g-head">
          <h1>{group.name}</h1>
          <p>{group.about}</p>
        </header>
        {group.stories.map((s) => (
          <section key={s.name} id={`s-${slug(s.name)}`} className="g-story">
            <h2>{s.name}</h2>
            <p>{s.about}</p>
            <Stage story={s} />
          </section>
        ))}
      </main>
    </div>
  );
}

