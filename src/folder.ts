/** Where Jot's files live: the Rust side in the Mac app, the dev server in a browser (npm run dev). */
export type Folder = {
  path(): Promise<string>;
  read(): Promise<[string, string][]>;
  write(changes: [string, string | null][]): Promise<void>;
  reveal(): Promise<void>;
  /** The old Todos app's folder and its files, if it has one. */
  oldTodos(): Promise<[string, [string, string][]] | null>;
};

type Internals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
const tauri = (window as unknown as { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__;

const viaTauri = (t: Internals): Folder => ({
  path: () => t.invoke('folder_path') as Promise<string>,
  read: () => t.invoke('read_folder') as Promise<[string, string][]>,
  write: (changes) => t.invoke('write_folder', { changes }) as Promise<void>,
  reveal: () => t.invoke('reveal_folder') as Promise<void>,
  oldTodos: () => t.invoke('old_todos_folder') as Promise<[string, [string, string][]] | null>,
});

const get = async <T>(url: string): Promise<T> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(await r.text());
  return r.json();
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
};

/** null in a plain built page with no server behind it: Jot then keeps data in local storage. */
export const folder: Folder | null = tauri ? viaTauri(tauri) : import.meta.env.DEV ? viaDevServer : null;
