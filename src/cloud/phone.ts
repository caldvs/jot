/**
 * The phone app's folder: one space (a folder in Jot's Dropbox app folder, Personal to start) kept on the
 * phone. Switching space reloads the app on the other one, as on the Mac.
 */
import { dropbox } from './dropbox';
import { createReplica, idbStore, type Replica } from './replica';

const SPACE_KEY = 'jot.space';
export const currentSpace = () => localStorage.getItem(SPACE_KEY) || 'Personal';
export function switchSpace(name: string) {
  localStorage.setItem(SPACE_KEY, name);
  location.reload();
}

let replica: Replica | null = null;
export function cloudFolder(): Replica {
  if (!replica) {
    const space = currentSpace();
    replica = createReplica(dropbox(space), idbStore(), `dropbox:${space.toLowerCase()}`);
  }
  return replica;
}
