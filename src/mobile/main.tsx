/** The phone app's start: see plans/web-app.md. Built by vite.phone.config.ts. */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Mobile } from './Mobile';
import { cloudFolder } from '../cloud/phone';
import { finishSignIn, signedIn } from '../cloud/dropbox';
import './mobile.css';

const replica = cloudFolder();
// Sync when the app comes back to the front or the signal returns, and every 30 s while it's open.
// (iOS web apps get no background sync: what's typed is kept on the phone until then.)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') window.dispatchEvent(new Event('focus'));
  else window.dispatchEvent(new Event('blur')); // saves anything typed straight away
});
window.addEventListener('online', () => signedIn() && void replica.sync());
setInterval(() => signedIn() && document.visibilityState === 'visible' && void replica.sync(), 30_000);

// Ask iOS not to clear the copy kept on the phone when space runs low.
void navigator.storage?.persist?.();
if ('serviceWorker' in navigator && !import.meta.env.DEV) void navigator.serviceWorker.register('/sw.js');

const root = createRoot(document.getElementById('root')!);
// Back from Dropbox's sign-in page: finish signing in before anything reads the folder.
finishSignIn()
  .catch((e) => alert(`Couldn't connect Dropbox: ${e instanceof Error ? e.message : e}`))
  .finally(() =>
    root.render(
      <StrictMode>
        <Mobile />
      </StrictMode>,
    ),
  );
