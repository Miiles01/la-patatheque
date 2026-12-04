import { useEffect, useState } from "react";

// Light by day, dark by night, on the visitor's own clock: the site turns dark at sunset and
// light again at sunrise (Montréal's sun, the restaurant's). The public site always follows it.
// In the admin panel each person can instead keep it always light or always dark (saved on this
// device, for their own account).
// index.html runs a copy of isNight() before the page draws, so it never flashes the wrong colours.

export type ThemeChoice = "auto" | "light" | "dark";

const LAT = 45.65; // Pointe-aux-Trembles
const LON = -73.5;
const rad = Math.PI / 180;

/** Minutes after local midnight of sunrise and sunset, for this date (NOAA approximation). */
export function sunTimes(d = new Date()): [number, number] {
  const start = new Date(d.getFullYear(), 0, 0);
  const day = Math.floor((d.getTime() - start.getTime()) / 86_400_000);
  const g = ((2 * Math.PI) / 365) * (day - 1);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosH = Math.cos(90.833 * rad) / (Math.cos(LAT * rad) * Math.cos(decl)) - Math.tan(LAT * rad) * Math.tan(decl);
  const ha = Math.acos(Math.max(-1, Math.min(1, cosH))) / rad;
  const noon = 720 - 4 * LON - eqTime - d.getTimezoneOffset();
  return [noon - 4 * ha, noon + 4 * ha];
}

export function isNight(d = new Date()) {
  const [rise, set] = sunTimes(d);
  const now = d.getHours() * 60 + d.getMinutes();
  return now < rise || now >= set;
}

const KEY = "patatheque-theme";
const CHANGE = "patatheque-theme-change";

/** The admin's choice for this person, on this device. */
export function getThemeChoice(userId: string | null): ThemeChoice {
  if (!userId) return "auto";
  try {
    const v = localStorage.getItem(`${KEY}:${userId}`);
    return v === "light" || v === "dark" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function setThemeChoice(userId: string, choice: ThemeChoice) {
  try {
    if (choice === "auto") localStorage.removeItem(`${KEY}:${userId}`);
    else localStorage.setItem(`${KEY}:${userId}`, choice);
    // Read by index.html on the next visit to /admin, before the sign-in is known.
    localStorage.setItem(`${KEY}:admin-last`, choice);
  } catch {
    // Storage blocked: the choice lasts until reload.
  }
  window.dispatchEvent(new Event(CHANGE));
}

function apply(dark: boolean) {
  const root = document.documentElement;
  if (root.classList.contains("dark") === dark) return;
  root.classList.add("theme-switching");
  root.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#140d0a" : "#fffaf3");
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
}

/**
 * Keeps <html class="dark"> right: from the clock (checked every minute, so it turns at sunset
 * while the page is open), or from the admin's own choice when `userId` is given.
 */
export function useTheme(userId: string | null = null) {
  const [choice, setChoice] = useState<ThemeChoice>(() => getThemeChoice(userId));
  useEffect(() => {
    const sync = () => setChoice(getThemeChoice(userId));
    sync();
    window.addEventListener(CHANGE, sync);
    return () => window.removeEventListener(CHANGE, sync);
  }, [userId]);
  useEffect(() => {
    const update = () => apply(choice === "dark" || (choice === "auto" && isNight()));
    update();
    if (choice !== "auto") return;
    const id = window.setInterval(update, 60_000);
    return () => window.clearInterval(id);
  }, [choice]);
  return choice;
}
