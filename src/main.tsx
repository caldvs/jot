import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { UndoProvider } from './Undo';
import './styles.css';

// In the Mac app the window is transparent with vibrancy, and macOS draws the real traffic lights.
if ('__TAURI_INTERNALS__' in window) document.documentElement.classList.add('native');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UndoProvider>
      <App />
    </UndoProvider>
  </StrictMode>,
);
