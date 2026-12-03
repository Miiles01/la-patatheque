import { useEffect, useState } from "react";
import { list, onStoreChange, orderRounds, updateRound, type Order, type Round, type Stored } from "../../lib/demoStore";
import { printTicket, printWithRawBT, type PaperWidth } from "../../lib/ticket";

// Kitchen tickets, set per device (the tablet next to the printer), from the printer icon in
// Commandes:
// · when: never, when an order is opened (tapping it also accepts it), or as soon as it arrives;
// · how: the browser's print window, or the RawBT app (Android tablet + Bluetooth printer),
//   which prints straight away with no dialog;
// · paper: 80 or 58 mm.
// Each round prints once, whichever device prints it (saved on the order); « Réimprimer »
// prints it again when the paper ran out.

export type PrintMode = "off" | "open" | "arrival";
export type PrintMethod = "browser" | "rawbt";
export type PrintSettings = { mode: PrintMode; method: PrintMethod; paper: PaperWidth };

const KEY = "patatheque-print";
const OLD_ON_KEY = "patatheque-autoprint"; // earlier on/off switch (= print on arrival)
const DONE_KEY = "patatheque-autoprint-done";
const CHANGE = "patatheque-print-change";
const DEFAULTS: PrintSettings = { mode: "off", method: "browser", paper: 80 };

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the setting lasts until reload.
  }
}

export function getPrintSettings(): PrintSettings {
  const saved = read<Partial<PrintSettings> | null>(KEY, null);
  if (saved) return { ...DEFAULTS, ...saved };
  return { ...DEFAULTS, mode: read(OLD_ON_KEY, false) ? "arrival" : "off" };
}

/** What would print on arrival: each new order, and each round added later ("id+n"). */
function printable() {
  return list("orders").flatMap((o) =>
    orderRounds(o)
      .filter((r) => r.status === "nouvelle")
      .map((r) => ({ key: r.key, order: o, round: r })),
  );
}

export function usePrintSettings() {
  const [settings, setSettings] = useState(getPrintSettings);
  useEffect(() => {
    const sync = () => setSettings(getPrintSettings());
    window.addEventListener(CHANGE, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGE, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const set = (patch: Partial<PrintSettings>) => {
    const next = { ...getPrintSettings(), ...patch };
    // Switching to « on arrival »: what is already on the board counts as printed.
    if (patch.mode === "arrival") write(DONE_KEY, [...new Set([...read<string[]>(DONE_KEY, []), ...printable().map((p) => p.key)])].slice(-500));
    write(KEY, next);
    window.dispatchEvent(new Event(CHANGE));
  };
  return [settings, set] as const;
}

/** Prints one round (an « Ajout » on its own) or, without a round, the whole order. */
export function printOrder(o: Stored<Order>, round?: Round) {
  const { method, paper } = getPrintSettings();
  const r = round && round.n > 0 ? round : undefined;
  if (method === "rawbt") printWithRawBT(o, r, paper);
  else printTicket(o, r, paper);
}

/** A round's ticket came out: no device prints it again by itself. */
function markPrinted(o: Stored<Order>, r: Round) {
  updateRound(o, r.n, { printedAt: new Date().toISOString() });
}

// One print job at a time, a moment apart, so each ticket goes through on its own.
const queue: (() => void)[] = [];
let busy = false;
function enqueue(job: () => void) {
  queue.push(job);
  if (busy) return;
  const next = () => {
    const j = queue.shift();
    if (!j) return void (busy = false);
    busy = true;
    j();
    window.setTimeout(next, 2500);
  };
  next();
}

/**
 * The kitchen taps an order to open it: each new round in it is accepted (it turns to
 * « En préparation »), and on a device set to print on opening, each round not printed yet
 * prints, once.
 */
export function openedInKitchen(o: Stored<Order>, rounds: Round[]) {
  const { mode } = getPrintSettings();
  for (const r of rounds) {
    if (r.status === "nouvelle") updateRound(o, r.n, { status: "preparation" });
    if (mode === "open" && !r.printedAt) {
      enqueue(() => printOrder(o, r));
      markPrinted(o, r);
    }
  }
}

/** Runs in the panel: on a device set to print on arrival, prints what comes in. */
export function useAutoPrint() {
  const [{ mode }] = usePrintSettings();
  useEffect(() => {
    if (mode !== "arrival") return;
    const check = () => {
      const done = new Set(read<string[]>(DONE_KEY, []));
      const waiting = printable().filter((p) => !done.has(p.key) && !p.round.printedAt);
      if (!waiting.length) return;
      for (const p of waiting) done.add(p.key);
      write(DONE_KEY, [...done].slice(-500));
      // Older than 15 minutes (this device was off or closed): not printed in a pile now.
      for (const p of waiting.filter((p) => Date.now() - Date.parse(p.round.at) < 15 * 60_000)) {
        enqueue(() => printOrder(p.order, p.round));
        markPrinted(p.order, p.round);
      }
    };
    // Checked a moment after each change, once the orders list is up to date.
    return onStoreChange(() => window.setTimeout(check, 0));
  }, [mode]);
}
