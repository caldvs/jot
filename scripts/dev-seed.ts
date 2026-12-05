// Fills dev-folder (or $JOT_FOLDER) with a full set of made-up notes for working on Jot:  npm run seed:dev
//
// Dates are relative to today, so the data always looks current: 1:1s met recently and some overdue, meetings
// with actions still open, to-dos due today, overdue and in progress, a Logbook and What I Did with something in
// them, and Notes in folders inside folders. Jot's own files in the folder are replaced (see isJotFile in
// useData.ts); anything else in it (attachments, whiteboards' pictures) is left alone.
//
// Stop Jot Dev first and start it again after: a running Jot would merge its old data back in.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { toFiles } from '../src/format';
import { joinActions, joinOutcome } from '../src/outcome';
import { TOP } from '../src/folders';
import { addDays, slugTag, type Collection, type Data, type Entry, type Note, type Person, type Todo } from '../src/store';

const DAY = 864e5;
const now = Date.now();
let n = 0;
/** Ids that are the same on every run, so a second run doesn't look like all-new notes to a merge. */
const id = () => (++n).toString(16).padStart(8, '0');
const ago = (days: number, hour = 10) => {
  const d = new Date(now - days * DAY);
  d.setHours(hour, (n * 7) % 60, 0, 0);
  return d.getTime();
};

// ---- People ----
const PEOPLE: [string, string][] = [
  ['Sam Patel', 'Product Designer. Owns onboarding. Likes written agendas sent the day before.'],
  ['Maya Okafor', 'Engineering Manager, my manager. 1:1 every Thursday.'],
  ['Daniel Reyes', 'Senior Engineer, platform team. Going for staff engineer this cycle.'],
  ['Lena Fischer', 'Data Scientist. Runs the experiments review.'],
  ['Tom Hughes', 'Frontend Engineer, joined in September.'],
  ['Priya Shah', 'Product Manager for billing.'],
  ['Jo Bennett', 'Recruiter for engineering.'],
  ['Omar Haddad', 'Design lead.'],
];
const people: Person[] = PEOPLE.map(([name, details], i) => ({ id: id(), name, handle: name.split(' ')[0].toLowerCase(), createdAt: ago(90 - i), details }));
const h = (first: string) => first.toLowerCase();

// ---- To-dos, and actions written in meetings (a to-do carrying the meeting's #tag, linked by its line) ----
const todos: Todo[] = [];
const todo = (title: string, extra: Partial<Todo> = {}, created = 3) => {
  const t: Todo = { id: id(), title, done: false, createdAt: ago(created, 9), ...extra };
  todos.push(t);
  return t;
};
/** An action line for a meeting's Actions section, and its to-do. `done`: ticked that many days ago. */
const action = (tag: string, text: string, opts: { done?: number; due?: number; created: number }) => {
  const t = todo(`${text} #${tag}`, {
    ...(opts.done !== undefined ? { done: true, doneAt: ago(opts.done, 16) } : {}),
    ...(opts.due !== undefined ? { due: addDays(opts.due) } : {}),
  }, opts.created);
  return `- [${t.done ? 'x' : ' '}] <!-- todo:${t.id} --> ${text}`;
};

type Day = { daysAgo: number; notes: string; actions?: [string, { done?: number; due?: number }?][]; outcome?: string; with?: string[] };
/** A recurring meeting (a 1:1 when it has one person) and its dated entries, newest first. */
const meeting = (title: string, repeats: string | undefined, who: string[], days: Day[]): Note => {
  const tag = slugTag(title);
  const entries: Entry[] = days
    .sort((a, b) => a.daysAgo - b.daysAgo)
    .map((d) => {
      const acts = (d.actions ?? []).map(([text, o]) => action(tag, text, { ...o, created: d.daysAgo })).join('\n');
      return {
        id: id(),
        date: addDays(-d.daysAgo),
        body: joinOutcome(joinActions(d.notes, acts), d.outcome ?? ''),
        createdAt: ago(d.daysAgo),
        ...(d.with ? { people: d.with } : {}),
      };
    });
  const oldest = Math.max(...days.map((d) => d.daysAgo));
  return {
    id: id(),
    title,
    body: '',
    createdAt: ago(oldest + 1),
    updatedAt: ago(Math.min(...days.map((d) => d.daysAgo))),
    entries,
    actionTag: tag,
    people: who,
    ...(repeats ? { repeats } : {}),
  };
};
/** A one-time meeting. */
const once = (title: string, daysAgo: number, who: string[], body: string): Note => ({
  id: id(),
  title,
  body,
  createdAt: ago(daysAgo, 11),
  updatedAt: ago(daysAgo, 12),
  actionTag: slugTag(title),
  ...(who.length ? { people: who } : {}),
});

