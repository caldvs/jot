# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A web UI built with React and CodeMirror, shipped as a macOS desktop app through Tauri. Its design language must follow macOS conventions; see Brand Commitments.)

## Users

One person: the owner, using it at work on a work Mac. It's a personal tool for keeping meeting notes, 1:1s, to-dos, wins and reference notes in one place. Jot isn't built for other users or teams, and no one else is planned.

## Product Purpose

Jot holds a working day in one app: what to do, what was said in meetings and who it involved, what got done, and the knowledge worth keeping. Success means things are captured in the moment and nothing gets lost between a meeting and the to-do it produced. Later, the work done is easy to show.

## Positioning

- **Everything in one local folder.** Notes, meetings, to-dos, people and wins live in one app as plain Markdown files in a folder on the Mac that the owner controls. There's no account, no sync and no lock-in.
- **Meetings feed the rest.** Meeting notes, 1:1s and people link straight into to-dos and the What I Did record, instead of sitting apart from them as they would in separate tools such as Notion, Apple Notes or Things.

## Operating Context

- Used during and between meetings on a work device, often while listening or talking, so capture has to be quick.
- Recurring meetings and 1:1s are recurring notes: each occurrence is a new dated entry, with the people who were there.
- What I Did and Wins are kept as a record of work, for review time.
- The data is a folder of Markdown files with frontmatter:
  - `pages/<Folder>/` for knowledge notes, which can nest folders;
  - separate files for meetings, to-dos, people, templates and trash.

## Capabilities and Constraints

- Sections:
  - **Today:** the day's view.
  - **To-Dos.**
  - **Meetings:** notes with no folder.
  - **What I Did.**
  - **Notes:** a folder tree of knowledge pages, organised for storing knowledge, with no to-do counts.
  - **People.**
  - **Logbook.**
  - **Templates.**
  - **Trash.**
- In the editor you can mention someone with @, add a #tag and use a / menu, and there's a formatting toolbar. You can add tables, pictures and links, and set reminders.
- **Local only:** no cloud, sync, accounts or network features. The mobile app and cloud sync were removed on purpose.
- Built only for macOS work devices.

## Brand Commitments

- The name is **Jot**.
- **It must feel like a Mac app:** follow macOS conventions (sidebar, toolbar, menus, controls and behaviour), not web-app patterns.
- **It must stay local:** no feature may depend on the cloud or a network service.

## Evidence on Hand

- Sample data: `dev-folder/` (sample notes sorted into the Work, Personal and Jot folders).
- Design mockups: `mockups/`.
- There are no users, testimonials or metrics, and none should be invented.

## Product Principles

1. **Capture beats organising.** Getting something down in a second comes first. Sorting it can come later.
2. **One connected day.** A meeting, its people, its to-dos and the record of what got done are one thread, not separate apps.
3. **The owner's files.** Data stays as plain Markdown in a folder on the owner's Mac and never leaves the device.
4. **Show the work.** Wins and What I Did should make it easy to say what was done.
5. **A native Mac tool, not a website.** It should behave and feel like it belongs on macOS.
