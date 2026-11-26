import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { UndoProvider } from './Undo';
import './styles.css';
import { startOpening } from './opening';
import { enableWindowDrag } from './windowDrag';
import { scrollbarsOnScroll } from './scrollbars';
import { Capture, isCaptureWindow } from './Capture';
import { SpaceCurtain } from './SpaceCurtain';

const capture = isCaptureWindow();
startOpening();
if (!capture) scrollbarsOnScroll();

// In the Mac app the window is transparent with vibrancy, and macOS draws the real traffic lights.
const tauri = (window as unknown as { __TAURI_INTERNALS__?: Parameters<typeof enableWindowDrag>[0] }).__TAURI_INTERNALS__;
if (tauri) {
  document.documentElement.classList.add('native');
  if (!capture) enableWindowDrag(tauri);
}
if (capture) document.documentElement.classList.add('capture-page');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {capture ? (
      <Capture />
    ) : (
      <UndoProvider>
        <App />
        <SpaceCurtain />
      </UndoProvider>
    )}
  </StrictMode>,
);
