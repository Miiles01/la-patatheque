import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { restaurant } from "../data/menu";
import { track } from "../lib/analytics";
import { businessInfo, telHref } from "../lib/business";
import { orderRedirectUrl, useCanOrder, useCart } from "../lib/cart";
import { useI18n, type Key } from "../lib/i18n";
import { gsap, reducedMotion, ScrollTrigger, startScroll, stopScroll } from "../lib/motion";
import { setNavHidden } from "../lib/navVisibility";
import { Link, navigate, useRoute, type Route, routeHref } from "../lib/router";
import { reservationSettings } from "../lib/reservations";
import { onlineOrdering } from "../lib/settings";
import { LogoMark } from "./LogoMark";
import { openReservation } from "./ReservationModal";

const LINKS: { to: Route; label: Key; alt: Key }[] = [
  { to: "/", label: "nav.home", alt: "home.tagline" },
  { to: "/menu", label: "nav.menu", alt: "menu.title" },
  { to: "/sur-place", label: "nav.surPlace", alt: "surPlace.title" },
  { to: "/commander", label: "nav.orderShort", alt: "nav.commander" },
  { to: "/traiteur", label: "nav.catering", alt: "catering.badge" },
  { to: "/a-propos", label: "nav.about", alt: "story.kicker" },
  { to: "/carrieres", label: "nav.careers", alt: "careers.titleAlt" },
  { to: "/nous-joindre", label: "nav.contact", alt: "contact.titleAlt" },
];

export const SOCIALS = [
  { label: "Facebook", href: "https://www.facebook.com/patatheque/?locale=fr_CA", icon: <FacebookIcon /> },
  { label: "Instagram", href: "https://www.instagram.com/resto.la.patatheque/", icon: <InstagramIcon /> },
  { label: "TikTok", href: "https://www.tiktok.com/@la.patatheque", icon: <TikTokIcon /> },
  { label: "YouTube", href: "https://youtube.com/@lapatatheque", icon: <YouTubeIcon /> },
];

/** Order buttons: the order page while « Pickup en ligne » is on, RestoMenu while it is off. */
export function commander(from: string) {
  track("commander_click", { from });
  const external = orderRedirectUrl();
  if (external) return void window.location.assign(external);
  navigate(onlineOrdering() ? "/commander" : "/menu");
}

/** Where an order link points (for its href): RestoMenu in the site's language for now, else the order page or the menu. */
export function useOrderHref() {
  const { lang } = useI18n();
  useCart(); // re-reads when Paramètres turns pickup on or off
  return (canOrder: boolean) => orderRedirectUrl(lang) ?? routeHref(canOrder ? "/commander" : "/menu");
}

const NAV_LINE = 36; // px from the top where the bar's content sits

/**
 * True while the bar sits over a section marked data-nav="dark" (photos, red
 * bands, the footer), so the logo and controls can switch to cream.
 */
function useDarkBackdrop(route: Route) {
  const [dark, setDark] = useState(false);

  useLayoutEffect(() => {
    const update = () => {
      const sections = document.querySelectorAll<HTMLElement>('[data-nav="dark"]');
      let over = false;
      sections.forEach((s) => {
        const r = s.getBoundingClientRect();
        if (r.top <= NAV_LINE && r.bottom >= NAV_LINE) over = true;
      });
      setDark(over);
    };
    const trigger = ScrollTrigger.create({ start: 0, end: "max", onUpdate: update, onRefresh: update });
    update();
    return () => trigger.kill();
  }, [route]);

  return dark;
}

function CopyPhone() {
  const { t } = useI18n();
  const { phoneDisplay } = businessInfo.use();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(phoneDisplay);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.location.href = telHref(phoneDisplay);
    }
  }

  // The copy icon only shows while the pointer (or keyboard focus) is on the number.
  return (
    <div
      className="group hidden lg:flex items-center gap-1 text-sm font-semibold text-ink"
    >
      <a href={telHref(phoneDisplay)} className="tabular-nums">
        {phoneDisplay}
      </a>
      <button
        onClick={copy}
        aria-label={copied ? t("nav.copied") : t("nav.copy")}
        title={copied ? t("nav.copied") : t("nav.copy")}
        className={`flex h-8 w-8 items-center justify-center rounded-full transition-[opacity,background-color] duration-200 ${
          copied ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        } hover:bg-ink/5`}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </button>
    </div>
  );
}

/** Hides the header while scrolling down and brings it back when scrolling up (only where `enabled`). */
function useHideOnScroll(enabled: boolean) {
  const [hidden, setHiddenState] = useState(false);
  const setHidden = (v: boolean) => {
    setHiddenState(v);
    setNavHidden(v);
  };
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setHidden(false);
      setScrolled(false);
      return;
    }
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 80);
      if (y < 80) setHidden(false);
      else if (y > last + 4) setHidden(true);
      else if (y < last - 4) setHidden(false);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      setHidden(false);
      setScrolled(false);
    };
  }, [enabled]);

  return { hidden, scrolled };
}

