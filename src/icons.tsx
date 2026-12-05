import type { SVGProps } from 'react';

const I = ({ children, ...p }: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {children}
  </svg>
);

export const Calendar = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </I>
);
export const Logbook = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <rect x="4.5" y="3.5" width="15" height="17" rx="3" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </I>
);
export const Note = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M14.5 3.5H7a2.5 2.5 0 0 0-2.5 2.5v12A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5V8.5Z" />
    <path d="M14.5 3.5v5h5M8.5 13h7M8.5 16.5h4.5" />
  </I>
);
/** A meeting's settings (who, when it repeats): two sliders. */
export const Sliders = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M4 7.5h9.5M18.5 7.5H20M4 16.5h1.5M10.5 16.5H20" />
    <circle cx="16" cy="7.5" r="2.5" />
    <circle cx="8" cy="16.5" r="2.5" />
  </I>
);
export const More = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </I>
);
export const Hash = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M9.5 4 8 20M16 4l-1.5 16M4.5 9h16M3.5 15h16" />
  </I>
);
export const Plus = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M12 5v14M5 12h14" />
  </I>
);
export const Search = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" />
  </I>
);
export const Compose = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M12 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h10a2.5 2.5 0 0 0 2.5-2.5v-5" />
    <path d="M17.6 3.9a1.9 1.9 0 0 1 2.7 2.7L12.5 14.4 9 15l.6-3.5Z" />
  </I>
);
export const Trash = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M4.5 7h15M10 11v6M14 11v6M6 7l1 11.5A2 2 0 0 0 9 20.5h6a2 2 0 0 0 2-2L18 7M9 7V4.5h6V7" />
  </I>
);
export const Check = (p: SVGProps<SVGSVGElement>) => (
  <I {...p} strokeWidth={3}>
    <path d="m5.5 12.5 4 4 9-9" />
  </I>
);
export const Todos = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
    <path d="m8 12.2 2.8 2.8L16.2 9.5" />
  </I>
);
export const Clock = (p: SVGProps<SVGSVGElement>) => (
  <I {...p} strokeWidth={2.2}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </I>
);
export const Repeat = (p: SVGProps<SVGSVGElement>) => (
  <I {...p} strokeWidth={2}>
    <path d="M17 3.5 20 6.5l-3 3" />
    <path d="M4 11.5V10a3.5 3.5 0 0 1 3.5-3.5H20" />
    <path d="M7 20.5 4 17.5l3-3" />
    <path d="M20 12.5V14a3.5 3.5 0 0 1-3.5 3.5H4" />
  </I>
);

export const Folder = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
  </I>
);
export const FolderPlus = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
    <path d="M12 11v5M9.5 13.5h5" />
  </I>
);
/** Someone: a head and shoulders (mention a person). */
export const Person = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 20c.8-3.8 3.6-5.8 7-5.8s6.2 2 7 5.8" />
  </I>
);
/** A paperclip: attach a file or picture. */
export const Paperclip = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="m19 11.5-7.1 7.1a4.5 4.5 0 0 1-6.4-6.4l7.6-7.6a3 3 0 0 1 4.2 4.2l-7.5 7.5a1.5 1.5 0 0 1-2.1-2.1l6.8-6.8" />
  </I>
);
/** An outline: the note's headings, indented. */
export const Outline = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M4.5 6.5h15M8 11.5h11.5M11.5 16.5h8" />
  </I>
);
export const ChevronRight = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="m9.5 6 6 6-6 6" />
  </I>
);
export const People = (p: SVGProps<SVGSVGElement>) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <circle cx="9" cy="8.5" r="3.2" />
    <path d="M3.5 19c.7-3.2 2.9-4.8 5.5-4.8s4.8 1.6 5.5 4.8" />
    <path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.6c1.6.5 2.6 1.9 3 4.4" />
  </svg>
);
export const Sidebar = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
    <path d="M9.5 4.5v15" />
  </I>
);
export const Copy = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
    <path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5" />
  </I>
);
export const Bolt = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M13 3 5 13.5h6L10 21l8-10.5h-6Z" />
  </I>
);
export const Link = (p: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" {...p}>
    <path d="M6.5 9.5l3-3M7 4.5l1.2-1.2a3 3 0 014.3 4.3L11.3 9M9 11.5l-1.2 1.2a3 3 0 01-4.3-4.3L4.7 7" />
  </svg>
);
export const Bell = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14Z" />
    <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
  </I>
);
/** Meetings: two speech bubbles, one behind the other. */
export const Meetings = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M14.5 5.5h-9a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 2.5 2.5H6v3l3.5-3h5a2.5 2.5 0 0 0 2.5-2.5V8a2.5 2.5 0 0 0-2.5-2.5Z" />
    <path d="M17 9h1.5A2.5 2.5 0 0 1 21 11.5v4a2.5 2.5 0 0 1-2.5 2.5H18v2.5l-3-2.5h-2.5" />
  </I>
);
/** A whiteboard: a board on a stand, with a squiggle on it. */
export const Whiteboard = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <rect x="3" y="4" width="18" height="12.5" rx="2.5" />
    <path d="M7 12.5c1.5-3 3-3 4 0s2.5 3 4 0M9 20.5l3-4 3 4" />
  </I>
);
/** A space's icons (Work, Home, Star; Folder is above). */
export const Briefcase = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <rect x="3.5" y="7.5" width="17" height="12" rx="2.5" />
    <path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 12.5h17" />
  </I>
);
export const House = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="M3.5 11 12 4l8.5 7M6 9.5v10h12v-10" />
  </I>
);
/** Now, on the To-Dos list: what you picked to work on today. */
export const Sun = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <circle cx="12" cy="12" r="3.8" />
    <path d="M12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M5.6 18.4l1.3-1.3M17.1 6.9l1.3-1.3" />
  </I>
);
export const Star = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6Z" />
  </I>
);
export const Gear = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
  </I>
);
export const UpDown = (p: SVGProps<SVGSVGElement>) => (
  <I {...p}>
    <path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4" />
  </I>
);
