import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { UndoProvider } from '../Undo';
import '../styles.css';
import '../spaces.css';
import './gallery.css';
import { Gallery } from './Gallery';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UndoProvider>
      <Gallery />
    </UndoProvider>
  </StrictMode>,
);