export function Navigation() {
  const { t, lang, setLang } = useI18n();
  const cart = useCart();
  const ordering = cart.modes.length > 0;
  const canOrder = useCanOrder();
  const route = useRoute();
  const [menuOpen, setMenuOpen] = useState(false);
  const dark = useDarkBackdrop(route);
  const onDark = dark && !menuOpen;
  const { hidden: hideOnScroll } = useHideOnScroll(route === "/menu" && !menuOpen);

  return (
    <>
      <header className={`fixed inset-x-0 top-0 z-[80] pointer-events-none transition-transform duration-300 ${hideOnScroll ? "-translate-y-full" : ""}`}>
        <div className="mx-auto max-w-7xl px-5 md:px-10 h-[72px] flex items-center justify-between">
          <Link
            to="/"
            aria-label={t("nav.top")}
            className={`pointer-events-auto block transition-colors duration-500 ${onDark ? "text-paper" : "text-red-600"}`}
          >
            <LogoMark className="h-7 md:h-10" />
          </Link>

          {/* Controls sit on their own cream pill, so unlike the logo they never need to change color. */}
          <div className="pointer-events-auto flex items-center gap-1.5 md:gap-3 rounded-full bg-paper pl-1.5 md:pl-6 pr-1.5 md:pr-2.5 py-2.5">
            <CopyPhone />
            <button
              onClick={() => setLang(lang === "fr" ? "en" : "fr")}
              aria-label={t("nav.lang")}
              className="hidden md:block h-10 min-w-10 rounded-full px-2.5 text-xs font-bold tracking-wider text-ink/70 hover:bg-ink/5 hover:text-ink transition-colors"
            >
              {lang === "fr" ? "EN" : "FR"}
            </button>
            {ordering && (
            <button
              onClick={() => cart.setOpen(true)}
              aria-label={`${t("nav.cart")} (${cart.count})`}
              className="relative flex w-10 h-10 items-center justify-center rounded-full text-ink hover:bg-ink/5 transition-colors"
            >
              <BagIcon />
              {cart.count > 0 && (
                <span className="absolute top-0.5 right-0 min-w-[18px] h-[18px] rounded-full bg-red-600 px-1 text-[10px] font-bold leading-[18px] text-paper text-center">
                  {cart.count}
                </span>
              )}
            </button>
            )}
            <button
              onClick={() => commander("navbar")}
              className="rounded-full bg-red-600 px-4 md:px-5 py-2.5 text-sm font-bold text-paper hover:bg-red-700 transition-colors"
            >
              {canOrder ? t("nav.commander") : t("nav.menu")}
            </button>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? t("nav.close") : t("nav.open")}
              aria-expanded={menuOpen}
              aria-controls="menu-lateral"
              className="group relative w-10 h-10 flex items-center justify-center rounded-full text-ink hover:bg-ink/5 transition-colors"
            >
              <span
                className={`absolute right-[7px] h-[1.5px] bg-current transition-all duration-300 ${
                  menuOpen ? "w-7 rotate-45" : "w-7 -translate-y-[4px] group-hover:w-[18px]"
                }`}
              />
              <span
                className={`absolute right-[7px] h-[1.5px] bg-current transition-all duration-300 ${
                  menuOpen ? "w-7 -rotate-45" : "w-[18px] translate-y-[4px] group-hover:w-7"
                }`}
              />
            </button>
          </div>
        </div>
      </header>

      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  );
}

