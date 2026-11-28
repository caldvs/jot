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
import { Scratch, isScratchWindow } from './Scratch';

const capture = isCaptureWindow();
const scratch = isScratchWindow();
const popup = capture || scratch;
startOpening();
if (!popup) scrollbarsOnScroll();

// In the Mac app the window is transparent with vibrancy, and macOS draws the real traffic lights.
const tauri = (window as unknown as { __TAURI_INTERNALS__?: Parameters<typeof enableWindowDrag>[0] }).__TAURI_INTERNALS__;
if (tauri) {
  document.documentElement.classList.add('native');
  if (!popup) enableWindowDrag(tauri);
}
if (capture) document.documentElement.classList.add('capture-page');
if (scratch) document.documentElement.classList.add('scratch-page');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {capture ? (
      <Capture />
    ) : scratch ? (
      <Scratch />
    ) : (
      <UndoProvider>
        <App />
        <SpaceCurtain />
      </UndoProvider>
    )}
  </StrictMode>,
);