// ---- 1:1s ----
const oneToOnes: Note[] = [
  meeting('Daniel Reyes', 'every week on tue at 10:00', [h('Daniel')], [
    {
      daysAgo: 4,
      notes: '# Staff promo\nPacket is nearly there. Missing: a design doc he led end to end.\n- The rate limiter rewrite counts, if he writes it up\n- Ask @omar for a peer review\n\n## How things are\nSleeping better now on-call has moved to a rota. Would like Fridays without meetings.',
      actions: [['Write up the rate limiter design', { due: 3 }], ['Ask @omar for a peer review of the packet', {}], ['Move the Friday sync to Thursday', { done: 2 }]],
      outcome: 'Packet goes to the committee on the 20th.',
    },
    {
      daysAgo: 11,
      notes: 'Wins since last time:\n- Shipped the new checkout two days early\n- Paired with Priya on the flaky payment tests: from nine failures a week to one\n\nBlockers: still waiting on legal for the cookie banner wording.',
      actions: [['Chase legal about the cookie banner', { done: 8 }], ['Share the payment tests write-up with the team', {}]],
    },
    { daysAgo: 18, notes: 'Talked through the staff engineer ladder. He wants clearer examples of “scope”. I’ll find two from last cycle.', actions: [['Find two staff promo examples from last cycle', { done: 12 }]] },
    { daysAgo: 25, notes: 'Holiday plans: away the last week of December. Handover to Tom for the billing alerts.' },
  ]),
  meeting('Lena Fischer', 'every 2 weeks on mon at 14:00', [h('Lena')], [
    {
      daysAgo: 10,
      notes: '## Experiments\nThe onboarding checklist test is significant: +6% activation, no change in churn.\nNext: try it on the mobile signup.\n\n## Her growth\nWants to present at the data guild. Suggested the experiment pipeline talk.',
      actions: [['Book Lena a slot at the data guild', { due: -2 }], ['Get her access to the mobile analytics', {}]],
      outcome: 'Ship the checklist to everyone next sprint.',
    },
    { daysAgo: 24, notes: 'Dashboards are slow again: queries time out on Mondays. Probably the weekly export job.', actions: [['Move the weekly export off Monday mornings', { done: 20 }]] },
    { daysAgo: 38, notes: 'First 1:1 after her move from the growth team. Settling in, wants a clearer roadmap for data work.' },
  ]),
  meeting('Maya Okafor', 'every week on thu at 16:00', [h('Maya')], [
    {
      daysAgo: 2,
      notes: '# Q1 planning\nThree bets: onboarding v2, billing migration, on-call tooling. Headcount for one more frontend.\n\n## Feedback for me\n- Good: the incident write-up was clear and fast\n- Try: say no earlier to side requests',
      actions: [['Draft the Q1 bets doc', { due: 1 }], ['Open the frontend role with @jo', { due: 5 }]],
    },
    { daysAgo: 9, notes: 'Calibration next week. She asked for my notes on Daniel and Tom by Monday.', actions: [['Send calibration notes for Daniel and Tom', { done: 6 }]] },
    { daysAgo: 16, notes: 'Reorg rumours: nothing decided. Our team stays as it is through Q1.' },
    { daysAgo: 23, notes: 'Talked about my own goals: more design reviews, fewer status meetings.' },
  ]),
  meeting('Tom Hughes', 'every week on fri at 11:00', [h('Tom')], [
    {
      daysAgo: 15,
      notes: 'Three months in. Comfortable with the codebase; wants a bigger project.\n- Option: the settings page rebuild\n- Option: own the design system tokens\n\nHe prefers the settings page.',
      actions: [['Give Tom the settings page rebuild', {}], ['Pair Tom with Sam on the settings designs', { due: -5 }]],
      outcome: 'Tom leads the settings page from next sprint.',
    },
    { daysAgo: 22, notes: 'Code review comments feel harsh to him. Talked about asking questions rather than giving orders.' },
    { daysAgo: 36, notes: 'Settling in. Set up his laptop finally. Buddy: Daniel.' },
  ]),
  meeting('Sam Patel', 'every 2 weeks on wed at 15:00', [h('Sam')], [
    {
      daysAgo: 20,
      notes: 'Feeling stretched across two projects. Agreed to hand billing to Priya by end of month.\nWants to lead the next design review.',
      actions: [['Send Priya the handover doc', {}], ['Ask @omar if Sam can run the next design review', { done: 18 }]],
    },
    { daysAgo: 34, notes: 'Settling in well. Goals for the quarter: own the onboarding flow end to end, present at the all-hands.' },
  ]),
];