/** Half-screen panel that slides in from the right: a red curtain first, then the cream panel. */
function SideMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ordering = useCanOrder();
  const orderHref = useOrderHref();
  const { t, lang, setLang } = useI18n();
  const reservations = reservationSettings.use();
  const route = useRoute();
  const rootRef = useRef<HTMLDivElement>(null);
  const pending = useRef<(() => void) | null>(null);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const q = gsap.utils.selector(root);

    if (!mounted.current) {
      mounted.current = true;
      gsap.set(root, { display: "none" });
      return;
    }

    let tl: gsap.core.Timeline;
    if (open) {
      stopScroll();
      tl = gsap
        .timeline()
        .set(root, { display: "block" })
        .set(q(".sm-curtain, .sm-panel"), { xPercent: 102 })
        .set(q(".sm-item"), { opacity: 0, x: 24 })
        .fromTo(q(".sm-scrim"), { opacity: 0 }, { opacity: 1, duration: 0.6 }, 0)
        .to(q(".sm-curtain"), { xPercent: 0, duration: 0.9, ease: "expo.inOut" }, 0)
        .to(q(".sm-panel"), { xPercent: 0, duration: 0.9, ease: "expo.inOut" }, 0.2)
        .to(q(".sm-item"), { opacity: 1, x: 0, duration: 0.7, stagger: 0.05, ease: "quart.out" }, 0.65);
    } else {
      tl = gsap
        .timeline({
          onComplete: () => {
            gsap.set(root, { display: "none" });
            startScroll();
            pending.current?.();
            pending.current = null;
          },
        })
        .to(q(".sm-item"), { opacity: 0, duration: 0.3 }, 0)
        .to(q(".sm-panel"), { xPercent: 102, duration: 0.8, ease: "expo.inOut" }, 0.1)
        .to(q(".sm-curtain"), { xPercent: 102, duration: 0.8, ease: "expo.inOut" }, 0.25)
        .to(q(".sm-scrim"), { opacity: 0, duration: 0.5 }, 0.5);
    }
    if (reducedMotion) tl.progress(1);
    return () => {
      tl.progress(1);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const closeThen = (action: () => void) => {
    pending.current = action;
    onClose();
  };

  return (
    <div
      ref={rootRef}
      id="menu-lateral"
      role="dialog"
      aria-modal="true"
      aria-label="Menu"
      aria-hidden={!open}
      className="fixed inset-0 z-[70]"
      data-lenis-prevent
    >
      <div className="sm-scrim absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="sm-curtain absolute inset-y-0 right-0 w-full md:w-1/2 bg-red-700" />

      <div className="sm-panel absolute inset-y-0 right-0 w-full md:w-1/2 bg-cream overflow-y-auto">
        <div className="min-h-full flex flex-col px-6 md:px-14 pt-24 pb-10">
          <nav className="flex flex-col gap-0.5" aria-label="Navigation principale">
            {LINKS.filter((l) => ordering || l.to !== "/commander").map((link) => (
              <a
                key={link.to}
                href={link.to === "/commander" ? orderHref(true) : routeHref(link.to)}
                aria-current={route === link.to ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  closeThen(() => (link.to === "/commander" ? commander("side-menu-link") : navigate(link.to)));
                }}
                className={`sm-item group relative block h-[1.15em] overflow-hidden font-display font-extrabold text-[clamp(1.9rem,3.6vw,3rem)] leading-[1.15] tracking-[-0.02em] ${
                  route === link.to ? "text-red-600" : "text-ink"
                }`}
              >
                <span className="block transition-transform duration-300 ease-out group-hover:-translate-y-[110%]">
                  {t(link.label)}
                </span>
                <span className="alt absolute inset-x-0 top-full block font-normal tracking-normal text-red-600 transition-transform duration-300 ease-out group-hover:-translate-y-full truncate">
                  {t(link.alt)}
                </span>
              </a>
            ))}
          </nav>

          <div className="sm-item mt-8 flex flex-wrap gap-3">
            <button
              onClick={() => closeThen(() => commander("side-menu"))}
              className="w-fit rounded-full bg-red-600 px-7 py-4 text-sm font-bold text-paper hover:bg-red-700 transition-colors"
            >
              {ordering ? t("nav.commander") : t("nav.menu")}
            </button>
            {reservations.enabled && (
              <button
                onClick={() => closeThen(openReservation)}
                className="w-fit rounded-full border border-ink/20 px-7 py-4 text-sm font-bold text-ink hover:border-red-600 hover:text-red-600 transition-colors"
              >
                {t("book.cta")}
              </button>
            )}
          </div>

          <div className="mt-auto pt-14 grid sm:grid-cols-2 gap-8 text-sm text-ink/75">
            <div className="sm-item md:hidden">
              <p className="alt text-lg text-ink mb-2">Langue · Language</p>
              <div className="inline-grid grid-cols-2 gap-1 rounded-full bg-ink/5 p-1">
                {(["fr", "en"] as const).map((l) => (
                  <button
                    key={l}
                    onClick={() => setLang(l)}
                    aria-pressed={lang === l}
                    className={`rounded-full px-5 py-2 text-xs font-bold ${lang === l ? "bg-paper text-ink shadow-sm" : "text-ink/55"}`}
                  >
                    {l.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="sm-item">
              <p className="alt text-lg text-ink mb-1">{t("nav.address")}</p>
              <a href={restaurant.mapsUrl} target="_blank" rel="noreferrer" className="hover:text-red-600">
                13640, rue Sherbrooke Est
              </a>
            </div>
            <div className="sm-item">
              <p className="alt text-lg text-ink mb-2">{t("nav.follow")}</p>
              <div className="flex gap-3">
                {SOCIALS.map((s) => (
                  <a
                    key={s.label}
                    href={s.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={s.label}
                    className="w-11 h-11 flex items-center justify-center rounded-full border border-ink/20 text-ink hover:border-red-600 hover:text-red-600 transition-colors"
                  >
                    {s.icon}
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
      <path d="M15 8.5h-2c-.83 0-1.5.67-1.5 1.5v2h3.5l-.5 3H11.5v7h-3v-7H6v-3h2.5v-2.3C8.5 6.8 10 5 12.7 5H15v3.5Z" />
    </svg>
  );
}

function TikTokIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
      <path d="M14 4v10.5a3.2 3.2 0 1 1-2.4-3.1" />
      <path d="M14 4c.3 2.2 1.9 3.9 4 4.2V11c-1.5 0-2.9-.5-4-1.4" />
    </svg>
  );
}

function YouTubeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
      <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
      <path d="m10 9.2 5 2.8-5 2.8z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function BagIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-5 h-5" aria-hidden="true">
      <path d="M5 8h14l-1 12H6z" strokeLinejoin="round" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h8" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="w-3.5 h-3.5" aria-hidden="true">
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}
