import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";

// A dish that comes in several kinds (a soft drink: Pepsi, 7up…): adding it asks which one first.
// The choice goes into the dish's name, « Liqueur en canette (Ginger ale) », so it shows on the
// cart, the order, the kitchen board and the ticket.

export const withChoice = (name: string, choice: string) => `${name} (${choice})`;

type Ask = { title: string; choices: string[]; onPick: (choice: string) => void };

/** [ask, element]: put the element in the page, call ask() to open the picker. */
export function useChoicePicker(labels: { title: string; cancel: string }): [(a: Ask) => void, ReactNode] {
  const [asking, setAsking] = useState<Ask | null>(null);

  useEffect(() => {
    if (!asking) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAsking(null);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [asking]);

  const element = (
    <AnimatePresence>
      {asking && (
        <motion.div
          key="choice"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[120] flex items-end justify-center bg-night/50 p-4 sm:items-center"
          onClick={() => setAsking(null)}
          data-lenis-prevent
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="choice-title"
            initial={{ y: 16, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 16, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white p-5 text-ink shadow-xl"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-ink/45">{labels.title}</p>
            <h2 id="choice-title" className="mt-1 font-display text-xl font-bold leading-tight">
              {asking.title}
            </h2>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {asking.choices.map((c) => (
                <button
                  key={c}
                  onClick={() => {
                    asking.onPick(c);
                    setAsking(null);
                  }}
                  className="rounded-xl border border-ink/15 px-3 py-3 text-left text-sm font-bold transition-colors hover:border-red-600 hover:bg-red-600 hover:text-snow active:scale-[0.98]"
                >
                  {c}
                </button>
              ))}
            </div>
            <button onClick={() => setAsking(null)} className="mt-3 w-full rounded-full py-2.5 text-sm font-bold text-ink/55 hover:bg-ink/5">
              {labels.cancel}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return [setAsking, element];
}
