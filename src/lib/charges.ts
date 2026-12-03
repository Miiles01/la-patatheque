import { useMemo } from "react";
import { createStore } from "./store";

// Taxes and extra fees added to an order's bill, set up in the admin (Paramètres → Taxes et frais).
// Québec's TPS (5 %) and TVQ (9,975 %) are on by default; the restaurant can change them or add fees. Each active charge is a percentage of the amount after the discount; the server works
// them out again when the order comes in.

export type Charge = {
  id: string;
  /** What the bill says, e.g. "TPS", "TVQ", "Frais de service". */
  name: string;
  kind: "tax" | "fee";
  percent: number;
  enabled: boolean;
};

// Québec sales taxes. (The first one keeps the id "iva" it had in earlier saves, so a
// restaurant's saved list still lines up with it; only its name and rate changed.)
export const DEFAULT_CHARGES: Charge[] = [
  { id: "iva", name: "TPS", kind: "tax", percent: 5, enabled: true },
  { id: "tvq", name: "TVQ", kind: "tax", percent: 9.975, enabled: true },
];

export const chargesStore = createStore<Charge[]>("patatheque-demo-charges", () => DEFAULT_CHARGES);

export type ChargeLine = { id: string; name: string; percent: number; amount: number };

export const activeCharges = (list: Charge[]) => list.filter((c) => c.enabled && c.percent > 0 && c.name.trim() !== "");

/** The lines to add under a base amount (subtotal after discount) and the total with them. */
export function computeCharges(base: number, list: Charge[]): { lines: ChargeLine[]; total: number } {
  const lines = activeCharges(list).map((c) => ({ id: c.id, name: c.name.trim(), percent: c.percent, amount: Math.round(base * c.percent) / 100 }));
  const total = Math.round((base + lines.reduce((n, l) => n + l.amount, 0)) * 100) / 100;
  return { lines, total };
}

export function useCharges() {
  const list = chargesStore.use();
  return useMemo(() => activeCharges(list), [list]);
}