// ---- Regular meetings ----
const regular: Note[] = [
  meeting('Product sync', 'every week on mon at 10:00', [h('Daniel'), h('Lena'), h('Maya'), h('Priya')], [
    {
      daysAgo: 4,
      notes: '## Onboarding v2\nDesign signed off. Build starts this week, demo in two weeks.\n\n## Billing migration\n80% of accounts moved. The last 20% have custom invoices: Priya to list them.\n\n## Risks\n- API rate limits on the partner sandbox\n- Holiday cover in the last week of December',
      actions: [['List the accounts with custom invoices', { due: 2 }], ['Ask the partner for a higher sandbox quota', {}], ['Put holiday cover in the calendar', { done: 1 }]],
      outcome: 'Onboarding demo on the 19th; billing migration done by the end of the month.',
      with: [h('Daniel'), h('Lena'), h('Maya'), h('Priya')],
    },
    {
      daysAgo: 11,
      notes: 'Retro on the release: rollback took 40 min, too long. Agreed to script it.\nHiring: two final-round interviews this week.',
      actions: [['Script the rollback', { done: 5 }], ['Send the interview loop to the panel', { done: 9 }]],
      with: [h('Daniel'), h('Maya'), h('Priya')],
    },
    { daysAgo: 18, notes: 'Kick-off for the quarter. Priorities: onboarding, billing migration, on-call rota.\nEveryone to add their holiday dates to the calendar.' },
  ]),
  meeting('Design review', 'every 2 weeks on wed at 13:00', [h('Omar'), h('Sam'), h('Tom')], [
    {
      daysAgo: 6,
      notes: '# Settings page\nTom showed the new layout: sections down the left, one page each.\n- Too many toggles on Notifications: group them\n- Search in settings: yes, later\n\n# Empty states\nSam’s illustrations land well. Keep the copy to one line.',
      actions: [['Group the notification toggles', { due: 4 }], ['Write one-line empty state copy', {}]],
      outcome: 'Settings layout approved; Notifications to come back next time.',
    },
    { daysAgo: 20, notes: 'Onboarding checklist: fewer steps, show progress, let people skip.', actions: [['Add a skip link to every checklist step', { done: 14 }]] },
  ]),
  meeting('Platform standup', 'every week on fri at 09:30', [h('Daniel'), h('Tom')], [
    { daysAgo: 7, notes: 'Deploys are green. The flaky search test is quarantined. Daniel on call next week.', actions: [['Fix the quarantined search test', {}]] },
    { daysAgo: 14, notes: 'Database upgrade went fine. 4 minutes of read-only, as planned.' },
    { daysAgo: 21, notes: 'Planning the database upgrade for next Thursday evening.' },
  ]),
  meeting('Engineering all-hands', 'monthly on 1st thu at 17:00', [], [
    { daysAgo: 1, notes: '## Highlights\n- Checkout shipped early\n- On-call pages down 40% since the rota\n\n## Asks\nPut your Q1 ideas in the planning doc by Friday.', actions: [['Add my Q1 ideas to the planning doc', { due: 3 }]] },
    { daysAgo: 29, notes: 'New starters: Tom (frontend), Lena (data). Security training due by the end of the month.' },
  ]),
];

