// Some modules reach for the browser's window as they load (summary.ts through NoteImage.tsx). Checks run in node,
// so they get an empty one. Import this first.
(globalThis as { window?: unknown }).window ??= globalThis;
