
/** Where Jot's files live: the Rust side in the Mac app, the dev server in a browser (npm run dev). */
export type Folder = {
  path(): Promise<string>;
  read(): Promise<[string, string][]>;
  write(changes: [string, string | null][]): Promise<void>;
  reveal(): Promise<void>;
  /** The Mac's folder picker (not in the browser): where you'd like Jot to keep your notes. null if cancelled. */
  pick?(): Promise<Picked | null>;
  /** Switches to that folder from now on; `bring` copies your notes there first. */
  use?(path: string, bring: boolean): Promise<void>;
  /** Every space Jot knows (the Mac app only): its folder and the text of its .jot/space.json, if it has one. */
  spaces?(): Promise<[string, string | null][]>;
  /** Takes a space off the list; its folder is left alone. */
  forget?(path: string): Promise<void>;
  /** The old Todos app's folder and its files, if it has one. */
  oldTodos(): Promise<[string, [string, string][]] | null>;
  /** An image in attachments/ as something an <img> can show. */
  imageUrl(path: string): Promise<string>;
  saveImage(path: string, base64: string): Promise<void>;
  /** Copies [from, to] files out of another folder (the old Todos one) into attachments/. */
  copyIn(fromRoot: string, files: [string, string][]): Promise<void>;
  /**
   * Copies pictures from outside attachments/ into it (see bringInPictures.ts): each `from` is a path from the Jot
   * folder, or `name:` and a file name to look for near it. Returns where each one landed, or null if not found.
   */
  bringIn(items: [string, string][]): Promise<(string | null)[]>;
  /*
   * Files a note links to (see fileLinks.ts). A path is `~/…`, `/…`, or from the Jot folder (`attachments/x.pdf`).
   * Only documents, pictures and folders open: never an app or a script.
   */
  /** Opens a linked file in its own app (a PDF in Preview), or a folder in Finder. */
  openFile(path: string): Promise<void>;
  /** Shows a linked file in Finder. */
  revealFile(path: string): Promise<void>;
  /** Whether it's there, and its full path, size and date. */
  fileInfo(path: string): Promise<FileInfo>;
  /** A small Quick Look picture of it (a PDF's first page) that an <img> can show, or null. */
  filePreview(path: string, size: number): Promise<string | null>;
  /** Saves a dropped file into attachments/ under its own name; returns its path there. */
  saveAttachment(name: string, base64: string): Promise<string>;
  /** The Mac's file picker (not in the browser): full paths of the files to link, where they are. */
  pickFiles?(): Promise<string[]>;
  /** The home folder, so links can be written as `~/…`. */
  home(): Promise<string>;
};

export type FileInfo = { path: string; exists: boolean; dir: boolean; size: number; modified: number };

export type Picked = { path: string; hasNotes: boolean; hasSpace?: boolean; same: boolean };

type Internals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
const tauri = (window as unknown as { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__;

const viaTauri = (t: Internals): Folder => ({
  path: () => t.invoke('folder_path') as Promise<string>,
  read: () => t.invoke('read_folder') as Promise<[string, string][]>,
  write: (changes) => t.invoke('write_folder', { changes }) as Promise<void>,
  reveal: () => t.invoke('reveal_folder') as Promise<void>,
  pick: () => t.invoke('pick_folder') as Promise<Picked | null>,
  use: (path, bring) => t.invoke('use_folder', { path, bring }) as Promise<void>,
  spaces: () => t.invoke('list_spaces') as Promise<[string, string | null][]>,
  forget: (path) => t.invoke('forget_space', { path }) as Promise<void>,
  oldTodos: () => t.invoke('old_todos_folder') as Promise<[string, [string, string][]] | null>,
  imageUrl: (path) => t.invoke('read_image', { path }) as Promise<string>,
  saveImage: (path, data) => t.invoke('save_image', { path, data }) as Promise<void>,
  copyIn: (fromRoot, files) => t.invoke('copy_into_folder', { fromRoot, files }) as Promise<void>,
  bringIn: (items) => t.invoke('bring_in_images', { items }) as Promise<(string | null)[]>,
  openFile: (path) => t.invoke('open_file', { path }) as Promise<void>,
  revealFile: (path) => t.invoke('reveal_file', { path }) as Promise<void>,
  fileInfo: (path) => t.invoke('file_info', { path }) as Promise<FileInfo>,
  filePreview: (path, size) => t.invoke('file_preview', { path, size }) as Promise<string | null>,
  saveAttachment: (name, data) => t.invoke('save_attachment', { name, data }) as Promise<string>,
  pickFiles: () => t.invoke('pick_files') as Promise<string[]>,
  home: () => t.invoke('home_folder') as Promise<string>,
});

const get = async <T>(url: string): Promise<T> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(await r.text());
  return r.json();
};
const post = async (url: string, body: unknown) => {
  const r = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
  if (!r.ok) throw new Error(await r.text());
};
const viaDevServer: Folder = {
  path: () => get('/__jot/path'),
  read: () => get('/__jot/read'),
  write: async (changes) => {
    const r = await fetch('/__jot/write', { method: 'POST', body: JSON.stringify(changes) });
    if (!r.ok) throw new Error(await r.text());
  },
  reveal: () => get('/__jot/reveal'),
  oldTodos: () => get('/__jot/old'),
  imageUrl: async (path) => `/__jot/image?path=${encodeURIComponent(path)}`,
  saveImage: (path, data) => post('/__jot/save-image', { path, data }),
  copyIn: (fromRoot, files) => post('/__jot/copy-in', { fromRoot, files }),
  bringIn: async (items) => {
    const r = await fetch('/__jot/bring-in', { method: 'POST', body: JSON.stringify(items) });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },
  openFile: (path) => get(`/__jot/open-file?path=${encodeURIComponent(path)}`),
  revealFile: (path) => get(`/__jot/reveal-file?path=${encodeURIComponent(path)}`),
  fileInfo: (path) => get(`/__jot/file-info?path=${encodeURIComponent(path)}`),
  filePreview: async (path, size) => {
    const r = await fetch(`/__jot/file-preview?path=${encodeURIComponent(path)}&size=${size}`);
    if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) return null;
    return URL.createObjectURL(await r.blob());
  },
  saveAttachment: async (name, data) => {
    const r = await fetch('/__jot/save-attachment', { method: 'POST', body: JSON.stringify({ name, data }) });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },
  home: () => get('/__jot/home'),
};

/**
 * null in a plain built page with no server behind it: Jot then keeps data in local storage. Jot is local only:
 * the folder is on this computer, and nothing syncs it anywhere.
 */
export const folder: Folder | null = tauri ? viaTauri(tauri) : import.meta.env.DEV ? viaDevServer : null;
