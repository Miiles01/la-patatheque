import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { LogoMark } from "../components/LogoMark";
import { menuCategories, specials, testimonials } from "../data/menu";
import { asset } from "../lib/asset";
import { PROMO_CODE } from "../lib/cart";
import {
  clear,
  downloadCsv,
  list,
  onStoreChange,
  isDone,
  orderRounds,
  record,
  update,
  updateRound,
  type Collection,
  type Order,
  type OrderLine,
  type OrderStatus,
  type Round,
  type Stored,
} from "../lib/demoStore";
import { live } from "../lib/api";
import { hasAllergy } from "../lib/ticket";
import { Link } from "../lib/router";
import { useLiveSync, useSaveError } from "./admin/live";
import { openedInKitchen, printOrder, useAutoPrint, usePrintSettings, type PrintMode } from "./admin/autoPrint";
import { KitchenBoard, type BoardItem } from "./admin/KitchenBoard";
import { MarketingView } from "./admin/Marketing";
import { NewOrderDialog } from "./admin/NewOrder";
import { Tables } from "./admin/Reservations";
import { ESSENTIALS, essentialsStore, type EssentialId } from "../lib/essentials";
import { addBooking, todayIso } from "../lib/reservations";
import { JobsView } from "./admin/Jobs";
import { MenuEditor } from "./admin/MenuEditor";
import { ReservationsView } from "./admin/Reservations";
import { HoursView, SettingsView } from "./admin/SettingsHours";
import { beforeTax, useSalesHistory, type SalesPeriod, type SalesPoint } from "../lib/salesHistory";
import { Card, EditButton, Empty, inputCls, SectionHead, SegmentedTabs } from "./admin/ui";
import { getThemeChoice, setThemeChoice, useTheme, type ThemeChoice } from "../lib/theme";
import {
  addMember,
  authenticate,
  ensureOwner,
  generatePassword,
  listTeam,
  memberTabs,
  nextEmployeeNumber,
  onTeamChange,
  OWNER_DEMO_PASSWORD,
  OWNER_EMAIL,
  removeMember,
  restoreSession,
  ROLES,
  setPassword,
  setupOwner,
  SHARED_DEMO_PASSWORD,
  SHARED_PROFILES,
  isSharedProfile,
  signOut,
  updateMember,
  type AdminTab,
  type Member,
  type Role,
} from "../lib/team";

// The dashboard is French only: it's for the restaurant staff.
const money = new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" });
const dateTime = new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeStyle: "short" });
const dayLabel = new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric" });

type Tab = AdminTab;

const TABS: { id: Tab; label: string }[] = [
  { id: "dashboard", label: "Tableau de bord" },
  { id: "orders", label: "Commandes" },
  { id: "reservations", label: "Réservations" },
  { id: "menu", label: "Menu" },
  { id: "hours", label: "Horaires" },
  { id: "subscribers", label: "Marketing" },
  { id: "promos", label: "Codes promo" },
  { id: "applications", label: "Candidatures" },
  { id: "catering", label: "Traiteur" },
  // "Contenu du site" (content) is hidden for now; its view stays below for later.
  { id: "settings", label: "Paramètres" },
  { id: "team", label: "Équipe" },
];

const TAB_LABELS = Object.fromEntries(TABS.map((t) => [t.id, t.label])) as Record<string, string>;

