import { restaurant } from "../data/menu";
import { DEFAULT_ORDER_SOUND } from "./sounds";
import { createStore } from "./store";

// Restaurant settings edited from the admin panel (Paramètres).

export type Settings = {
  /**
   * Online ordering for pickup at the counter. Off by default: while off, the site
   * shows no cart, bag or order buttons, and the server refuses orders from it.
   */
  pickup: boolean;
  /** The restaurant delivers. */
  delivery: boolean;
  /** Minimum subtotal before tax for a delivery order. */
  deliveryMinimum: number;
  /** Sound played in Commandes when an order comes in (see lib/sounds); "" = silent. */
  orderSound: string;
  /**
   * Where the site's « Commander » buttons go (Paramètres → Bouton Commander):
   * "site" = order here (cart, pickup at the counter; same as `pickup` on),
   * "menu" = the menu page, just to look,
   * "external" = another ordering page (RestoMenu, delivery app…).
   */
  orderButton: OrderButton;
  /** The external ordering page, and its English version if it has one. */
  externalUrl: string;
  externalUrlEn: string;
};

export type OrderButton = "site" | "menu" | "external";

const DEFAULTS: Settings = {
  pickup: false,
  delivery: false,
  deliveryMinimum: 10,
  orderSound: DEFAULT_ORDER_SOUND,
  orderButton: "external",
  // The restaurant's RestoMenu page, which still took their orders when this site opened.
  externalUrl: restaurant.orderUrl,
  externalUrlEn: restaurant.orderUrl.replace("/fr/", "/en/"),
};
const store = createStore<Partial<Settings>>("patatheque-demo-settings", () => ({}));

// No delivery for now, whatever was saved before. Saves from before the « Bouton Commander »
// choice: pickup on meant ordering on the site. Ordering on the site and `pickup` stay one thing.
const resolve = (saved: Partial<Settings>): Settings => {
  const orderButton = saved.orderButton ?? (saved.pickup ? "site" : DEFAULTS.orderButton);
  return { ...DEFAULTS, ...saved, orderButton, pickup: orderButton === "site", delivery: false };
};

/** Whether customers can order on the site right now. */
export function onlineOrdering() {
  return getSettings().pickup;
}

export function getSettings(): Settings {
  return resolve(store.get());
}

export function saveSettings(patch: Partial<Settings>) {
  store.set({ ...getSettings(), ...patch });
}

export function useSettings() {
  return resolve(store.use());
}
