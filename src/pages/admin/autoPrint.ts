import { useEffect, useState } from "react";
import { list, onStoreChange, orderRounds } from "../../lib/demoStore";
import { printTicket } from "../../lib/ticket";

// Automatic ticket printing, switched on per device (the computer next to the kitchen
// printer): every new order prints its ticket, and every round added to an order later
// prints a ticket of its own. Orders already there when it is switched on don't print,
// and what was printed is remembered, so a reload never prints twice.
//
// A web page can't skip the print dialog by itself: for tickets to come out with no
// click, open the panel on that computer in Chrome started with --kiosk-printing.

const ON_KEY = "patatheque-autoprint";
const DONE_KEY = "patatheque-autoprint-done";
const CHANGE = "patatheque-autoprint-change";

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
    // Storage blocked: the switch lasts until reload.
  }
}

/** What would print now: each new order, and each round added later ("id+n"). */
function printable() {
  return list("orders").flatMap((o) =>
    orderRounds(o)
      .filter((r) => r.status === "nouvelle")
      .map((r) => ({ key: r.key, order: o, round: r })),
  );
}

export function useAutoPrintSwitch() {
  const [on, setOn] = useState(() => read(ON_KEY, false));
  useEffect(() => {
    const sync = () => setOn(read(ON_KEY, false));
    window.addEventListener(CHANGE, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGE, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const set = (value: boolean) => {
    // Switching on: what is already on the board counts as printed.
    if (value) write(DONE_KEY, [...new Set([...read<string[]>(DONE_KEY, []), ...printable().map((p) => p.key)])].slice(-500));
    write(ON_KEY, value);
    window.dispatchEvent(new Event(CHANGE));
  };
  return [on, set] as const;
}

/** Runs in the panel: prints what comes in while this device has automatic printing on. */
export function useAutoPrint() {
  const [on] = useAutoPrintSwitch();
  useEffect(() => {
    if (!on) return;
    const queue: (() => void)[] = [];
    let busy = false;
    const next = () => {
      const job = queue.shift();
      if (!job) return void (busy = false);
      busy = true;
      job();
      // A moment between tickets so each print job goes through on its own.
      window.setTimeout(next, 2500);
    };
    const check = () => {
      const done = new Set(read<string[]>(DONE_KEY, []));
      const waiting = printable().filter((p) => !done.has(p.key));
      if (!waiting.length) return;
      for (const p of waiting) done.add(p.key);
      write(DONE_KEY, [...done].slice(-500));
      // Older than 15 minutes (this computer was off or closed): not printed in a pile now.
      const fresh = waiting.filter((p) => Date.now() - Date.parse(p.round.at) < 15 * 60_000);
      for (const p of fresh) queue.push(() => printTicket(p.order, p.round.n > 0 ? p.round : undefined));
      if (!busy) next();
    };
    // Checked a moment after each change, once the orders list is up to date.
    return onStoreChange(() => window.setTimeout(check, 0));
  }, [on]);
}