function useStore() {
  const newest = <T extends { createdAt: string }>(rows: T[]) => [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const read = () => ({
    orders: newest(list("orders")),
    subscribers: newest(list("subscribers")),
    applications: newest(list("applications")),
    catering: newest(list("catering")),
    events: list("events"),
  });
  const [data, setData] = useState(read);
  useEffect(() => onStoreChange(() => setData(read())), []);
  return data;
}

const SESSION = "patatheque-admin-session"; // sessionStorage: id of the signed-in member

function sessionMember(): Member | null {
  try {
    const id = sessionStorage.getItem(SESSION);
    const member = listTeam().find((m) => m.id === id);
    return member?.active ? member : null;
  } catch {
    return null;
  }
}

function useTeam() {
  const [team, setTeam] = useState(listTeam);
  useEffect(() => onTeamChange(() => setTeam(listTeam())), []);
  return team;
}

export function AdminPage() {
  const team = useTeam();
  const [userId, setUserId] = useState(() => (live ? null : (sessionMember()?.id ?? null)));
  // Real site: ask the server who is signed in before showing anything.
  const [boot, setBoot] = useState<"loading" | "login" | "setup">(live ? "loading" : "login");
  useEffect(() => {
    if (!live) return;
    restoreSession()
      .then((r) => {
        if (r.member) setUserId(r.member.id);
        setBoot(r.needsSetup ? "setup" : "login");
      })
      .catch(() => setBoot("login"));
  }, []);
  // A member who is removed or deactivated is signed out on their next render.
  const user = team.find((m) => m.id === userId && m.active) ?? null;
  // By the clock, unless this person chose always light or always dark (in their profile, below the menu).
  useTheme(user?.id ?? null);

  const logout = () => {
    signOut();
    try {
      sessionStorage.removeItem(SESSION);
    } catch {
      // ignore
    }
    setUserId(null);
  };

  if (!user) {
    if (boot === "loading") return <div className="min-h-svh bg-white" />;
    if (boot === "setup") return <OwnerSetup onSuccess={(m) => setUserId(m.id)} />;
    return (
      <Login
        onSuccess={(m) => {
          try {
            sessionStorage.setItem(SESSION, m.id);
          } catch {
            // ignore
          }
          setUserId(m.id);
        }}
      />
    );
  }
  return <Panel user={user} onLogout={logout} />;
}


/** Real site, first visit: the owner creates their own account (only possible while there is none). */
function OwnerSetup({ onSuccess }: { onSuccess: (m: Member) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password"));
    if (password.length < 8) return setError("Le mot de passe doit avoir au moins 8 caractères.");
    setBusy(true);
    setError("");
    try {
      onSuccess(await setupOwner({ login: String(f.get("user")), password }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-svh bg-white text-ink flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-8">
          <Link to="/" aria-label="Retour au site" className="text-red-600">
            <LogoMark className="h-10" />
          </Link>
          <span className="mt-4 rounded-full bg-ink/5 px-3 py-1 text-xs font-bold uppercase tracking-wider text-ink/60">
            Espace admin
          </span>
        </div>
        <form onSubmit={submit} className="rounded-3xl bg-white border border-ink/10 p-7 flex flex-col gap-4">
          <h1 className="font-display font-extrabold text-2xl">Créer le compte propriétaire</h1>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Courriel ou no d'employé
            <input name="user" type="text" inputMode="email" autoComplete="username" required className={inputCls} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Mot de passe
            <input name="password" type="password" autoComplete="new-password" minLength={8} required className={inputCls} />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="mt-2 rounded-full bg-red-600 px-8 py-4 text-sm font-bold text-snow hover:bg-red-700 disabled:opacity-60 transition-colors"
          >
            {busy ? "Création…" : "Créer mon compte"}
          </button>
        </form>
      </div>
    </div>
  );
}

function Login({ onSuccess }: { onSuccess: (m: Member) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ensureOwner();
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const member = await authenticate(String(f.get("user")), String(f.get("password")));
      if (member) onSuccess(member);
      else setError("Identifiant ou mot de passe incorrect, ou accès désactivé.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-svh bg-white text-ink flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-8">
          <Link to="/" aria-label="Retour au site" className="text-red-600">
            <LogoMark className="h-10" />
          </Link>
          <span className="mt-4 rounded-full bg-ink/5 px-3 py-1 text-xs font-bold uppercase tracking-wider text-ink/60">
            Espace admin
          </span>
        </div>

        <form onSubmit={submit} className="rounded-3xl bg-white border border-ink/10 p-7 flex flex-col gap-4">
          <h1 className="font-display font-extrabold text-2xl">Connexion</h1>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Courriel ou no d'employé
            <input name="user" type="text" inputMode="email" defaultValue={live ? undefined : OWNER_EMAIL} autoComplete="username" required className={inputCls} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Mot de passe
            <input
              name="password"
              type="password"
              defaultValue={live ? undefined : OWNER_DEMO_PASSWORD}
              autoComplete="current-password"
              required
              className={inputCls}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="mt-2 rounded-full bg-red-600 px-8 py-4 text-sm font-bold text-snow hover:bg-red-700 disabled:opacity-60 transition-colors"
          >
            {busy ? "Connexion…" : "Se connecter"}
          </button>
          <p className="text-xs text-ink/50 text-center">
            Entrez avec votre courriel ou votre numéro d'employé.
            {!live && " Démo : les identifiants du propriétaire sont déjà remplis."}
          </p>
        </form>
      </div>
    </div>
  );
}

const TAB_ICONS: Record<Tab, ReactNode> = {
  dashboard: <path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 4v4h6V4z" strokeLinejoin="round" />,
  orders: (
    <>
      <path d="M5 8h14l-1 12H6z" strokeLinejoin="round" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </>
  ),
  reservations: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4M15 3v4M9 15l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  menu: (
    <>
      <path d="M6 3h12v18H6z" strokeLinejoin="round" />
      <path d="M9 8h6M9 12h6M9 16h4" strokeLinecap="round" />
    </>
  ),
  hours: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  // Marketing: a tag.
  subscribers: (
    <>
      <path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9-9-9z" strokeLinejoin="round" />
      <circle cx="8" cy="8" r="1.5" />
    </>
  ),
  promos: (
    <>
      <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" strokeLinejoin="round" />
      <circle cx="7.5" cy="7.5" r="1.2" />
    </>
  ),
  applications: (
    <>
      <path d="M6 3h9l4 4v14H6z" strokeLinejoin="round" />
      <path d="M9 12h7M9 16h5" strokeLinecap="round" />
    </>
  ),
  catering: <path d="M4 17h16M6 17a6 6 0 0 1 12 0M12 8V6M10 6h4M3 20h18" strokeLinecap="round" />,
  content: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" strokeLinejoin="round" />
      <path d="m13 7 4 4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" strokeLinecap="round" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" strokeLinecap="round" />
      <circle cx="17" cy="9" r="2.4" />
      <path d="M16.5 14.2c2.3.2 4 1.8 4.5 4.3" strokeLinecap="round" />
    </>
  ),
};

function TabIcon({ tab }: { tab: Tab }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5 shrink-0" aria-hidden="true">
      {TAB_ICONS[tab]}
    </svg>
  );
}

/**
 * Red "Essentiels" button above the profile: progress through the basics a
 * restaurant should set up before going live, each linking to its section.
 * It turns into a small green badge once everything is checked.
 */
const ESSENTIAL_ICONS: Record<EssentialId, ReactNode> = {
  info: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6 16c.6-1.6 1.7-2.3 3-2.3s2.4.7 3 2.3M14.5 10h3M14.5 13h3" strokeLinecap="round" />
    </>
  ),
  hours: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  menu: (
    <>
      <path d="M6 3h12v18H6z" strokeLinejoin="round" />
      <path d="M9 8h6M9 12h6M9 16h4" strokeLinecap="round" />
    </>
  ),
  pickup: (
    <>
      <path d="M5 8h14l-1 12H6z" strokeLinejoin="round" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" strokeLinecap="round" />
      <path d="M18 8v6M15 11h6" strokeLinecap="round" />
    </>
  ),
};

/**
 * The Essentiels as a path: one icon per step, joined by a thick line that runs
 * from the first circle's centre to the last one's, red at the top fading to white.
 */
function EssentialSteps({
  items,
  done,
  onPick,
}: {
  items: typeof ESSENTIALS;
  done: Record<EssentialId, boolean>;
  onPick: (tab: Tab) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [line, setLine] = useState<{ top: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const circles = list.current?.querySelectorAll<HTMLElement>("[data-step]");
      if (!circles || circles.length < 2) return setLine(null);
      const center = (el: HTMLElement) => el.offsetTop + el.offsetHeight / 2;
      const first = center(circles[0]);
      setLine({ top: first, height: center(circles[circles.length - 1]) - first });
    };
    measure();
    // A step opening on hover pushes the ones below it down.
    const ro = new ResizeObserver(measure);
    if (list.current) ro.observe(list.current);
    return () => ro.disconnect();
  }, [items, done]);

  return (
    <ol ref={list} className="relative flex flex-col gap-1">
      {line && (
        <span
          aria-hidden="true"
          className="absolute left-[26px] w-1 -translate-x-1/2 rounded-full bg-linear-to-b from-red-600 to-white"
          style={{ top: line.top, height: line.height }}
        />
      )}
      {items.map((e) => (
        <li key={e.id}>
          <button onClick={() => onPick(e.tab)} className="group w-full flex items-start gap-3 rounded-xl p-2 text-left transition-colors hover:bg-ink/5 focus-visible:bg-ink/5">
            <span
              data-step
              className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                done[e.id] ? "bg-green-700 text-snow" : "border-2 border-red-600 bg-white text-red-600"
              }`}
            >
              {done[e.id] ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="w-4 h-4" aria-hidden="true">
                  <path d="m5 12.5 4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-[18px] h-[18px]" aria-hidden="true">
                  {ESSENTIAL_ICONS[e.id]}
                </svg>
              )}
            </span>
            {/* Just the title; the explanation opens while the pointer is on the step. */}
            <span className="min-w-0 pt-2">
              <span className={`block text-sm font-semibold ${done[e.id] ? "text-ink/45 line-through" : ""}`}>{e.title}</span>
              {!done[e.id] && (
                <span className="grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:grid-rows-[1fr] group-hover:opacity-100 group-focus-visible:grid-rows-[1fr] group-focus-visible:opacity-100">
                  <span className="overflow-hidden">
                    <span className="block pt-0.5 text-xs text-ink/50">{e.why}</span>
                  </span>
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function EssentialsButton({ compact, allowed, onOpen }: { compact: boolean; allowed: Tab[]; onOpen: (t: Tab) => void }) {
  const saved = essentialsStore.use();
  const team = useTeam();
  const done = { ...saved, team: team.some((m) => !m.owner) };
  const [open, setOpen] = useState(false);
  const items = ESSENTIALS.filter((e) => allowed.includes(e.tab));
  if (!items.length) return null;
  const count = items.filter((e) => done[e.id]).length;
  const complete = count === items.length;
  const pct = Math.round((count / items.length) * 100);

  return (
    <div className={`relative ${compact ? "flex justify-center py-3" : "px-3 pb-3"}`}>
      {open && (
        <div
          className={`absolute z-50 w-72 rounded-2xl border border-ink/10 bg-white p-4 shadow-xl ${
            compact ? "left-full bottom-2 ml-2" : "left-3 right-3 bottom-full mb-2 w-auto"
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <p className="font-display font-bold">Essentiels</p>
            <button onClick={() => setOpen(false)} aria-label="Fermer" className="h-7 w-7 rounded-full text-ink/50 hover:bg-ink/5">
              ×
            </button>
          </div>
          <p className="text-xs text-ink/55 mb-3">
            {complete ? "Tout est prêt ! Explorez maintenant les autres sections." : "Vérifiez ces points avant d'ouvrir les commandes en ligne."}
          </p>
          <EssentialSteps
            items={items}
            done={done}
            onPick={(tab) => {
              onOpen(tab);
              setOpen(false);
            }}
          />
        </div>
      )}

      {compact ? (
        <button
          onClick={() => setOpen((v) => !v)}
          title={`Essentiels ${count}/${items.length}`}
          aria-label={`Essentiels : ${count} sur ${items.length}`}
          className={`relative flex h-11 w-11 items-center justify-center rounded-xl text-xs font-black ${complete ? "bg-green-700/10 text-green-800" : "bg-red-600 text-snow"}`}
        >
          {complete ? "✓" : `${count}/${items.length}`}
        </button>
      ) : complete ? (
        <button onClick={() => setOpen((v) => !v)} className="w-full rounded-xl bg-green-700/10 px-3 py-2 text-left text-xs font-bold text-green-800">
          ✓ Essentiels complétés
        </button>
      ) : (
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="w-full rounded-xl bg-red-600 p-3 text-left text-snow hover:bg-red-700 transition-colors">
          <span className="flex items-center justify-between text-sm font-bold">
            Essentiels
            <span className="tabular-nums text-snow/80">
              {count}/{items.length}
            </span>
          </span>
          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-snow/25">
            <span className="block h-full rounded-full bg-snow transition-all" style={{ width: `${pct}%` }} />
          </span>
          <span className="mt-2 block text-[11px] text-snow/80">
            Prochaine étape : {items.find((e) => !done[e.id])?.title}
          </span>
        </button>
      )}
    </div>
  );
}

function Panel({ user, onLogout }: { user: Member; onLogout: () => void }) {
  const data = useStore();
  const saveError = useSaveError();
  const permitted = memberTabs(user);
  // Codes promo live inside Marketing: no entry of their own in the sidebar, and someone allowed
  // only the codes still gets Marketing (showing just that tab).
  const allowed = TABS.filter((t) => t.id !== "promos" && (permitted.includes(t.id) || (t.id === "subscribers" && permitted.includes("promos"))));
  const [tab, setTab] = useState<Tab>(allowed[0]?.id ?? "dashboard");
  // Sound for new orders only while Commandes is open.
  useLiveSync(user, tab === "orders");
  // This device prints tickets for new orders by itself if switched on (printer icon in Commandes).
  useAutoPrint();
  // Open by default on desktop, closed on phones where it slides over the content.
  const [sidebar, setSidebar] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  // Only new orders get a counter: they are the one thing staff must act on right away.
  const counts: Partial<Record<Tab, number>> = {
    // Each round still waiting in the kitchen counts, a table that ordered more included.
    orders: data.orders.flatMap(orderRounds).filter((r) => r.status === "nouvelle").length,
  };

  const open = (t: Tab) => {
    if (!allowed.some((a) => a.id === t)) return;
    setTab(t);
    if (!window.matchMedia("(min-width: 1024px)").matches) setSidebar(false);
  };

  return (
    <div className="min-h-svh bg-white text-ink">
      {/* Phones: the sidebar slides over a dimmed page. */}
      {sidebar && <div className="lg:hidden fixed inset-0 z-30 bg-night/30" onClick={() => setSidebar(false)} />}

      {/* Desktop: hiding the sidebar shrinks it to an icon rail. Phones: it slides away entirely. */}
      <aside
        aria-label="Sections de l'admin"
        // Collapsed rail: a click anywhere that isn't a button opens it.
        onClick={(e) => {
          if (!sidebar && !(e.target as HTMLElement).closest("button, a")) setSidebar(true);
        }}
        className={`group/rail fixed inset-y-0 left-0 z-40 bg-white ${sidebar ? "" : "lg:cursor-e-resize"} border-r border-ink/10 flex flex-col transition-[width,transform] duration-300 ease-[cubic-bezier(.22,1,.36,1)] ${
          sidebar ? "w-64 translate-x-0" : "w-64 -translate-x-full lg:w-[72px] lg:translate-x-0"
        }`}
      >
        <div className={`h-16 flex items-center border-b border-ink/10 ${sidebar ? "justify-between px-5" : "justify-center px-0"}`}>
          {sidebar ? (
            <>
              <Link to="/" aria-label="Retour au site" className="text-red-600">
                <LogoMark className="h-7" />
              </Link>
              <button
                onClick={() => setSidebar(false)}
                aria-label="Masquer le menu"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-ink/50 hover:bg-ink/5 hover:text-ink"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M9 4v16M15 10l-2 2 2 2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </>
          ) : (
            // The logo; hovering the rail turns it into the button that opens the menu.
            <button onClick={() => setSidebar(true)} aria-label="Afficher le menu" title="Afficher le menu" className="relative h-9 w-9">
              <img src={asset("/favicon.svg")} alt="" className="h-9 w-9 transition-opacity duration-150 group-hover/rail:opacity-0" />
              <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-red-600 text-snow opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M9 4v16M13 10l2 2-2 2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </button>
          )}
        </div>

        <nav className={`flex-1 overflow-y-auto flex flex-col gap-1 ${sidebar ? "p-3" : "p-3 items-center"}`}>
          {allowed.map((t) => (
            <button
              key={t.id}
              onClick={() => open(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              aria-label={sidebar ? undefined : t.label}
              title={sidebar ? undefined : t.label}
              className={`relative flex items-center rounded-xl text-sm font-semibold transition-colors ${
                sidebar ? "gap-3 px-3 py-2.5" : "w-11 h-11 justify-center"
              } ${tab === t.id ? "bg-red-600/8 text-red-600" : "text-ink/65 hover:bg-ink/5 hover:text-ink"}`}
            >
              <TabIcon tab={t.id} />
              {sidebar && <span className="flex-1 text-left">{t.label}</span>}
              {!!counts[t.id] &&
                (sidebar ? (
                  <span className="rounded-full bg-red-600 px-1.5 min-w-5 text-[11px] leading-5 text-snow text-center">{counts[t.id]}</span>
                ) : (
                  <span className="absolute top-1 right-1 min-w-4 h-4 rounded-full bg-red-600 px-1 text-[9px] font-bold leading-4 text-snow text-center">
                    {counts[t.id]}
                  </span>
                ))}
            </button>
          ))}
        </nav>

        <EssentialsButton compact={!sidebar} allowed={permitted} onOpen={open} />
        <div className={`border-t border-ink/10 ${sidebar ? "p-4" : "py-4 flex flex-col items-center gap-2"}`}>
          {sidebar ? (
            <>
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 shrink-0 rounded-full bg-red-600 text-snow flex items-center justify-center font-display font-bold text-sm">
                  {user.name.charAt(0)}
                </span>
                <span className="min-w-0 flex-1 text-xs leading-tight">
                  <span className="block truncate font-semibold text-sm text-ink">{user.name}</span>
                  <span className="block text-ink/50">{ROLES[user.role].label}</span>
                </span>
              </div>
              <ThemePicker userId={user.id} />
              <button
                onClick={onLogout}
                className="mt-3 w-full rounded-xl border border-ink/10 px-3 py-2 text-xs font-bold text-ink/60 hover:bg-ink/5 hover:text-ink"
              >
                Déconnexion
              </button>
            </>
          ) : (
            <>
              <span
                title={`${user.name} · ${ROLES[user.role].label}`}
                className="w-9 h-9 rounded-full bg-red-600 text-snow flex items-center justify-center font-display font-bold text-sm"
              >
                {user.name.charAt(0)}
              </span>
              <ThemePicker userId={user.id} compact />
              <button
                onClick={onLogout}
                aria-label="Déconnexion"
                title="Déconnexion"
                className="w-11 h-11 flex items-center justify-center rounded-xl text-ink/55 hover:bg-ink/5 hover:text-ink"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
                  <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" strokeLinecap="round" />
                  <path d="M10 8l-4 4 4 4M6 12h10" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </>
          )}
        </div>
      </aside>

      <div className={`transition-[padding] duration-300 ease-[cubic-bezier(.22,1,.36,1)] ${sidebar ? "lg:pl-64" : "lg:pl-[72px]"}`}>
        {/* Phones: the sidebar is off screen; this opens it. */}
        {!sidebar && (
          <button
            onClick={() => setSidebar(true)}
            aria-label="Afficher le menu"
            className="lg:hidden fixed top-4 left-4 z-20 w-11 h-11 flex items-center justify-center rounded-full bg-white border border-ink/10 shadow-sm text-ink/70"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h10" strokeLinecap="round" />
            </svg>
          </button>
        )}

        {saveError && (
          <p role="alert" className="sticky top-0 z-20 bg-red-600 px-5 md:px-8 py-2.5 text-sm font-medium text-snow">
            Modification non enregistrée : {saveError}
          </p>
        )}
        {/* Real site: top margin where the bar used to be, so pages don't start against the
            edge. The demo has its sample-data row there instead. Phones: just enough to
            clear the menu button. */}
        <main className={`mx-auto max-w-6xl px-5 md:px-8 pt-20 pb-10 lg:pb-12 ${live ? "md:pt-24" : "md:pt-8"}`}>
          {/* Demo only: sample data controls. */}
          {!live && (
            <div className="mb-6 -mt-2 flex flex-wrap items-center justify-end gap-2">
              <span
                title="Démo : les données sont enregistrées dans ce navigateur. En production, elles vont dans la base de données."
                className="rounded-full bg-orange/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-ink/70"
              >
                Démo
              </span>
              {user.owner && (
                <>
                  <button onClick={loadSamples} className="rounded-full border border-ink/15 px-4 py-2 text-xs font-bold hover:border-ink/40">
                    Charger des exemples
                  </button>
                  <button
                    onClick={() => {
                      if (window.confirm("Effacer toutes les données de démonstration de ce navigateur ?")) {
                        (["orders", "subscribers", "applications", "catering", "events"] as Collection[]).forEach(clear);
                      }
                    }}
                    className="rounded-full px-4 py-2 text-xs font-bold text-ink/60 hover:bg-ink/5"
                  >
                    Vider
                  </button>
                </>
              )}
            </div>
          )}
          {!allowed.length && (
            <Empty text="Votre compte n'a accès à aucune page pour l'instant. Demandez au propriétaire de vous en attribuer dans Équipe." />
          )}
          {allowed.length > 0 && tab === "dashboard" && allowed.some((t) => t.id === "dashboard") && <Dashboard data={data} onOpen={open} />}
          {tab === "orders" && <Orders orders={data.orders} user={user} />}
          {tab === "subscribers" && (
            <MarketingView
              contacts={<Subscribers rows={data.subscribers} />}
              orders={data.orders}
              can={{ contacts: permitted.includes("subscribers"), promos: permitted.includes("promos") }}
            />
          )}
          {tab === "applications" && <JobsView applications={data.applications} />}
          {tab === "catering" && <Catering rows={data.catering} />}
          {tab === "content" && <Content />}
          {tab === "reservations" && <ReservationsView />}
          {tab === "menu" && <MenuEditor />}
          {tab === "hours" && <HoursView />}
          {tab === "settings" && <SettingsView onOpen={open} />}
          {tab === "team" && <Team currentUser={user} />}
        </main>
      </div>
    </div>
  );
}

type Data = ReturnType<typeof useStore>;


function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <p className="text-sm text-ink/55">{label}</p>
      <p className="mt-2 font-display font-black text-3xl md:text-4xl tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-ink/50">{sub}</p>}
    </Card>
  );
}

function Dashboard({ data, onOpen }: { data: Data; onOpen: (t: Tab) => void }) {
  const { orders, subscribers, applications, catering } = data;
  // Sales before taxes: what the dishes sold for, after promo discounts. Only paid orders count.
  const paidOrders = orders.filter((o) => o.paid);
  const revenue = paidOrders.reduce((n, o) => n + beforeTax(o), 0);
  const unpaid = orders.filter((o) => !o.paid).reduce((n, o) => n + o.total, 0);

  const topItems = useMemo(() => {
    const counts = new Map<string, number>();
    orders.forEach((o) => o.lines.forEach((l) => counts.set(l.name, (counts.get(l.name) ?? 0) + l.qty)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [orders]);

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <SectionHead title="Tableau de bord" desc="Vos commandes, ventes et demandes en un coup d'œil." />
      <div className="grid sm:grid-cols-3 gap-4 md:gap-5">
        <Stat label="Commandes" value={String(orders.length)} sub={`${orders.filter((o) => o.status === "nouvelle").length} à traiter`} />
        <Stat
          label="Ventes payées (avant taxes)"
          value={money.format(revenue)}
          sub={
            unpaid > 0
              ? `${money.format(unpaid)} en attente de paiement`
              : paidOrders.length
                ? `Panier moyen ${money.format(revenue / paidOrders.length)}`
                : "—"
          }
        />
        <Stat label="Contacts (pop-up)" value={String(subscribers.length)} sub={`${subscribers.filter((s) => s.consent).length} avec consentement`} />
      </div>

      <div className="grid lg:grid-cols-[1.6fr_1fr] gap-4 md:gap-5">
        <SalesHistoryCard orders={orders} />

        <Card>
          <h2 className="font-display font-bold text-lg mb-4">Les plus commandés</h2>
          {topItems.length ? (
            <ol className="flex flex-col gap-3">
              {topItems.map(([name, qty], i) => (
                <li key={name} className="flex items-center gap-3 text-sm">
                  <span className="w-5 font-display font-black text-red-600">{i + 1}</span>
                  <span className="flex-1 truncate">{name}</span>
                  <span className="font-semibold tabular-nums">×{qty}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink/50">Aucune commande pour l'instant.</p>
          )}
        </Card>
      </div>

      <DailySummary orders={orders} />

      <div className="grid md:grid-cols-3 gap-4 md:gap-5">
        <Shortcut title="Dernières commandes" count={orders.length} onOpen={() => onOpen("orders")}>
          {orders.slice(0, 3).map((o) => (
            <li key={o.id} className="flex justify-between gap-3">
              <span className="truncate">
                {o.name} · {o.mode === "livraison" ? "Livraison" : "Emporter"}
              </span>
              <span className="tabular-nums font-semibold">{money.format(o.total)}</span>
            </li>
          ))}
        </Shortcut>
        <Shortcut title="Candidatures" count={applications.length} onOpen={() => onOpen("applications")}>
          {applications.slice(0, 3).map((a) => (
            <li key={a.id} className="flex justify-between gap-3">
              <span className="truncate">{a.name}</span>
              <span className="text-ink/50">{a.cv ? "CV joint" : "Sans CV"}</span>
            </li>
          ))}
        </Shortcut>
        <Shortcut title="Demandes traiteur" count={catering.length} onOpen={() => onOpen("catering")}>
          {catering.slice(0, 3).map((c) => (
            <li key={c.id} className="flex justify-between gap-3">
              <span className="truncate">{c.name}</span>
              <span className="text-ink/50 truncate">{c.eventType}</span>
            </li>
          ))}
        </Shortcut>
      </div>
    </div>
  );
}

/** Smooth path through evenly spaced points that never overshoots the data (monotone cubic). */
function monotonePath(p: { x: number; y: number }[]) {
  const n = p.length;
  if (n < 2) return "";
  const dx = p[1].x - p[0].x;
  const slope = p.slice(0, -1).map((pt, i) => (p[i + 1].y - pt.y) / dx);
  const m = p.map((_, i) =>
    i === 0 ? slope[0] : i === n - 1 ? slope[n - 2] : slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2,
  );
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / slope[i];
    const b = m[i + 1] / slope[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * slope[i];
      m[i + 1] = t * b * slope[i];
    }
  }
  let d = `M ${p[0].x} ${p[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    d += ` C ${p[i].x + dx / 3} ${p[i].y + (m[i] * dx) / 3} ${p[i + 1].x - dx / 3} ${p[i + 1].y - (m[i + 1] * dx) / 3} ${p[i + 1].x} ${p[i + 1].y}`;
  }
  return d;
}

const PERIOD_TABS: { id: SalesPeriod; label: string }[] = [
  { id: "day", label: "Jour" },
  { id: "week", label: "Semaine" },
  { id: "month", label: "Mois" },
  { id: "year", label: "Année" },
];
const RANGE: Record<SalesPeriod, string> = {
  day: "les 30 derniers jours",
  week: "les 12 dernières semaines",
  month: "les 12 derniers mois",
  year: "depuis le début",
};
const monthLabel = new Intl.DateTimeFormat("fr-CA", { month: "short", year: "numeric" });
const shortDate = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short" });

/** "2026-11-23" read as a local date (not UTC midnight). */
const localDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

function pointLabel(start: string, period: SalesPeriod) {
  const d = localDate(start);
  if (period === "day") return dayLabel.format(d);
  if (period === "week") return `sem. du ${shortDate.format(d)}`;
  if (period === "month") return monthLabel.format(d);
  return String(d.getFullYear());
}

/** Dashboard: sales before taxes over time, by day, week, month or year. */
function SalesHistoryCard({ orders }: { orders: Stored<Order>[] }) {
  const [period, setPeriod] = useState<SalesPeriod>("day");
  const points = useSalesHistory(period, orders);
  const total = points?.reduce((n, p) => n + p.sales, 0) ?? 0;
  const count = points?.reduce((n, p) => n + p.count, 0) ?? 0;

  return (
    <Card>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-lg">Ventes (avant taxes)</h2>
          <p className="mt-1 text-sm text-ink/55">
            <strong className="font-display text-xl text-ink tabular-nums">{money.format(total)}</strong> · {count} commande{count > 1 ? "s" : ""} payée{count > 1 ? "s" : ""} sur{" "}
            {RANGE[period]}
          </p>
        </div>
        <SegmentedTabs id="sales-period" label="Période" items={PERIOD_TABS} value={period} onChange={setPeriod} />
      </div>
      {points ? <SalesAreaChart points={points} period={period} /> : <div className="h-48 animate-pulse rounded-xl bg-ink/[0.04]" />}
    </Card>
  );
}

/** Single-series area chart: soft gradient fill, 2px line, crosshair and tooltip on hover. */
function SalesAreaChart({ points, period }: { points: SalesPoint[]; period: SalesPeriod }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = 200;
  const TOP = 14;
  const n = points.length;
  const max = Math.max(1, ...points.map((p) => p.sales));
  // One point (a single year so far) sits in the middle.
  const xAt = (i: number) => (n === 1 ? 0.5 : i / (n - 1));
  const pts = points.map((p, i) => ({ x: xAt(i) * W, y: TOP + (1 - p.sales / max) * (H - TOP) }));
  const line = n === 1 ? `M 0 ${pts[0].y} L ${W} ${pts[0].y}` : monotonePath(pts);
  const active = hover === null ? null : points[hover];
  const pct = (i: number) => xAt(i) * 100;
  // Thin out the axis labels on long ranges (30 days).
  const every = Math.max(1, Math.ceil(n / 8));

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setHover(n === 1 ? 0 : Math.round(rel * (n - 1)));
  }

  return (
    <div>
      <div className="relative h-48 touch-none" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible text-red-600" aria-hidden="true">
          <defs>
            <linearGradient id="sales-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line
              key={f}
              x1="0"
              x2={W}
              y1={TOP + (1 - f) * (H - TOP)}
              y2={TOP + (1 - f) * (H - TOP)}
              stroke="#2b1c14"
              strokeOpacity="0.07"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <line x1="0" x2={W} y1={H} y2={H} stroke="#2b1c14" strokeOpacity="0.15" vectorEffect="non-scaling-stroke" />
          <path d={`${line} L ${W} ${H} L 0 ${H} Z`} fill="url(#sales-area)" />
          <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>

        {active && hover !== null && (
          <>
            <span className="pointer-events-none absolute top-0 bottom-0 w-px bg-ink/20" style={{ left: `${pct(hover)}%` }} />
            <span
              className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-600 ring-[3px] ring-white shadow"
              style={{ left: `${pct(hover)}%`, top: `${(pts[hover].y / H) * 100}%` }}
            />
            <span
              className={`pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg bg-ink px-3 py-2 text-xs text-paper shadow-lg ${
                hover > n / 2 ? "-translate-x-[calc(100%+10px)]" : "translate-x-[10px]"
              }`}
              style={{ left: `${pct(hover)}%` }}
            >
              <span className="block text-paper/60">{pointLabel(active.start, period)}</span>
              <span className="block font-semibold">
                {money.format(active.sales)} · {active.count} commande{active.count > 1 ? "s" : ""}
              </span>
            </span>
          </>
        )}
      </div>

      <div className="relative mt-2 h-4">
        {points.map((p, i) =>
          // Counted back from the latest point so it is always labelled, evenly spaced.
          (n - 1 - i) % every === 0 ? (
            <span
              key={p.start}
              className={`absolute whitespace-nowrap text-[11px] ${hover === i ? "text-ink font-semibold" : "text-ink/45"} ${
                n === 1 ? "-translate-x-1/2" : i === 0 ? "" : i === n - 1 ? "-translate-x-full" : "-translate-x-1/2"
              }`}
              style={{ left: `${pct(i)}%` }}
            >
              {pointLabel(p.start, period)}
            </span>
          ) : null,
        )}
      </div>

      {/* For screen readers. Wrapped: a table ignores sr-only's 1px size and would stretch the page. */}
      <div className="sr-only">
        <table>
          <caption>Ventes avant taxes</caption>
          <tbody>
            {points.map((p) => (
              <tr key={p.start}>
                <th>{pointLabel(p.start, period)}</th>
                <td>{money.format(p.sales)}</td>
                <td>{p.count} commandes</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Each day's close: how many orders, what was paid (before taxes, then with taxes as
 * collected) and what is still unpaid. Worked out from the saved orders, so a day
 * stays as it was once it is over (unless an old order is paid later).
 */
function DailySummary({ orders }: { orders: Stored<Order>[] }) {
  const [all, setAll] = useState(false);
  const days = useMemo(() => {
    const map = new Map<string, { date: Date; count: number; sales: number; collected: number; pending: number; pendingCount: number }>();
    for (const o of orders) {
      const d = new Date(o.createdAt);
      const key = d.toDateString();
      const day = map.get(key) ?? { date: new Date(d.getFullYear(), d.getMonth(), d.getDate()), count: 0, sales: 0, collected: 0, pending: 0, pendingCount: 0 };
      day.count++;
      if (o.paid) {
        day.sales += beforeTax(o);
        day.collected += o.total;
      } else {
        day.pending += o.total;
        day.pendingCount++;
      }
      map.set(key, day);
    }
    return [...map.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [orders]);
  const shown = all ? days : days.slice(0, 7);
  const today = new Date().toDateString();
  const dayName = new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric", month: "short" });

  return (
    <Card className="p-0! md:p-0! overflow-hidden">
      <div className="flex items-end justify-between gap-3 px-5 pt-5 md:px-6 md:pt-6">
        <div>
          <h2 className="font-display font-bold text-lg">Résumé par jour</h2>
          <p className="text-sm text-ink/50">Le total de chaque journée : ventes payées et ce qui reste à encaisser.</p>
        </div>
      </div>
      {days.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-ink/45">
              <tr className="border-b border-ink/10">
                <th className="px-5 py-2.5 font-bold md:px-6">Jour</th>
                <th className="px-3 py-2.5 text-right font-bold">Commandes</th>
                <th className="px-3 py-2.5 text-right font-bold">Ventes (avant taxes)</th>
                <th className="px-3 py-2.5 text-right font-bold">Encaissé (taxes incl.)</th>
                <th className="px-5 py-2.5 text-right font-bold md:px-6">Non payé</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/5">
              {shown.map((d) => (
                <tr key={d.date.toISOString()}>
                  <td className="whitespace-nowrap px-5 py-3 font-semibold md:px-6">
                    {d.date.toDateString() === today ? (
                      <>
                        Aujourd'hui <span className="ml-1.5 rounded-full bg-red-600/10 px-2 py-0.5 text-[11px] font-bold text-red-700">En cours</span>
                      </>
                    ) : (
                      dayName.format(d.date)
                    )}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-ink/70">{d.count}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums">{money.format(d.sales)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink/70">{money.format(d.collected)}</td>
                  <td className={`whitespace-nowrap px-5 py-3 text-right tabular-nums md:px-6 ${d.pending > 0 ? "font-semibold text-orange" : "text-ink/35"}`}>
                    {d.pending > 0 ? `${money.format(d.pending)} (${d.pendingCount})` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-5 pb-6 pt-3 text-sm text-ink/50 md:px-6">Aucune commande pour l'instant.</p>
      )}
      {days.length > 7 && (
        <button onClick={() => setAll((v) => !v)} className="w-full border-t border-ink/10 py-3 text-sm font-bold text-red-600 hover:bg-ink/[0.02]">
          {all ? "Voir moins" : `Voir les ${days.length} jours`}
        </button>
      )}
      {days.length <= 7 && <div className="h-2" />}
    </Card>
  );
}

function Shortcut({ title, count, onOpen, children }: { title: string; count: number; onOpen: () => void; children: ReactNode }) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-baseline justify-between mb-4">
        <h2 className="font-display font-bold">{title}</h2>
        <span className="text-sm text-ink/50 tabular-nums">{count}</span>
      </div>
      <ul className="flex flex-col gap-2 text-sm flex-1">{count ? children : <li className="text-ink/50">Rien pour l'instant.</li>}</ul>
      <button onClick={onOpen} className="mt-5 self-start text-sm font-bold text-red-600 hover:underline underline-offset-4">
        Tout voir →
      </button>
    </Card>
  );
}



function SampleTag({ show }: { show?: boolean }) {
  return show ? <span className="ml-2 rounded bg-ink/5 px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink/45">Exemple</span> : null;
}

const timeOnly = new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit" });

/** Paid status as a coin: grey until paid, green once paid. Tap to switch. */
function PaidCoin({ o }: { o: Stored<Order> }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        // The time it was paid: a finished, paid order leaves the kitchen board a minute later.
        update("orders", o.id, { paid: !o.paid, paidAt: o.paid ? undefined : new Date().toISOString() });
      }}
      onPointerDown={(e) => e.stopPropagation()}
      aria-pressed={!!o.paid}
      aria-label={o.paid ? "Payée (toucher pour annuler)" : "Non payée (toucher quand c'est payé)"}
      title={o.paid ? "Payée" : "Non payée"}
      className={`flex h-10 items-center justify-center gap-1.5 rounded-full pl-2.5 pr-3.5 transition-colors ${
        o.paid ? "bg-green-700 text-snow" : "bg-ink/5 text-ink/35 hover:bg-ink/10 hover:text-ink/55"
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.4 0-2.5.8-2.5 1.9 0 2.6 5 1.4 5 4.1 0 1.1-1.1 2-2.5 2-1.1 0-2.1-.5-2.6-1.3M12 6.5V8M12 16v1.5" strokeLinecap="round" />
      </svg>
      <span className="text-xs font-bold">Payée</span>
    </button>
  );
}

/** Top left of every order card: the table number, large, or "pour emporter". */
function OrderKind({ o }: { o: Stored<Order> }) {
  if (o.mode === "surplace") {
    return (
      <div>
        <span className="block text-[11px] font-bold uppercase tracking-wider text-ink/45">Table</span>
        <span className="block font-display font-extrabold text-5xl leading-none text-red-600">{o.table}</span>
      </div>
    );
  }
  return (
    <div>
      <span className="block text-[11px] font-bold uppercase tracking-wider text-ink/45">{o.mode === "livraison" ? "Livraison" : "Pour emporter"}</span>
      <span className="mt-1 flex items-center gap-1.5 whitespace-nowrap text-red-600">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-7 h-7 shrink-0" aria-hidden="true">
          <path d="M5 8h14l-1 12H6z" strokeLinejoin="round" />
          <path d="M9 8V6a3 3 0 0 1 6 0v2" />
        </svg>
        <span className="font-display font-extrabold text-[1.6rem] leading-none">Pick-up</span>
      </span>
    </div>
  );
}

/** Kitchen status of a round, as a small coloured label. */
const ROUND_STATUS: Record<OrderStatus, { label: string; cls: string }> = {
  nouvelle: { label: "Nouvelle", cls: "bg-red-600 text-snow" },
  preparation: { label: "En préparation", cls: "bg-orange/20 text-ink" },
  prete: { label: "Terminée", cls: "bg-green-700/12 text-green-800" },
  terminee: { label: "Terminée", cls: "bg-green-700/12 text-green-800" },
};

const roundName = (n: number) => (n === 0 ? "1re commande" : `Ajout n° ${n}`);

/** What a round asks for: quantity, dish and size, size in bold (it's what the cooks look for). */
function RoundLines({ lines, max = 6 }: { lines: OrderLine[]; max?: number }) {
  const shown = lines.length > max ? lines.slice(0, max - 1) : lines;
  return (
    <ul className="flex flex-col gap-1">
      {shown.map((l, i) => (
        <li key={i} className="flex items-baseline gap-2 text-sm leading-tight">
          <span className="w-6 shrink-0 font-bold tabular-nums text-red-600">{l.qty}×</span>
          <span className="min-w-0">
            {l.name.replace(/^Pizza /, "")}
            {l.size && <span className="ml-1.5 font-bold">{l.size}</span>}
          </span>
        </li>
      ))}
      {shown.length < lines.length && <li className="pl-8 text-xs font-bold text-ink/45">+ {lines.length - shown.length} autres</li>}
    </ul>
  );
}

/** Re-renders every \`every\` ms with the current time (timers on the kitchen cards). */
function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(t);
  }, [every]);
  return now;
}

const minutes = (ms: number) => Math.max(0, Math.floor(ms / 60_000));
const duration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`);

/**
 * How long a round has been waiting: grey at first, orange after 15 minutes, red after 25.
 * Once finished, how long it took.
 */
function RoundTimer({ round, now }: { round: Round; now: number }) {
  if (isDone(round.status)) {
    if (!round.doneAt) return null;
    return <p className="-mt-1 text-xs font-semibold text-green-800">✓ Prête en {duration(minutes(Date.parse(round.doneAt) - Date.parse(round.at)))}</p>;
  }
  const min = minutes(now - Date.parse(round.at));
  const tone = min >= 25 ? "bg-red-600 text-snow" : min >= 15 ? "bg-orange/25 text-ink" : "bg-ink/5 text-ink/70";
  return (
    <p className={`-mt-1 inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${tone}`} title="Temps d'attente">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5" aria-hidden="true">
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2.5 2M10 2h4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {duration(min)}
    </p>
  );
}

/**
 * Today's orders as a plain list: when, for whom, what was ordered, the total and
 * whether it was paid. Nothing extra is stored; it reads the orders already saved.
 */
function DayHistory({ orders, onClose }: { orders: Stored<Order>[]; onClose: () => void }) {
  const today = new Date().toDateString();
  const day = orders.filter((o) => new Date(o.createdAt).toDateString() === today).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const total = day.reduce((n, o) => n + o.total, 0);
  const paid = day.filter((o) => o.paid).reduce((n, o) => n + o.total, 0);
  // Search by table or customer, order number, waiter, dish, or amount ("29,70", "29.7", "29").
  const [q, setQ] = useState("");
  const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const words = norm(q.trim()).split(/\s+/).filter(Boolean);
  const rows = words.length
    ? day.filter((o) => {
        const hay = norm(
          [
            o.mode === "surplace" ? `table ${o.table}` : o.name,
            o.id,
            o.server ?? "",
            o.lines.map((l) => `${l.name} ${l.size ?? ""}`).join(" "),
            o.total.toFixed(2),
            o.total.toFixed(2).replace(".", ","),
            money.format(o.total),
            o.paid ? "payee" : "non payee",
          ].join(" "),
        );
        return words.every((w) => hay.includes(w.replace(/\$/g, "")));
      })
    : day;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-[95] flex items-center justify-center bg-night/50 p-4 md:p-6"
      onClick={onClose}
      data-lenis-prevent
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-title"
        initial={{ y: 12, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 12, scale: 0.98 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white"
      >
        <header className="flex items-start justify-between gap-4 border-b border-ink/10 px-6 py-5">
          <div>
            <h2 id="history-title" className="font-display text-2xl font-extrabold">
              Historique du jour
            </h2>
            <p className="mt-0.5 text-sm text-ink/55">
              {new Intl.DateTimeFormat("fr-CA", { weekday: "long", day: "numeric", month: "long" }).format(new Date())} · {day.length} commande{day.length > 1 ? "s" : ""} ·{" "}
              {money.format(total)} dont {money.format(paid)} payés
            </p>
          </div>
          <button onClick={onClose} aria-label="Fermer" className="relative h-10 w-10 shrink-0 rounded-full text-ink/60 hover:bg-ink/5">
            <span className="absolute left-1/2 top-1/2 h-[1.5px] w-5 -translate-x-1/2 bg-current rotate-45" />
            <span className="absolute left-1/2 top-1/2 h-[1.5px] w-5 -translate-x-1/2 bg-current -rotate-45" />
          </button>
        </header>
        <div className="border-b border-ink/10 px-6 py-3">
          <label className="relative block">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink/40" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
              placeholder="Chercher : table, numéro, serveur·euse, plat, montant…"
              aria-label="Chercher dans l'historique"
              className={`${inputCls} pl-12`}
            />
          </label>
          {words.length > 0 && (
            <p className="mt-2 text-xs text-ink/50">
              {rows.length} résultat{rows.length > 1 ? "s" : ""} sur {day.length}
            </p>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {rows.length ? (
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-white text-xs uppercase tracking-wider text-ink/45 shadow-[0_1px_0_rgb(43_28_20/0.08)]">
                <tr>
                  <th className="px-6 py-3 font-bold">Heure</th>
                  <th className="px-3 py-3 font-bold">Commande</th>
                  <th className="px-3 py-3 font-bold">Articles</th>
                  <th className="px-3 py-3 text-right font-bold">Total</th>
                  <th className="px-6 py-3 text-right font-bold">Payée</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/5">
                {rows.map((o) => (
                  <tr key={o.id} className="align-top">
                    <td className="whitespace-nowrap px-6 py-3 tabular-nums text-ink/60">{timeOnly.format(new Date(o.createdAt))}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className="font-bold">{o.mode === "surplace" ? `Table ${o.table}` : o.name}</span>
                      <span className="block text-xs text-ink/45">
                        #{o.id}
                        {o.mode === "surplace" ? (o.server ? ` · ${o.server}` : "") : " · Pour emporter"}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-ink/75">
                      {o.lines.map((l) => `${l.qty}× ${l.name.replace(/^Pizza /, "")}${l.size ? ` ${l.size}` : ""}`).join(", ")}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums">{money.format(o.total)}</td>
                    <td className="px-6 py-3 text-right">
                      {o.paid ? (
                        <span className="rounded-full bg-green-700/10 px-2.5 py-1 text-xs font-bold text-green-800">Payée</span>
                      ) : (
                        <span className="rounded-full bg-ink/5 px-2.5 py-1 text-xs font-bold text-ink/50">Non payée</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-6 py-16 text-center text-sm text-ink/45">
              {day.length ? "Aucune commande ne correspond." : "Aucune commande aujourd'hui pour l'instant."}
            </p>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

/**
 * Automatic printing on this device: black when on, grey when off. Meant for the
 * computer next to the kitchen printer, so tickets don't print twice.
 */
/**
 * Ticket printing on this device: when (never, when an order is opened, as soon as it arrives),
 * how (the browser's print window, or RawBT on an Android tablet with a Bluetooth printer) and
 * the paper's width. Black with a dot when this device prints.
 */
function AutoPrintButton() {
  const [print, setPrint] = usePrintSettings();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const on = print.mode !== "off";
  const pill = (active: boolean) => `rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${active ? "bg-ink text-paper" : "bg-ink/5 text-ink/60 hover:bg-ink/10 hover:text-ink"}`;
  const MODES: { id: PrintMode; label: string; hint: string }[] = [
    { id: "off", label: "Jamais", hint: "Cet appareil n'imprime pas tout seul (le bouton Imprimer reste là)." },
    { id: "open", label: "À l'ouverture", hint: "Toucher une commande l'accepte et imprime son ticket, la première fois seulement." },
    { id: "arrival", label: "À l'arrivée", hint: "Chaque nouvelle commande et chaque ajout s'impriment dès qu'ils arrivent." },
  ];

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Impression des tickets sur cet appareil"
        title="Impression des tickets"
        className={`relative flex h-10 w-9 items-center justify-center transition-colors ${on || open ? "text-ink" : "text-ink/35 hover:text-ink/70"}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={on ? 2.1 : 1.8} className="h-5 w-5" aria-hidden="true">
          <path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2" strokeLinejoin="round" />
          <rect x="7" y="14" width="10" height="6" rx="1" strokeLinejoin="round" />
        </svg>
        {on && <span className="absolute right-0.5 top-1.5 h-2 w-2 rounded-full bg-green-600 ring-2 ring-white" aria-hidden="true" />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Impression des tickets"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-0 top-full z-40 mt-2 w-80 origin-top-right rounded-2xl border border-ink/10 bg-white p-4 shadow-xl"
          >
            <p className="font-display font-bold">Impression sur cet appareil</p>
            <p className="mt-0.5 text-xs text-ink/50">Réglez-la sur la tablette à côté de l'imprimante seulement.</p>

            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-ink/45">Imprimer</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {MODES.map((m) => (
                <button key={m.id} onClick={() => setPrint({ mode: m.id })} aria-pressed={print.mode === m.id} className={pill(print.mode === m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-ink/50">{MODES.find((m) => m.id === print.mode)!.hint}</p>

            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-ink/45">Avec</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button onClick={() => setPrint({ method: "browser" })} aria-pressed={print.method === "browser"} className={pill(print.method === "browser")}>
                Navigateur
              </button>
              <button onClick={() => setPrint({ method: "rawbt" })} aria-pressed={print.method === "rawbt"} className={pill(print.method === "rawbt")}>
                RawBT (tablette Android)
              </button>
            </div>
            <p className="mt-1.5 text-xs text-ink/50">
              {print.method === "rawbt"
                ? "Le ticket part directement à l'imprimante Bluetooth jumelée dans l'application RawBT, sans fenêtre d'impression."
                : "La fenêtre d'impression du navigateur s'ouvre pour chaque ticket."}
            </p>

            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-ink/45">Papier</p>
            <div className="mt-2 flex gap-1.5">
              {([80, 58] as const).map((w) => (
                <button key={w} onClick={() => setPrint({ paper: w })} aria-pressed={print.paper === w} className={pill(print.paper === w)}>
                  {w} mm
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The kitchen board's filter button: how cards are grouped, when finished ones leave, which orders show. */
function KitchenFilterMenu({
  group,
  onGroup,
  filters,
  onChange,
  active,
}: {
  group: KitchenGroup;
  onGroup: (g: KitchenGroup) => void;
  filters: KitchenFilters;
  onChange: (f: Partial<KitchenFilters>) => void;
  active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const pill = (on: boolean) => `rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${on ? "bg-ink text-paper" : "bg-ink/5 text-ink/60 hover:bg-ink/10 hover:text-ink"}`;

  return (
    <div ref={box} className="relative">
      {/* Icon only, like the history button beside it. */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Filtres"
        title="Filtres"
        className={`relative flex h-10 w-9 items-center justify-center transition-colors ${open ? "text-ink" : "text-ink/45 hover:text-ink"}`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true">
          <path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" strokeLinejoin="round" />
        </svg>
        {active && <span className="absolute right-0.5 top-1.5 h-2 w-2 rounded-full bg-red-600 ring-2 ring-white" aria-label="(modifiés)" />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Filtres de la cuisine"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-0 top-full z-40 mt-2 w-72 origin-top-right rounded-2xl border border-ink/10 bg-white p-4 shadow-xl"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-ink/45">Afficher</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {GROUPS.map((g) => (
                <button key={g.id} onClick={() => onGroup(g.id)} aria-pressed={group === g.id} className={pill(group === g.id)}>
                  {g.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-ink/45">
              {group === "envois" ? "Une carte par envoi : une table qui recommande a une nouvelle carte." : "Une carte par table, avec chaque envoi et où il en est."}
            </p>

            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-ink/45">Couleur des cartes</p>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {CARD_LOOKS.map((l) => (
                <button key={l.id} onClick={() => onChange({ look: l.id })} aria-pressed={filters.look === l.id} className="flex flex-col items-center gap-1.5">
                  {/* A small new (orange) and accepted (green) card in that look. */}
                  <span className={`flex w-full gap-1 rounded-lg p-1 ring-2 transition-colors ${filters.look === l.id ? "ring-ink" : "ring-transparent hover:ring-ink/20"}`}>
                    {(["nouvelle", "preparation"] as const).map((st) => (
                      <span key={st} className={`h-7 flex-1 rounded border ${cardTone(l.id, st)}`} />
                    ))}
                  </span>
                  <span className={`text-[11px] font-bold ${filters.look === l.id ? "text-ink" : "text-ink/55"}`}>{l.label}</span>
                </button>
              ))}
            </div>

            <p className="mt-4 text-xs font-bold uppercase tracking-wider text-ink/45">Commandes</p>
            <div className="mt-2 flex flex-col gap-2">
              {(
                [
                  ["tables", "Sur place (tables)"],
                  ["pickup", "Pour emporter"],
                  ["keepDone", "Garder les terminées payées"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="flex items-center justify-between gap-3 text-sm font-semibold">
                  {label}
                  <input
                    type="checkbox"
                    checked={filters[k]}
                    onChange={(e) => onChange({ [k]: e.target.checked })}
                    className="h-5 w-5 accent-red-600"
                  />
                </label>
              ))}
            </div>
            <p className="mt-3 text-xs text-ink/45">Une commande terminée et payée quitte le tableau après 1 minute. Elle reste dans l'historique du jour.</p>
            {active && (
              <button
                onClick={() => {
                  onGroup("envois");
                  onChange(DEFAULT_FILTERS);
                }}
                className="mt-4 text-xs font-bold text-ink/50 hover:text-ink"
              >
                Réinitialiser
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Card colour by where the order stands, so a new one cannot be mistaken for an old one:
 * orange = new, waiting to be accepted · green = accepted (being prepared) · white = finished.
 * Four looks, picked in the kitchen's Filtres (« Plein » by default).
 */
type CardLook = "plein" | "doux" | "ligne" | "aucun";
const CARD_LOOKS: { id: CardLook; label: string }[] = [
  { id: "plein", label: "Plein" },
  { id: "doux", label: "Doux" },
  { id: "ligne", label: "Ligne" },
  { id: "aucun", label: "Blanc" },
];
const WHITE_CARD = "bg-white border-ink/10";
function cardTone(look: CardLook, status: OrderStatus) {
  if (look === "aucun" || isDone(status)) return WHITE_CARD;
  const isNew = status === "nouvelle";
  if (look === "plein") return isNew ? "kcard-solid bg-orange border-orange" : "kcard-solid bg-green-700 border-green-700";
  if (look === "ligne") return `${WHITE_CARD} border-t-[5px] ${isNew ? "border-t-orange" : "border-t-green-700"}`;
  return isNew ? "bg-orange/25 border-orange ring-2 ring-orange/40" : "bg-green-700/10 border-green-700/45";
}

/** « Accepter »: the order is taken (it turns green and moves to « En préparation »). */
function AcceptButton({ onAccept }: { onAccept: () => void }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onAccept();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      data-accept
      className="inline-flex h-10 items-center gap-1.5 rounded-full bg-green-700 px-4 text-xs font-bold text-snow hover:bg-green-800 transition-colors"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-4 w-4" aria-hidden="true">
        <path d="m5 12.5 4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Accepter
    </button>
  );
}

/** Prints the order's ticket (thermal printer, 80 mm). */
function PrintButton({ o, round, printed }: { o: Stored<Order>; round?: Round; printed?: boolean }) {
  const label = printed ? "Réimprimer le ticket" : "Imprimer le ticket";
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        printOrder(o, round);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      aria-label={label}
      title={label}
      className="flex h-10 w-10 items-center justify-center rounded-full bg-ink/5 text-ink/60 hover:bg-ink/10 hover:text-ink transition-colors"
    >
      {printed ? (
        // Printed already: the arrow says « again ».
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true">
          <path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h7" strokeLinejoin="round" />
          <path d="M20 13a4 4 0 1 1-1.2-2.8M20 8.5v2.5h-2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true">
          <path d="M7 9V4h10v5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2" strokeLinejoin="round" />
          <rect x="7" y="14" width="10" height="6" rx="1" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

/** Red flag when the customer's note mentions an allergy. */
function AllergyFlag({ notes }: { notes?: string }) {
  if (!hasAllergy(notes)) return null;
  return <p className="rounded-lg bg-red-600 px-2.5 py-1.5 text-center text-sm font-extrabold uppercase tracking-wide text-snow">⚠ Allergie</p>;
}

/** Kitchen card for one round of an order: who it is for, when, and the dishes. */
function RoundCard({ o, round, rounds, now, look }: { o: Stored<Order>; round: Round; rounds: number; now: number; look: CardLook }) {
  return (
    <article className={`rounded-xl border p-4 flex flex-col gap-3 transition-colors ${cardTone(look, round.status)}`}>
      <div className="flex items-start justify-between gap-2">
        <OrderKind o={o} />
        <span className="shrink-0 text-right text-xs text-ink/45 tabular-nums">
          {rounds > 1 && (
            <span className={`mb-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${round.n ? "bg-red-600 text-snow" : "bg-ink/5 text-ink/60"}`}>
              {roundName(round.n)}
            </span>
          )}
          <span className="block font-bold text-ink/70">{timeOnly.format(new Date(round.at))}</span>
          <SampleTag show={o.sample} />
        </span>
      </div>
      {o.mode !== "surplace" && <p className="-mt-1 font-semibold leading-tight">{o.name}</p>}
      <RoundTimer round={round} now={now} />
      <RoundLines lines={round.lines} />
      {round.n === 0 && <AllergyFlag notes={o.notes} />}
      {round.n === 0 && o.notes && <p className="knote rounded-lg bg-white/70 px-2.5 py-1.5 text-xs text-ink/75 break-words">{o.notes}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-3">
        <span className="text-xs font-semibold text-ink/55">{o.mode === "surplace" && o.server ? o.server : ""}</span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {round.status === "nouvelle" && <AcceptButton onAccept={() => openedInKitchen(o, [round])} />}
          <PrintButton o={o} round={round} printed={!!round.printedAt} />
          <PaidCoin o={o} />
        </div>
      </div>
    </article>
  );
}

/** Kitchen card for a whole table: every round with where it stands. */
function TableRoundsCard({ o, rounds, now, look }: { o: Stored<Order>; rounds: Round[]; now: number; look: CardLook }) {
  // The table's clock runs from its oldest round still waiting.
  const waiting = rounds.find((r) => !isDone(r.status));
  const tone = cardTone(look, rounds.some((r) => r.status === "nouvelle") ? "nouvelle" : rounds.some((r) => r.status === "preparation") ? "preparation" : "terminee");
  return (
    <article className={`rounded-xl border p-4 flex flex-col gap-3 transition-colors ${tone}`}>
      <div className="flex items-start justify-between gap-2">
        <OrderKind o={o} />
        <span className="shrink-0 text-right text-xs tabular-nums">
          <span className="block font-bold text-ink/70">{timeOnly.format(new Date(o.createdAt))}</span>
          <SampleTag show={o.sample} />
        </span>
      </div>
      {o.mode !== "surplace" && <p className="-mt-1 font-semibold leading-tight">{o.name}</p>}
      <RoundTimer round={waiting ?? rounds[rounds.length - 1]} now={now} />
      <ol className="flex flex-col gap-3">
        {rounds.map((r) => {
          const done = r.status === "terminee" || r.status === "prete";
          return (
            <li key={r.key} className={`flex flex-col gap-1.5 ${done && rounds.length > 1 ? "opacity-45" : ""}`}>
              {/* One round only: the column already says where it stands. */}
              {rounds.length > 1 && (
                <p className="flex items-center justify-between gap-2 text-xs font-bold text-ink/60">
                  <span className="min-w-0 truncate">
                    {roundName(r.n)} · {timeOnly.format(new Date(r.at))}
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${ROUND_STATUS[r.status].cls}`}>{ROUND_STATUS[r.status].label}</span>
                </p>
              )}
              <RoundLines lines={r.lines} max={4} />
            </li>
          );
        })}
      </ol>
      <AllergyFlag notes={o.notes} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-3">
        <span className="text-xs font-semibold text-ink/55">{o.mode === "surplace" && o.server ? o.server : ""}</span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {rounds.some((r) => r.status === "nouvelle") && (
            <AcceptButton onAccept={() => openedInKitchen(o, rounds)} />
          )}
          <PrintButton o={o} printed={rounds.every((r) => !!r.printedAt)} />
          <PaidCoin o={o} />
        </div>
      </div>
    </article>
  );
}

/** "Sur place" view: one card per open table, the table number large. */
/** Minutes since an order came in, refreshed every 30 seconds. */
function useElapsed(iso: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  return `il y a ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

function TableCard({ o, onOpen }: { o: Stored<Order>; onOpen: () => void }) {
  const items = o.lines.reduce((n, l) => n + l.qty, 0);
  const elapsed = useElapsed(o.createdAt);
  return (
    <article
      onClick={onOpen}
      className="cursor-pointer rounded-2xl bg-white border border-ink/10 p-5 flex flex-col gap-4 hover:border-ink/30 transition-colors"
    >
      <div className="flex items-start justify-between gap-3">
        <OrderKind o={o} />
        <PaidCoin o={o} />
      </div>

      <div>
        <p className="flex items-center gap-1.5 text-sm font-semibold text-ink/75" title={timeOnly.format(new Date(o.createdAt))}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4 text-ink/45" aria-hidden="true">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 7.5V12l3 2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {elapsed}
        </p>
        {o.server && (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-ink/75">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ink/10 text-[10px] font-bold">{o.server.charAt(0)}</span>
            {o.server}
          </p>
        )}
        <p className="mt-1 text-sm text-ink/60">
          {items} article{items > 1 ? "s" : ""}
          {o.notes && <span className="ml-1.5 rounded bg-orange/15 px-1.5 py-0.5 text-[11px] font-bold text-ink/70">Note</span>}
        </p>
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-ink/10 pt-3">
        <span className="font-display text-xl font-bold tabular-nums">{money.format(o.total)}</span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            update("orders", o.id, { closed: true });
          }}
          className="rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-paper hover:bg-ink/85 transition-colors"
        >
          Libérer
        </button>
      </div>
    </article>
  );
}

function TablesDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[95] flex items-stretch md:items-center justify-center bg-night/50 md:p-6" onClick={onClose} data-lenis-prevent>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tables-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col bg-white md:h-auto md:max-h-[90vh] md:max-w-4xl md:rounded-3xl md:overflow-hidden"
      >
        <header className="flex items-center justify-between gap-4 border-b border-ink/10 px-5 py-4 md:px-7">
          <div>
            <h2 id="tables-title" className="font-display font-extrabold text-xl md:text-2xl">
              Tables
            </h2>
            <p className="text-xs text-ink/50">Les mêmes que dans Réservations : un changement ici s'y applique aussi.</p>
          </div>
          <button onClick={onClose} aria-label="Fermer" className="relative h-10 w-10 shrink-0 rounded-full text-ink/60 hover:bg-ink/5">
            <span className="absolute left-1/2 top-1/2 h-[1.5px] w-5 -translate-x-1/2 bg-current rotate-45" />
            <span className="absolute left-1/2 top-1/2 h-[1.5px] w-5 -translate-x-1/2 bg-current -rotate-45" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Tables />
        </div>
      </div>
    </div>
  );
}

type OrdersView = "salle" | "cuisine";
const VIEW_KEY = "patatheque-orders-view"; // remembered per device: the kitchen tablet stays on Cuisine

/**
 * How the kitchen board shows orders: one card per round sent to the kitchen (a table
 * that orders again gets a second card), or one card per table with each round inside.
 */
type KitchenGroup = "envois" | "tables";
const GROUP_KEY = "patatheque-kitchen-group";
const FILTER_KEY = "patatheque-kitchen-filters";

/** What the kitchen board shows, chosen in its filter menu and remembered per device. */
type KitchenFilters = {
  tables: boolean;
  pickup: boolean;
  /** Keep finished, paid orders on the board instead of moving them to the day's history. */
  keepDone: boolean;
  /** How the cards show where they stand (colour). */
  look: CardLook;
};
const DEFAULT_FILTERS: KitchenFilters = { tables: true, pickup: true, keepDone: false, look: "plein" };
/** A finished and paid round stays this long on the board (in case of a wrong tap), then goes to the history. */
const LEAVE_AFTER = 60_000;
const GROUPS: { id: KitchenGroup; label: string; icon: ReactNode }[] = [
  {
    id: "envois",
    label: "Par envoi",
    icon: (
      <>
        <rect x="4" y="4" width="7" height="7" rx="1.5" />
        <rect x="13" y="4" width="7" height="7" rx="1.5" />
        <rect x="4" y="13" width="7" height="7" rx="1.5" />
        <rect x="13" y="13" width="7" height="7" rx="1.5" />
      </>
    ),
  },
  {
    id: "tables",
    label: "Par table",
    icon: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <path d="M8 9h8M8 13h8M8 17h5" strokeLinecap="round" />
      </>
    ),
  },
];
const STATUS_ORDER: OrderStatus[] = ["nouvelle", "preparation", "prete", "terminee"];

type KitchenItem = BoardItem & { o: Stored<Order>; rounds: Round[]; round?: Round };

const VIEWS: { id: OrdersView; label: string; hint: string; icon: ReactNode }[] = [
  {
    id: "salle",
    label: "Salle",
    hint: "Les tables : qui a commandé quoi, et qui a payé",
    icon: <path d="M3 9h18M5 9v10M19 9v10M8 9l1-4h6l1 4M9 14h6" strokeLinecap="round" strokeLinejoin="round" />,
  },
  {
    id: "cuisine",
    label: "Cuisine",
    hint: "Toutes les commandes, de la réception à la sortie",
    icon: (
      <>
        <path d="M7 13.5a4 4 0 0 1-.6-7.9 5 5 0 0 1 9.2 0 4 4 0 0 1-.6 7.9" strokeLinejoin="round" />
        <path d="M7 13.5V19h10v-5.5M7 16.5h10" strokeLinejoin="round" />
      </>
    ),
  },
];

function Orders({ orders, user }: { orders: Stored<Order>[]; user: Member }) {
  const [view, setView] = useState<OrdersView>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "cuisine" ? "cuisine" : "salle";
    } catch {
      return "salle";
    }
  });
  const pickView = (v: OrdersView) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // ignore
    }
  };
  const [group, setGroup] = useState<KitchenGroup>(() => {
    try {
      return localStorage.getItem(GROUP_KEY) === "tables" ? "tables" : "envois";
    } catch {
      return "envois";
    }
  });
  const pickGroup = (g: KitchenGroup) => {
    setGroup(g);
    try {
      localStorage.setItem(GROUP_KEY, g);
    } catch {
      // ignore
    }
  };
  const [filters, setFilters] = useState<KitchenFilters>(() => {
    try {
      return { ...DEFAULT_FILTERS, ...JSON.parse(localStorage.getItem(FILTER_KEY) ?? "{}") };
    } catch {
      return DEFAULT_FILTERS;
    }
  });
  const changeFilters = (f: Partial<KitchenFilters>) => {
    const next = { ...filters, ...f };
    setFilters(next);
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };
  // Timers on the cards and finished rounds leaving the board follow the clock.
  const now = useNow(30_000);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // From the kitchen board, an order opens on the wide ticket (with every round), the one tapped highlighted.
  const [openWide, setOpenWide] = useState(false);
  const [openRound, setOpenRound] = useState<number | undefined>();

  // Finished and paid: a minute later it leaves the board (it stays in the day's history).
  // Finished but not paid yet stays, so nobody forgets to collect.
  const gone = (o: Stored<Order>, r: Round) =>
    !filters.keepDone && !!o.paid && isDone(r.status) && Date.now() - Math.max(Date.parse(r.doneAt ?? r.at), Date.parse(o.paidAt ?? o.createdAt)) > LEAVE_AFTER;
  let hidden = 0;
  const kitchenItems: KitchenItem[] = orders.flatMap((o) => {
    if (o.mode === "surplace" ? !filters.tables : !filters.pickup) return [];
    const all = orderRounds(o);
    const rounds = group === "envois" ? all.filter((r) => !gone(o, r)) : all.every((r) => gone(o, r)) ? [] : all;
    hidden += all.length - rounds.length;
    if (!rounds.length) return [];
    if (group === "envois") return rounds.map((r) => ({ key: r.key, status: r.status, rank: r.rank, at: r.at, o, rounds, round: r }));
    // A table sits in the column of its least advanced round: new dishes keep it in Nouvelles.
    const status = STATUS_ORDER[Math.min(...rounds.map((r) => STATUS_ORDER.indexOf(r.status === "prete" ? "terminee" : r.status)))];
    return [{ key: o.id, status, rank: o.rank, at: o.createdAt, o, rounds }];
  });
  const filtered = filters.keepDone || !filters.tables || !filters.pickup || group !== "envois" || filters.look !== DEFAULT_FILTERS.look;
  const [history, setHistory] = useState(false);
  // The board ticks every 30 s; a paid order that just finished is checked again right after its minute.
  useEffect(() => {
    const soon = orders.some((o) => o.paid && o.paidAt && Date.now() - Date.parse(o.paidAt) < LEAVE_AFTER);
    if (!soon) return;
    const t = window.setTimeout(() => setTick((n) => n + 1), 5_000);
    return () => window.clearTimeout(t);
  });
  const [, setTick] = useState(0);
  function moveItem(it: KitchenItem, patch: { rank: number; status?: OrderStatus }) {
    if (it.round) return updateRound(it.o, it.round.n, patch);
    // A whole table moved to another column: every round goes there.
    if (patch.status) for (const r of it.rounds) if (r.status !== patch.status && r.n > 0) updateRound(it.o, r.n, { status: patch.status });
    updateRound(it.o, 0, patch.status && patch.status !== it.rounds[0].status ? { rank: patch.rank, status: patch.status } : { rank: patch.rank });
  }
  const opened = orders.find((o) => o.id === openId);
  const [editingTables, setEditingTables] = useState(false);
  // Salle: tables still seated. Closing a table is the waiter's call, apart from the kitchen's status.
  const openTables = orders
    .filter((o) => o.mode === "surplace" && !o.closed)
    // In table order (1, 2, 5, 7…), not in the order they came in.
    .sort((a, b) => (a.table ?? "").localeCompare(b.table ?? "", "fr", { numeric: true }) || a.createdAt.localeCompare(b.createdAt));

  return (
    <>
      <SectionHead
        title="Commandes"
        desc={VIEWS.find((v) => v.id === view)!.hint + "."}
      />
      {adding && (
        <NewOrderDialog
          user={user}
          onClose={() => setAdding(false)}
          onOpenOrder={(id) => {
            setAdding(false);
            setOpenId(id);
          }}
        />
      )}
      {opened && (
        <NewOrderDialog
          key={opened.id}
          user={user}
          order={opened}
          wide={openWide}
          kitchen={openWide}
          focusRound={openRound}
          onClose={() => setOpenId(null)}
          onOpenOrder={setOpenId}
        />
      )}
      {editingTables && <TablesDialog onClose={() => setEditingTables(false)} />}
      <AnimatePresence>{history && <DayHistory orders={orders} onClose={() => setHistory(false)} />}</AnimatePresence>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs id="orders-view" label="Vue" items={VIEWS} value={view} onChange={pickView} />
        <div className="flex flex-wrap items-center gap-2">
        {/* History for everyone (waiters too); the filters only make sense on the kitchen board. */}
        <div className="flex items-center">
            <button
              onClick={() => setHistory(true)}
              aria-label="Historique du jour"
              title="Historique du jour"
              className="flex h-10 w-9 items-center justify-center text-ink/45 transition-colors hover:text-ink"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true">
                <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M12 8v4l3 2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <AutoPrintButton />
            {view === "cuisine" && <KitchenFilterMenu group={group} onGroup={pickGroup} filters={filters} onChange={changeFilters} active={filtered} />}
          </div>
        <EditButton
          label="Tables"
          title="Modifier les tables"
          onClick={() => setEditingTables(true)}
          icon={<path d="M3 9h18M5 9v10M19 9v10M8 9l1-4h6l1 4M9 14h6" strokeLinecap="round" strokeLinejoin="round" />}
        />
        </div>
      </div>

      {view === "salle" ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {/* Always the first card: open a new order, as with the job openings. */}
          <button
            onClick={() => setAdding(true)}
            className="flex min-h-[230px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-ink/15 text-ink/50 hover:border-red-600 hover:text-red-600 transition-colors"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-2xl text-snow">+</span>
            <span className="font-bold">Nouvelle commande</span>
          </button>
          {openTables.map((o) => (
            <TableCard
              key={o.id}
              o={o}
              onOpen={() => {
                setOpenWide(false);
                setOpenRound(undefined);
                setOpenId(o.id);
              }}
            />
          ))}
        </div>
      ) : (
        <KitchenBoard
          items={kitchenItems}
          renderCard={(it) =>
            it.round ? (
              <RoundCard o={it.o} round={it.round} rounds={it.rounds.length} now={now} look={filters.look} />
            ) : (
              <TableRoundsCard o={it.o} rounds={it.rounds} now={now} look={filters.look} />
            )
          }
          doneNote={
            hidden > 0 ? (
              <button onClick={() => setHistory(true)} className="px-1 py-2 text-center text-xs font-semibold text-ink/45 hover:text-ink">
                {hidden} terminée{hidden > 1 ? "s" : ""} et payée{hidden > 1 ? "s" : ""} · Voir l'historique
              </button>
            ) : null
          }
          onOpen={(it) => {
            // Opening an order in the kitchen accepts it, and prints it the first time on the printing device.
            openedInKitchen(it.o, it.round ? [it.round] : it.rounds);
            setOpenWide(true);
            setOpenRound(it.round?.n);
            setOpenId(it.o.id);
          }}
          onMove={moveItem}
          onAdd={() => setAdding(true)}
        />
      )}
    </>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-2xl bg-white border border-ink/10">
      <table className="w-full text-sm text-left">
        <thead className="text-xs uppercase tracking-wider text-ink/45 border-b border-ink/10">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 md:px-5 py-3 font-bold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-ink/5 last:border-0 align-top">
              {r.map((c, j) => (
                <td key={j} className="px-4 md:px-5 py-3.5">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Which pop-up a contact came from (its title), or the 10 % offer from before pop-ups were editable. */
function campaignLabel(r: Data["subscribers"][number]) {
  return r.campaign || (r.code ? "Code 10 %" : "—");
}

function Subscribers({ rows }: { rows: Data["subscribers"] }) {
  return (
    <>
      <SectionHead
        title="Contacts"
        desc="Les courriels et téléphones laissés dans le pop-up. Exportez la liste vers votre outil d'infolettre ou de textos ; seuls les contacts avec consentement peuvent recevoir des offres."
        onExport={
          rows.length
            ? () =>
                downloadCsv("contacts.csv", [
                  ["Courriel", (r: Data["subscribers"][number]) => r.email ?? ""],
                  ["Téléphone", (r: Data["subscribers"][number]) => r.phone ?? ""],
                  ["Campagne", (r: Data["subscribers"][number]) => campaignLabel(r)],
                  ["Consentement", (r: Data["subscribers"][number]) => (r.consent ? "oui" : "non")],
                  ["Langue", (r: Data["subscribers"][number]) => r.lang],
                  ["Date", (r: Data["subscribers"][number]) => dateTime.format(new Date(r.createdAt))],
                ] as never, rows)
            : undefined
        }
      />
      {!rows.length ? (
        <Empty text="Aucune inscription. Le pop-up apparaît après quelques secondes sur le site, une fois par visite." />
      ) : (
        <Table
          head={["Courriel", "Téléphone", "Campagne", "Consentement", "Langue", "Date"]}
          rows={rows.map((r) => [
            <>
              {r.email ?? <span className="text-ink/35">—</span>}
              <SampleTag show={r.sample} />
            </>,
            r.phone ? (
              <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="whitespace-nowrap text-red-600">
                {r.phone}
              </a>
            ) : (
              <span className="text-ink/35">—</span>
            ),
            campaignLabel(r),
            r.consent ? "✓ Oui" : "Non",
            r.lang.toUpperCase(),
            dateTime.format(new Date(r.createdAt)),
          ])}
        />
      )}
    </>
  );
}

function Catering({ rows }: { rows: Data["catering"] }) {
  return (
    <>
      <SectionHead
        title="Demandes traiteur"
        desc="Personnes intéressées par le service traiteur (lancement prévu en 2027)."
        onExport={
          rows.length
            ? () =>
                downloadCsv("traiteur.csv", [
                  ["Nom", (r: Data["catering"][number]) => r.name],
                  ["Courriel", (r: Data["catering"][number]) => r.email],
                  ["Téléphone", (r: Data["catering"][number]) => r.phone],
                  ["Événement", (r: Data["catering"][number]) => r.eventType],
                  ["Date", (r: Data["catering"][number]) => r.date],
                  ["Personnes", (r: Data["catering"][number]) => r.guests],
                  ["Message", (r: Data["catering"][number]) => r.message],
                ] as never, rows)
            : undefined
        }
      />
      {!rows.length ? (
        <Empty text="Aucune demande pour l'instant." />
      ) : (
        <Table
          head={["Nom", "Événement", "Date", "Personnes", "Contact"]}
          rows={rows.map((r) => [
            <>
              {r.name}
              <SampleTag show={r.sample} />
              {r.message && <span className="block text-xs text-ink/50 mt-1 max-w-xs">{r.message}</span>}
            </>,
            r.eventType,
            r.date ?? "—",
            r.guests ?? "—",
            <>
              <span className="block">{r.email}</span>
              <span className="block text-ink/55">{r.phone}</span>
            </>,
          ])}
        />
      )}
    </>
  );
}

function Content() {
  const items = menuCategories.reduce((n, c) => n + c.items.length, 0);
  const blocks = [
    { title: "Menu pour emporter / livraison", value: `${menuCategories.length} catégories · ${items} plats`, note: "Prix, formats et descriptions" },
    { title: "Menu sur place et déjeuner", value: "En attente", note: "Le restaurant doit transmettre ces menus et prix" },
    { title: "Super spéciaux", value: `${specials.length} spéciaux`, note: "Choisir les 3 mis en avant sur l'accueil" },
    { title: "Avis clients", value: `${testimonials.length} avis`, note: "Texte, nom, photo du client et du plat" },
    { title: "Heures et coordonnées", value: "3 plages horaires", note: "Téléphone, adresse, courriel" },
    { title: "Pop-up 10 %", value: PROMO_CODE, note: "Activer/désactiver, taux et conditions" },
  ];
  return (
    <>
      <SectionHead
        title="Contenu du site"
        desc="Tout ce que le restaurant pourra modifier lui-même une fois le site branché à sa base de données. Dans la démo, le contenu est en lecture seule."
      />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {blocks.map((b) => (
          <Card key={b.title} className="flex flex-col">
            <p className="text-sm text-ink/55">{b.title}</p>
            <p className="mt-2 font-display font-bold text-xl">{b.value}</p>
            <p className="mt-1 text-sm text-ink/50 flex-1">{b.note}</p>
            <button disabled className="mt-5 self-start rounded-full border border-ink/15 px-4 py-2 text-xs font-bold text-ink/40 cursor-not-allowed">
              Modifier · avec le back-end
            </button>
          </Card>
        ))}
      </div>
    </>
  );
}



/** Checkbox grid of the panel pages a member may open. Équipe stays with the owner. */
function PermissionPicker({ value, onChange }: { value: Tab[]; onChange: (tabs: Tab[]) => void }) {
  const assignable = TABS.filter((t) => t.id !== "team");
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {assignable.map((t) => {
        const on = value.includes(t.id);
        return (
          <label
            key={t.id}
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm cursor-pointer transition-colors ${
              on ? "border-red-600/40 bg-red-600/5 text-ink" : "border-ink/10 text-ink/60 hover:bg-ink/[0.03]"
            }`}
          >
            <input
              type="checkbox"
              checked={on}
              onChange={(e) => onChange(e.target.checked ? [...value, t.id] : value.filter((x) => x !== t.id))}
              className="h-4 w-4 accent-red-600"
            />
            <TabIcon tab={t.id} />
            <span className="font-semibold">{t.label}</span>
          </label>
        );
      })}
    </div>
  );
}

const ROLE_OPTIONS = (Object.keys(ROLES) as Role[]).filter((r) => r !== "proprietaire");

function PasswordInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [visible, setVisible] = useState(true);
  return (
    <div className="flex gap-2">
      <input
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        minLength={4}
        autoComplete="new-password"
        aria-label="Mot de passe"
        className={`${inputCls} font-mono`}
      />
      <button type="button" onClick={() => setVisible((v) => !v)} className="shrink-0 rounded-xl border border-ink/15 px-3 text-xs font-bold text-ink/60 hover:bg-ink/5">
        {visible ? "Masquer" : "Afficher"}
      </button>
      <button type="button" onClick={() => onChange(generatePassword())} className="shrink-0 rounded-xl bg-ink px-3 text-xs font-bold text-paper">
        Générer
      </button>
    </div>
  );
}

/**
 * The two shared accounts every restaurant gets (whole kitchen, all waiters): a fixed number
 * and only Commandes, Réservations, Menu and Horaires. On the real site the owner switches
 * one on by giving it a password; the demo has them on already.
 */
function SharedAccess({ team, onCreated }: { team: Member[]; onCreated: (c: { email: string; number: string; password: string }) => void }) {
  const [opening, setOpening] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  // These accounts' pages are fixed: one made with an older list is brought up to date.
  useEffect(() => {
    for (const p of SHARED_PROFILES) {
      const m = team.find((x) => x.employeeNumber === p.employeeNumber && x.email === p.email);
      if (m && JSON.stringify(m.tabs ?? []) !== JSON.stringify(p.tabs)) updateMember(m.id, { tabs: p.tabs });
    }
  }, [team]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function activate(p: (typeof SHARED_PROFILES)[number]) {
    setError("");
    setBusy(true);
    try {
      const existing = team.find((m) => m.employeeNumber === p.employeeNumber && m.email === p.email);
      if (existing) {
        // Switched off earlier: a new password, and on again.
        await setPassword(existing.id, pw);
        updateMember(existing.id, { active: true });
      } else {
        await addMember({ name: p.name, email: p.email, employeeNumber: p.employeeNumber, role: p.role, password: pw, tabs: p.tabs });
      }
      onCreated({ email: p.name, number: p.employeeNumber, password: pw });
      setOpening(null);
      setPw("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-8">
      <h2 className="font-display font-bold text-lg">Accès partagés</h2>
      <p className="mb-3 text-sm text-ink/55">
        Un seul accès pour toute la cuisine et un pour tous les serveurs, avec seulement ce qu'il faut pendant le service : pas de prix du menu, de paramètres ni de rapports.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {SHARED_PROFILES.map((p) => {
          const m = team.find((x) => x.employeeNumber === p.employeeNumber && x.email === p.email);
          const on = !!m?.active;
          const open = opening === p.key;
          return (
            <div key={p.key} className={`rounded-2xl border bg-white p-5 ${on ? "border-green-700/30" : "border-ink/10"}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-display text-xl font-bold">{p.name}</p>
                  <p className="text-sm text-ink/55">{p.who}</p>
                </div>
                <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${on ? "bg-green-700/10 text-green-800" : "bg-ink/5 text-ink/55"}`}>
                  <span className={`h-2 w-2 rounded-full ${on ? "bg-green-600" : "bg-ink/25"}`} />
                  {on ? "Actif" : m ? "Désactivé" : "Pas encore activé"}
                </span>
              </div>
              <p className="mt-3 text-sm">
                No d'employé <span className="rounded-md bg-ink px-2 py-0.5 font-mono font-bold text-paper">{p.employeeNumber}</span>
              </p>
              <p className="mt-1.5 text-xs text-ink/50">{p.tabs.map((t) => TAB_LABELS[t] ?? t).join(" · ")}</p>
              {!live && on && (
                <p className="mt-2 text-xs text-ink/50">
                  Démo : mot de passe <span className="font-mono font-bold text-ink">{SHARED_DEMO_PASSWORD[p.key]}</span>
                </p>
              )}

              {open ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (pw.length >= 4) activate(p);
                  }}
                  className="mt-4 flex flex-col gap-2"
                >
                  <label className="flex flex-col gap-1.5 text-sm font-medium">
                    Mot de passe de l'accès {p.name}
                    <div className="flex gap-2">
                      <input value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="new-password" className={`${inputCls} font-mono`} />
                      <button type="button" onClick={() => setPw(generatePassword())} className="shrink-0 rounded-xl bg-ink px-3 text-xs font-bold text-paper">
                        Générer
                      </button>
                    </div>
                    <span className="text-xs font-normal text-ink/45">4 caractères minimum. Toute l'équipe {p.key === "cuisine" ? "de cuisine" : "de service"} l'utilisera.</span>
                  </label>
                  {error && <p className="text-sm text-red-600">{error}</p>}
                  <div className="flex gap-2">
                    <button type="submit" disabled={pw.length < 4 || busy} className="rounded-full bg-red-600 px-5 py-2.5 text-sm font-bold text-snow hover:bg-red-700 disabled:opacity-40">
                      {busy ? "…" : m ? "Réactiver l'accès" : "Activer l'accès"}
                    </button>
                    <button type="button" onClick={() => setOpening(null)} className="rounded-full px-4 py-2.5 text-sm font-bold text-ink/55 hover:bg-ink/5">
                      Annuler
                    </button>
                  </div>
                </form>
              ) : (
                <div className="mt-4 flex flex-wrap gap-2">
                  {!on && (
                    <button
                      onClick={() => {
                        setOpening(p.key);
                        setPw("");
                        setError("");
                      }}
                      className="rounded-full bg-red-600 px-5 py-2.5 text-sm font-bold text-snow hover:bg-red-700"
                    >
                      Activer
                    </button>
                  )}
                  {on && m && (
                    <>
                      <button
                        onClick={() => {
                          setOpening(p.key);
                          setPw("");
                          setError("");
                        }}
                        className="rounded-full bg-ink/5 px-4 py-2.5 text-sm font-bold hover:bg-ink/10"
                      >
                        Nouveau mot de passe
                      </button>
                      <button onClick={() => updateMember(m.id, { active: false })} className="rounded-full px-4 py-2.5 text-sm font-bold text-red-600 hover:bg-red-600/10">
                        Désactiver
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Team({ currentUser }: { currentUser: Member }) {
  const team = useTeam();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("comptoir");
  const [tabs, setTabs] = useState<Tab[]>(ROLES.comptoir.tabs);
  const [password, setPw] = useState(generatePassword);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ email: string; number: string; password: string } | null>(null);
  const [employeeNumber, setEmployeeNumber] = useState(() => nextEmployeeNumber(listTeam()));
  const [resetting, setResetting] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    try {
      const m = await addMember({ name, email, employeeNumber, role, password, tabs });
      setCreated({ email: m.email, number: m.employeeNumber, password });
      setEmployeeNumber(nextEmployeeNumber(listTeam()));
      setName("");
      setEmail("");
      setPw(generatePassword());
      setAdding(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur");
    }
  }

  // The shared Cuisine / Serveurs accounts have their own section above the people.
  const members = [...team].filter((m) => !isSharedProfile(m)).sort((a, b) => Number(!!b.owner) - Number(!!a.owner) || a.name.localeCompare(b.name));

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-5">
        <div>
          <h1 className="font-display font-extrabold text-3xl">Équipe</h1>
          <p className="text-sm text-ink/55 mt-1 max-w-xl">
            Donnez un accès à chaque membre : un courriel, un mot de passe et un rôle. Chaque rôle ne voit que les sections
            dont il a besoin.
          </p>
        </div>
        <button
          onClick={() => {
            setAdding((v) => !v);
            setCreated(null);
          }}
          className="self-start sm:self-auto rounded-full bg-red-600 px-5 py-2.5 text-sm font-bold text-snow hover:bg-red-700"
        >
          {adding ? "Annuler" : "+ Ajouter un membre"}
        </button>
      </div>

      {created && (
        <div role="status" className="mb-5 rounded-2xl border border-green-700/20 bg-green-700/5 p-5 text-sm">
          <p className="font-semibold text-green-800">Accès créé. Transmettez ces identifiants au membre :</p>
          <p className="mt-2 font-mono">
            No d'employé {created.number} · {created.email} · mot de passe {created.password}
          </p>
          <p className="mt-1 text-xs text-ink/50">Le mot de passe ne sera plus affiché ensuite.</p>
        </div>
      )}

      {adding && (
        <form onSubmit={create} className="mb-6 rounded-2xl bg-white border border-ink/10 p-5 md:p-6 grid md:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Nom
            <input value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} />
          </label>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Courriel d'accès
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={inputCls} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              No d'employé
              <input
                value={employeeNumber}
                onChange={(e) => setEmployeeNumber(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                required
                className={`${inputCls} font-mono text-center`}
              />
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Rôle
            <select
              value={role}
              onChange={(e) => {
                const r = e.target.value as Role;
                setRole(r);
                setTabs(ROLES[r].tabs);
              }}
              className={inputCls}
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {ROLES[r].label}
                </option>
              ))}
            </select>
            <span className="text-xs font-normal text-ink/50">Le rôle propose des permissions ; ajustez-les ci-dessous.</span>
          </label>
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            Mot de passe
            <PasswordInput value={password} onChange={setPw} />
            <span className="text-xs font-normal text-ink/50">4 caractères minimum.</span>
          </div>
          <div className="md:col-span-2">
            <p className="text-sm font-medium mb-2">Pages visibles dans le panneau</p>
            <PermissionPicker value={tabs} onChange={setTabs} />
          </div>
          {error && (
            <p role="alert" className="md:col-span-2 text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="md:col-span-2">
            <button type="submit" disabled={!tabs.length} className="rounded-full bg-ink px-6 py-3 text-sm font-bold text-paper disabled:opacity-40">
              Créer l'accès
            </button>
          </div>
        </form>
      )}

      <SharedAccess team={team} onCreated={setCreated} />

      <h2 className="mb-3 font-display font-bold text-lg">Membres</h2>
      <ul className="flex flex-col gap-3">
        {members.map((m) => (
          <li key={m.id} className={`rounded-2xl bg-white border border-ink/10 ${m.active ? "" : "opacity-60"}`}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 p-4 md:p-5">
              <span className="w-10 h-10 shrink-0 rounded-full bg-red-600 text-snow flex items-center justify-center font-display font-bold">
                {m.name.charAt(0)}
              </span>
              <div className="flex-1 min-w-[180px]">
                <p className="font-semibold">
                  {m.name}
                  {m.id === currentUser.id && <span className="ml-2 text-xs font-normal text-ink/45">(vous)</span>}
                  {!m.active && <span className="ml-2 rounded bg-ink/5 px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink/50">Désactivé</span>}
                </p>
                <p className="text-sm text-ink/55">
                  <span className="mr-2 rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs font-bold text-ink/70">No {m.employeeNumber}</span>
                  {m.email}
                </p>
                <p className="text-xs text-ink/40 mt-0.5">
                  {m.lastLogin ? `Dernière connexion : ${dateTime.format(new Date(m.lastLogin))}` : "Jamais connecté"}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {TABS.filter((t) => memberTabs(m).includes(t.id)).map((t) => (
                    <span key={t.id} className="rounded-full bg-ink/5 px-2 py-0.5 text-[11px] font-semibold text-ink/60">
                      {t.label}
                    </span>
                  ))}
                  {!m.owner && !TABS.some((t) => memberTabs(m).includes(t.id)) && (
                    <span className="text-[11px] text-red-600">Aucune page</span>
                  )}
                </div>
              </div>

              {m.owner ? (
                <span className="rounded-full bg-ink/5 px-3 py-1.5 text-xs font-bold text-ink/70">{ROLES[m.role].label}</span>
              ) : (
                <>
                  <select
                    value={m.role}
                    onChange={(e) => {
                      const r = e.target.value as Role;
                      updateMember(m.id, { role: r, tabs: ROLES[r].tabs });
                    }}
                    aria-label={`Rôle de ${m.name}`}
                    className="rounded-full border border-ink/15 bg-white px-3 py-2 text-xs font-bold"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {ROLES[r].label}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setEditing(editing === m.id ? null : m.id)}
                      aria-expanded={editing === m.id}
                      className="rounded-full px-3 py-2 text-xs font-bold text-ink/60 hover:bg-ink/5"
                    >
                      Permissions
                    </button>
                    <button
                      onClick={() => {
                        setResetting(resetting === m.id ? null : m.id);
                        setNewPassword(generatePassword());
                      }}
                      className="rounded-full px-3 py-2 text-xs font-bold text-ink/60 hover:bg-ink/5"
                    >
                      Mot de passe
                    </button>
                    <button
                      onClick={() => updateMember(m.id, { active: !m.active })}
                      className="rounded-full px-3 py-2 text-xs font-bold text-ink/60 hover:bg-ink/5"
                    >
                      {m.active ? "Désactiver" : "Réactiver"}
                    </button>
                    <button
                      onClick={() => window.confirm(`Supprimer l'accès de ${m.name} ?`) && removeMember(m.id)}
                      className="rounded-full px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-600/5"
                    >
                      Supprimer
                    </button>
                  </div>
                </>
              )}
            </div>

            {editing === m.id && (
              <div className="border-t border-ink/10 px-4 md:px-5 py-4">
                <p className="text-sm font-medium mb-2">Pages visibles pour {m.name}</p>
                <PermissionPicker value={memberTabs(m)} onChange={(next) => updateMember(m.id, { tabs: next })} />
                <p className="mt-2 text-xs text-ink/45">Enregistré automatiquement. Le membre voit le changement à sa prochaine action.</p>
              </div>
            )}

            {resetting === m.id && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await setPassword(m.id, newPassword);
                  setCreated({ email: m.email, number: m.employeeNumber, password: newPassword });
                  setResetting(null);
                }}
                className="border-t border-ink/10 px-4 md:px-5 py-4 flex flex-col sm:flex-row sm:items-end gap-3"
              >
                <div className="flex-1 flex flex-col gap-1.5 text-sm font-medium">
                  Nouveau mot de passe pour {m.name}
                  <PasswordInput value={newPassword} onChange={setNewPassword} />
                </div>
                <button type="submit" className="rounded-full bg-ink px-5 py-3 text-sm font-bold text-paper">
                  Enregistrer
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>

    </>
  );
}

/** Fills the dashboard with clearly tagged example records so the client can see every view. */
function loadSamples() {
  // Loading them again replaces the earlier examples instead of doubling them.
  for (const c of ["orders", "subscribers", "applications", "catering", "events", "bookings"]) {
    try {
      const key = `patatheque-demo-${c}`;
      const rows = JSON.parse(localStorage.getItem(key) ?? "[]") as { sample?: boolean }[];
      localStorage.setItem(key, JSON.stringify(rows.filter((r) => !r.sample)));
    } catch {
      // ignore
    }
  }
  const ago = (days: number, hours = 0) => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    d.setHours(11 + hours, 15 + days * 7, 0, 0);
    return d.toISOString();
  };
  const sampleOrders: [number, number, Order][] = [
    [0, 1, { mode: "emporter", name: "Client exemple A", phone: "514 555-0101", when: "Dès que possible", lines: [{ name: "Pizza Toute garnie", size: 'Large 14"', price: 25.45, qty: 1, category: "notre-delicieuse-pizza" }, { name: "Liqueur en canette", price: 2.5, qty: 2, category: "les-breuvages" }], subtotal: 30.45, discount: 0, total: 30.45, status: "nouvelle" }],
    [0, 3, { mode: "emporter", name: "Client exemple B", phone: "514 555-0102", when: "18:30", lines: [{ name: "Sous-marin Le Super (tout garni)", size: '10"', price: 16.5, qty: 2, category: "sous-marins" }], subtotal: 33, discount: 3.3, total: 29.7, promoCode: PROMO_CODE, status: "preparation" }],
    [1, 2, { mode: "emporter", name: "Client exemple C", phone: "514 555-0103", when: "Dès que possible", lines: [{ name: "Poutine Toute garnie", size: "Petite", price: 13.95, qty: 2, category: "poutines-speciales" }], subtotal: 27.9, discount: 0, total: 27.9, status: "prete" }],
    [2, 4, { mode: "emporter", name: "Client exemple D", phone: "514 555-0104", when: "Dès que possible", lines: [{ name: "Brochette de poulet (2 bâtons)", price: 24.95, qty: 1, category: "les-repas" }, { name: "Pizza Toute garnie", size: 'Moyenne 12"', price: 25.45, qty: 1, category: "notre-delicieuse-pizza" }], subtotal: 50.4, discount: 0, total: 50.4, status: "terminee", paid: true }],
    [3, 1, { mode: "emporter", name: "Client exemple E", phone: "514 555-0105", when: "12:15", lines: [{ name: "Spécial no 3", price: 28.95, qty: 1, category: "super-speciaux" }], subtotal: 28.95, discount: 0, total: 28.95, status: "terminee", paid: true }],
    [5, 5, { mode: "emporter", name: "Client exemple F", phone: "514 555-0106", when: "Dès que possible", lines: [{ name: "Pizza Toute garnie", size: 'Large 14"', price: 25.45, qty: 2, category: "notre-delicieuse-pizza" }], subtotal: 50.9, discount: 5.09, total: 45.81, promoCode: PROMO_CODE, status: "terminee", paid: true }],
  ];
  const write = <T,>(key: string, rows: T[]) => {
    try {
      const current = JSON.parse(localStorage.getItem(key) ?? "[]");
      localStorage.setItem(key, JSON.stringify([...rows, ...current]));
    } catch {
      // ignore
    }
  };
  write(
    "patatheque-demo-orders",
    sampleOrders.map(([d, h, o], i) => ({ ...o, id: `EX${i + 1}`, createdAt: ago(d, h), sample: true })),
  );
  record("subscribers", { email: "exemple.un@courriel.test", phone: "514 555-0123", consent: true, code: PROMO_CODE, lang: "fr" }, true);
  record("subscribers", { email: "example.two@email.test", consent: true, code: PROMO_CODE, lang: "en" }, true);
  record(
    "applications",
    {
      jobId: "commis-comptoir",
      jobTitle: "Commis au comptoir",
      name: "Candidat exemple",
      email: "candidat@courriel.test",
      phone: "514 555-0199",
      message: "Disponible les soirs et fins de semaine, expérience au comptoir.",
      answers: [
        { label: "Quelles sont tes disponibilités ?", value: "Soirs et fins de semaine" },
        { label: "As-tu déjà travaillé en restauration ?", value: "Oui" },
        { label: "Pourquoi La Patathèque ?", value: "J'habite le quartier et j'y mange depuis que je suis petit." },
      ],
      cv: { name: "cv-exemple.pdf", size: 1336, type: "application/pdf", url: "/demo/cv-exemple.pdf" },
    },
    true,
  );
  record("catering", { name: "Entreprise exemple", email: "evenements@courriel.test", phone: "514 555-0177", eventType: "Événement d'entreprise", date: "2027-03", guests: "40", message: "Dîner d'équipe, pizzas et salades." }, true);
  for (let i = 0; i < 9; i++) record("events", { event: "commander_click", from: "exemple" }, true);
  const today = todayIso();
  const sampleBookings = [
    { time: "12:00", party: 2, name: "Réservation exemple A", phone: "514 555-0110", highChairs: 0, accessible: false },
    { time: "18:00", party: 4, name: "Réservation exemple B", phone: "514 555-0111", highChairs: 1, accessible: false, occasion: "Anniversaire" },
    { time: "18:30", party: 6, name: "Réservation exemple C", phone: "514 555-0112", highChairs: 0, accessible: false },
    { time: "19:00", party: 3, name: "Réservation exemple D", phone: "514 555-0113", highChairs: 0, accessible: true, notes: "Près de l'entrée si possible" },
  ];
  sampleBookings.forEach((b) => addBooking({ date: today, ...b }, true));
  // Two waiters, so orders can be assigned to someone in the demo.
  for (const name of ["Lucía", "Marc"]) {
    const email = `${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()}@exemple.test`;
    if (listTeam().some((m) => m.email === email)) continue;
    addMember({ name, email, employeeNumber: nextEmployeeNumber(listTeam()), role: "serveur", password: generatePassword(), tabs: ROLES.serveur.tabs }).catch(() => {});
  }
}

const THEME_CHOICES: { id: ThemeChoice; label: string; hint: string; icon: ReactNode }[] = [
  {
    id: "auto",
    label: "Auto",
    hint: "Clair le jour, sombre le soir",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
        <path d="M12 4a8 8 0 0 0 0 16Z" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: "light",
    label: "Clair",
    hint: "Toujours clair",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-4 w-4" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </svg>
    ),
  },
  {
    id: "dark",
    label: "Sombre",
    hint: "Toujours sombre",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
        <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
      </svg>
    ),
  },
];

/**
 * Light or dark panel, for the signed-in person on this device. Auto (the default) follows the clock,
 * like the public site: light by day, dark from sunset.
 */
function ThemePicker({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const [choice, setChoice] = useState<ThemeChoice>(() => getThemeChoice(userId));
  const pick = (c: ThemeChoice) => {
    setThemeChoice(userId, c);
    setChoice(c);
  };
  if (compact) {
    const i = THEME_CHOICES.findIndex((c) => c.id === choice);
    const current = THEME_CHOICES[i]!;
    const next = THEME_CHOICES[(i + 1) % THEME_CHOICES.length]!;
    return (
      <button
        onClick={() => pick(next.id)}
        aria-label={`Thème : ${current.label}. Passer à ${next.label}`}
        title={`Thème : ${current.label} (${current.hint})`}
        className="w-11 h-11 flex items-center justify-center rounded-xl text-ink/55 hover:bg-ink/5 hover:text-ink"
      >
        {current.icon}
      </button>
    );
  }
  return (
    <div className="mt-3">
      <div role="radiogroup" aria-label="Thème" className="grid grid-cols-3 gap-0.5 rounded-xl bg-ink/5 p-0.5">
        {THEME_CHOICES.map((c) => (
          <button
            key={c.id}
            role="radio"
            aria-checked={choice === c.id}
            title={c.hint}
            onClick={() => pick(c.id)}
            className={`flex items-center justify-center gap-1.5 rounded-[10px] py-1.5 text-[11px] font-bold transition-colors ${
              choice === c.id ? "bg-white text-ink shadow-sm" : "text-ink/50 hover:text-ink"
            }`}
          >
            {c.icon}
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}