// ---- One-time meetings ----
const oneTime: Note[] = [
  once('Incident review: checkout outage', 0, [h('Daniel'), h('Priya'), h('Maya')],
    `# What happened\nCheckout returned errors for 22 minutes after a config change.\n\n# Why it took 22 minutes\n- The alert went to an old channel\n- Rollback needed a manual step\n\n# Follow-ups\n- [ ] Move checkout alerts to #on-call\n- [ ] Make rollback one command\n\n@daniel to write the public summary. #platform`),
  once('Coffee with Jo', 1, [h('Jo')], 'Frontend role: Jo can start sourcing next week. Wants a short note on what the team is like.\nShe recommends a take-home under two hours.'),
  once('Vendor call: payments provider', 3, [h('Priya')], '## Pricing\nVolume discount from 50k transactions a month.\n\n## Questions for them\n1. Payouts in EUR?\n2. Webhook retries: how many, how long?\n\nThey’ll send the contract on Monday.'),
  once('Interview: frontend candidate', 5, [h('Tom'), h('Jo')], 'Strong on React and accessibility. Weaker on testing.\n\n**Verdict:** yes, with a note on testing.\n\n> “I like to ship small and often.”'),
  once('Quarterly planning', 8, [h('Maya'), h('Priya'), h('Omar'), h('Lena'), h('Daniel')], '# Bets\n1. Onboarding v2\n2. Billing migration\n3. On-call tooling\n\n# Not this quarter\n- Mobile app redesign\n- Public API v2\n\n#planning'),
  once('Customer call: Acme', 12, [h('Priya'), h('Sam')], 'They export everything to spreadsheets every Monday. They want scheduled exports.\nPain: invoices can’t be split by department.\n\n- [ ] Write up the scheduled exports request'),
  once('Lunch and learn: CRDTs', 17, [], 'How shared editing works without a server picking a winner. Good intro, worth a follow-up on sync in Jot. #ideas'),
  once('Offsite ideas', 26, [h('Maya'), h('Omar')], 'Somewhere reachable by train. Two days, one of them with no laptops.\nIdeas: Bath, Bristol, Brighton.'),
  once('Hiring sync', 33, [h('Jo'), h('Maya')], 'Pipeline: 14 applied, 5 phone screens, 2 onsites. Close the role by mid-January.'),
  once('Security training', 48, [], 'Phishing, password managers, reporting. Quiz passed.'),
  once('Roadmap review', 61, [h('Maya'), h('Priya'), h('Omar')], 'Q4 roadmap agreed. Billing first, then onboarding.'),
  once('Design crit', 75, [h('Omar'), h('Sam'), h('Tom'), h('Lena')], 'Colour contrast on the charts is too low. Labels over legends.'),
];
// Checklist lines in one-time notes become to-dos with the note's tag (as Jot would link them).
for (const note of oneTime) {
  note.body = note.body.replace(/^- \[ \] (.+)$/gm, (_, text: string) => {
    const t = todo(`${text} #${note.actionTag}`, {}, Math.round((now - note.createdAt) / DAY));
    return `- [ ] <!-- todo:${t.id} --> ${text}`;
  });
}

// ---- Notes, in folders ----
const col = (name: string, color: string, parent?: string): Collection => ({ id: id(), name, color, createdAt: ago(120), ...(parent ? { parent } : {}) });
const work = col('Work', '#007aff');
const engineering = col('Engineering', '#007aff', work.id);
const interviews = col('Interviews', '#007aff', engineering.id);
const personal = col('Personal', '#34a853');
const recipes = col('Recipes', '#34a853', personal.id);
const travel = col('Travel', '#34a853', personal.id);
const reading = col('Reading', '#ff9500');
const collections = [work, engineering, interviews, personal, recipes, travel, reading];
const page = (title: string, collection: string, daysAgo: number, body: string): Note => ({ id: id(), title, body, collection, createdAt: ago(daysAgo + 3), updatedAt: ago(daysAgo) });
const pages: Note[] = [
  page('Ideas', TOP, 2, '- Weekly digest of open actions per meeting\n- Dark mode? (no)\n- Export a meeting to PDF\n\n#ideas'),
  page('Welcome to Jot', TOP, 40, '# Welcome\nTo-dos, meetings and notes, kept as markdown in a folder.\n\n## Try\n- Press ⌘K to go anywhere\n- Type #tag in a to-do to group it\n- Write @name to mention someone'),
  page('Weekly planning', work.id, 3, '# This week\n- Ship onboarding v2 screens\n- Calibration notes\n- Q1 bets doc\n\n# Not this week\n- Metrics dashboard'),
  page('Team norms', work.id, 30, '## Meetings\n- Agenda the day before\n- Notes in Jot, actions with owners\n\n## Reviews\nAsk questions, don’t give orders.'),
  page('On-call runbook', engineering.id, 6, '# When the pager goes\n1. Acknowledge within 5 minutes\n2. Check the status page\n3. Post in #on-call\n\n# Rollback\n```\n./scripts/rollback.sh checkout\n```'),
  page('Git shortcuts', engineering.id, 45, '| Command | What it does |\n| --- | --- |\n| `git switch -` | Back to the last branch |\n| `git commit --fixup` | A fix for an earlier commit |\n| `git rebase -i --autosquash` | Fold the fixups in |'),
  page('Architecture notes', engineering.id, 14, '## Services\n- **api**: the public API\n- **billing**: invoices, payouts\n- **search**: the index, rebuilt nightly\n\n> Keep services boring.'),
  page('Frontend interview questions', interviews.id, 9, '1. Build a to-do list with keyboard support\n2. Talk through making it accessible\n3. How would you test it?'),
  page('Scorecard', interviews.id, 9, '- Code quality\n- Communication\n- Testing\n- Product sense'),
  page('Sourdough', recipes.id, 12, '500g flour, 350g water, 100g starter, 10g salt.\n\n## Method\n- Bulk 5h at 24°C, fold every 30 min for the first 2h\n- Cold proof overnight\n- Bake 250°C, 20 min lid on, 25 off'),
  page('Ramen', recipes.id, 50, 'Tonkotsu takes 12 hours. Shoyu is a weeknight.\n\n- [ ] Buy kombu'),
  page('Lisbon ideas', travel.id, 2, 'Alfama at sunset, LX Factory on Sunday, day trip to Sintra (go early).\n\n## Eat\n- Taberna da Rua das Flores\n- Time Out Market for lunch\n\n#lisbon'),
  page('Japan 2027', travel.id, 60, 'Spring, for the cherry blossom. Tokyo, Kyoto, Naoshima.'),
  page('The Design of Everyday Things', reading.id, 20, '## Ideas worth keeping\n- Affordances and signifiers\n- Errors are design problems\n\n> “If an error is possible, someone will make it.”'),
  page('Shape Up', reading.id, 70, 'Appetite, not estimates. Six-week cycles, two-week cool-down.'),
];

