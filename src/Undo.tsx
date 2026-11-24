import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Offer = { id: number; text: string; undo?: () => void };
const UndoContext = createContext<(text: string, undo?: () => void) => void>(() => {});

/** Call after a delete: shows "text · Undo" for a few seconds. ⌘Z also undoes while it's showing.
 *  Without an undo it's just a short notice ("Copied"). */
export const useOfferUndo = () => useContext(UndoContext);

const SHOW_MS = 8000;

export function UndoProvider({ children }: { children: ReactNode }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const timer = useRef<number>();
  const n = useRef(0);

  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current);
    setOffer(null);
  }, []);
  const arm = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOffer(null), SHOW_MS);
  }, []);
  const offerUndo = useCallback(
    (text: string, undo?: () => void) => {
      setOffer({ id: ++n.current, text, undo });
      if (undo) arm();
      else {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOffer(null), 2200);
      }
    },
    [arm],
  );
  const run = useCallback(() => {
    offer?.undo?.();
    dismiss();
  }, [offer, dismiss]);

  useEffect(() => {
    if (!offer?.undo) return;
    const onKey = (e: KeyboardEvent) => {
      // In a text field ⌘Z undoes typing, as usual; elsewhere it undoes the delete.
      const el = document.activeElement;
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !typing) {
        e.preventDefault();
        run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [offer, run]);

  return (
    <UndoContext.Provider value={offerUndo}>
      {children}
      {offer && (
        <div
          key={offer.id}
          className="toast"
          role="status"
          onMouseEnter={() => window.clearTimeout(timer.current)}
          onMouseLeave={arm}
        >
          <span className="toast-text">{offer.text}</span>
          {offer.undo && (
            <button type="button" className="toast-undo" onClick={run}>
              Undo
            </button>
          )}
          <button type="button" className="toast-close" aria-label="Dismiss" onClick={dismiss}>
            ×
          </button>
        </div>
      )}
    </UndoContext.Provider>
  );
}