// ---- Plain to-dos: due today, overdue, in progress, later, someday; and some done for the Logbook ----
todo('Reply to Sam about the roadmap #platform', { due: addDays(0) }, 2);
todo('Book dentist appointment', { due: addDays(-2) }, 6);
todo('Review the settings page designs #design', { startedAt: ago(1, 14) }, 4);
todo('Prep slides for the all-hands #platform', { due: addDays(0), dueTime: '15:00' }, 3);
todo('Water the plants #home', { due: addDays(1) }, 1);
todo('Renew car insurance', { due: addDays(6), dueTime: '17:00', remind: '1d' }, 10);
todo('Check in for flight #lisbon', { due: addDays(9) }, 5);
todo('Find a pastéis de nata spot #lisbon', {}, 5);
todo('Pack adapter and charger #lisbon', {}, 5);
todo('Fix the squeaky door #home', {}, 20);
todo('Read “Shape Up” again', {}, 30);
todo('Try the new ramen place', {}, 14);
for (const [title, done] of [
  ['Send invoice for November', 1], ['Renew passport', 3], ['Book the offsite venue', 4], ['Update the team page', 6],
  ['Set up the new laptop', 9], ['Reply to the conference invite', 12],
] as [string, number][]) todo(title, { done: true, doneAt: ago(done, 17) }, done + 3);

const data: Data = {
  people,
  todos,
  notes: [...oneToOnes, ...regular, ...oneTime, ...pages],
  collections,
  trash: [],
  space: { color: '#5856d6', icon: 'folder', meetingsPage: true },
};

// ---- Write it ----
// Run from the repo (npm run seed:dev), like the dev server, which reads the same folder.
const root = resolve(process.env.JOT_FOLDER || join(process.cwd(), 'dev-folder'));
if (!existsSync(root)) mkdirSync(root, { recursive: true });
const isJotFile = (p: string) =>
  p === 'todos.md' || /^(notes|people)\/[^/]+\.md$/.test(p) || /^recurring\/[^/]+\/[^/]+\.md$/.test(p) || /^pages\/(?:[^/]+\/)*[^/]+\.md$/.test(p) || /^scratch\/[^/]+\.md$/.test(p) || /^whiteboards\/[^/]+\.md$/.test(p) || /^\.jot\/[^/]+\.json$/.test(p);
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [relative(root, p)];
  });
let removed = 0;
for (const p of walk(root)) if (isJotFile(p)) (rmSync(join(root, p)), removed++);
const files = toFiles(data);
for (const [p, text] of files) {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), text);
}
console.log(`${root}: replaced ${removed} files with ${files.size} (${people.length} people, ${data.notes.length} notes, ${todos.length} to-dos)`);
