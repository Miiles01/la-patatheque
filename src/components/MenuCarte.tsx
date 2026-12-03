import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { dishName, type MenuCategory } from "../data/menu";
import { useCart } from "../lib/cart";
import { useMenu } from "../lib/menuStore";
import { categoryEn, useFormatPrice, useI18n } from "../lib/i18n";
import { useChoicePicker, withChoice } from "./ChoicePicker";
import { MenuIcon as Icon, SPECIALS_ICON } from "./MenuIcons";
import { BagIcon } from "./Navigation";
import { scrollToHash } from "../lib/motion";
import { asset } from "../lib/asset";
import { openReservation } from "./ReservationModal";
import { Alt, btnPrimary } from "./ui";
import { businessInfo, telHref } from "../lib/business";
import { reservationSettings } from "../lib/reservations";
import { useNavHidden } from "../lib/navVisibility";

const SPECIALS_ID = "super-speciaux";

/** Order of the sections, as they sit together on the printed menu. */
const GROUPS: { id: string; icon: string; label: string; cats: string[] }[] = [
  { id: "pizzas", icon: "notre-delicieuse-pizza", label: "carte.pizzas", cats: ["notre-delicieuse-pizza", "promos-pizza"] },
  { id: "sous-marins", icon: "sous-marins", label: "carte.subs", cats: ["sous-marins", "sandwichs"] },
  { id: "poutines", icon: "poutines-speciales", label: "carte.poutines", cats: ["poutines-speciales", "specialites-italiennes"] },
  { id: "repas", icon: "les-repas", label: "carte.repas", cats: ["les-repas", "ailes-de-poulet", "les-salades"] },
  { id: "snacks", icon: "les-casse-croutes", label: "carte.snacks", cats: ["les-casse-croutes", "les-breuvages"] },
];

/**
 * The menu: a photo card per section, two by row; tapping one shows that section's dishes (?cat=<id>).
 * With `orderable`, every price becomes a button that drops that dish and size into the cart (takeout).
 */
export function MenuCarte({ orderable = false }: { orderable?: boolean }) {
  const { t, lang } = useI18n();
  const cart = useCart();
  const [toast, setToast] = useState<string | null>(null);
  const navHidden = useNavHidden();

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 1800);
    return () => window.clearTimeout(id);
  }, [toast]);

  const add = (item: { name: string; size?: string; price: number; category?: string }) => {
    cart.add(item);
    setToast(`${item.name}${item.size ? ` · ${item.size}` : ""}`);
  };
  const formatPrice = useFormatPrice();
  const reservations = reservationSettings.use();
  const info = businessInfo.use();
  const { categories, specials } = useMenu();

  // A dish with kinds to pick from (soft drinks) asks which one before going in the cart.
  const [askChoice, choicePicker] = useChoicePicker({ title: t("order.pickChoice"), cancel: t("order.cancel") });

  /** A price: plain text when dining in, an add-to-cart button for takeout. */
  const Price = ({
    value,
    item,
    className = "",
    choices,
  }: {
    value: number;
    item: { name: string; size?: string; category?: string };
    className?: string;
    choices?: string[];
  }) =>
    orderable ? (
      <button
        onClick={() =>
          choices?.length
            ? askChoice({ title: item.name, choices, onPick: (c) => add({ ...item, name: withChoice(item.name, c), price: value }) })
            : add({ ...item, price: value })
        }
        aria-label={`${t("order.add")} ${item.name}${item.size ? ` ${item.size}` : ""}`}
        className={`rounded-full border border-ink/15 px-3 py-1 tabular-nums transition-colors hover:border-red-600 hover:bg-red-600 hover:text-paper active:scale-95 ${className || "font-semibold"}`}
      >
        {formatPrice(value)}
      </button>
    ) : (
      <span className={`tabular-nums ${className || "font-semibold"}`}>{formatPrice(value)}</span>
    );

  const label = (c: MenuCategory) => (lang === "en" ? categoryEn[c.id]?.name ?? c.name : c.name);
  const count = (n: number) => `${n} ${n === 1 ? t("carte.dish") : t("carte.dishes")}`;

  // One card per section, in the order of the printed menu, then the combos.
  const cards = useMemo(() => {
    const rank = (id: string) => {
      const i = GROUPS.findIndex((g) => g.cats.includes(id));
      return i === -1 ? GROUPS.length : i;
    };
    const sorted = categories.map((c, i) => ({ c, i })).sort((x, y) => rank(x.c.id) - rank(y.c.id) || x.i - y.i).map((x) => x.c);
    // Under each card, a taste of what's inside: the first few dishes, then « … » when there are more.
    const preview = (names: string[]) => {
      const unique = [...new Set(names)];
      return unique.slice(0, 3).join(", ") + (unique.length > 3 ? "…" : "");
    };
    const list = sorted.map((c) => ({
      id: c.id,
      title: label(c),
      sub: count(c.items.length),
      preview: preview(c.items.map((i) => i.name)),
      icon: c.icon ?? c.id,
      category: c as MenuCategory | null,
    }));
    if (specials.length)
      list.push({ id: SPECIALS_ID, title: t("order.specials"), sub: count(specials.length), preview: preview(specials.map((s) => s.name)), icon: SPECIALS_ICON, category: null });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, specials, lang]);

  // The open section lives in the address (?cat=…), so the browser's back button returns to the cards.
  const readCat = () => new URLSearchParams(window.location.search).get("cat");
  const [cat, setCat] = useState<string | null>(readCat);
  useEffect(() => {
    const sync = () => setCat(readCat());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const current = cards.find((c) => c.id === cat) ?? null;
  const lastOpened = useRef<string | null>(null);

  const openCat = (id: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("cat", id);
    window.history.pushState({ carte: true }, "", url);
    lastOpened.current = id;
    setCat(id);
  };
  const back = () => {
    if (window.history.state?.carte) return window.history.back();
    const url = new URL(window.location.href);
    url.searchParams.delete("cat");
    window.history.replaceState(null, "", url);
    setCat(null);
  };
  // Opening a section starts at its top; going back lands on the card it came from.
  useLayoutEffect(() => {
    if (current) scrollToHash("#carte", -90, true);
    else if (lastOpened.current) scrollToHash(`#card-${lastOpened.current}`, -110, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  const dishes = (c: MenuCategory) => {
    const multi = c.sizes.length > 1;
    return c.items.map((item, i) => (
      <li key={`${item.name}-${i}`} style={{ "--i": Math.min(i, 12) } as React.CSSProperties} className="py-3.5 border-b border-ink/10 last:border-0">
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-bold text-red-600">{item.name}</span>
          {!multi && item.prices[0] != null && (
            <Price value={item.prices[0]} item={{ name: dishName(c.id, item.name), category: c.id }} choices={item.choices} />
          )}
        </div>
        {item.desc && <p className="mt-0.5 text-sm text-ink/55">{item.desc}</p>}
        {item.note && <p className="mt-0.5 text-xs font-semibold text-ink/50">{item.note}</p>}
        {item.choices?.length ? (
          <p className="mt-0.5 text-sm text-ink/55">
            {t("order.choiceOf")} {item.choices.join(", ")}
          </p>
        ) : null}
        {multi && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink/60">
            {c.sizes.map((s, si) =>
              item.prices[si] == null ? null : (
                <span key={s} className="inline-flex items-center gap-1.5">
                  <b className="font-bold text-ink">{s}</b>{" "}
                  <Price
                    value={item.prices[si]!}
                    item={{ name: dishName(c.id, item.name), size: s, category: c.id }}
                    className="font-normal text-ink"
                    choices={item.choices}
                  />
                </span>
              ),
            )}
          </p>
        )}
      </li>
    ));
  };

  const specialsList = specials.map((s, i) => (
    <li key={s.id} style={{ "--i": Math.min(i, 12) } as React.CSSProperties} className="py-3.5 border-b border-ink/10 last:border-0">
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-bold text-red-600">
          <span className="mr-2 font-bold text-red-600">{s.id}</span>
          {s.name}
        </span>
        <Price value={s.price} item={{ name: `${t("specials.number")} ${s.id} — ${s.name}`, category: SPECIALS_ID }} />
      </div>
      {s.desc && <p className="mt-0.5 text-sm text-ink/55">{s.desc}</p>}
      {s.note && <p className="mt-0.5 text-xs font-semibold text-ink/50">{s.note}</p>}
    </li>
  ));

  return (
    <div id="carte" className={`mx-auto ${current ? "max-w-5xl" : "max-w-4xl"}`}>
      {current ? (
        <section key={current.id} className="pt-2">
          <button
            onClick={back}
            className="inline-flex items-center gap-2 rounded-full bg-ink/5 px-4 py-2 text-sm font-semibold text-ink/70 transition-colors hover:bg-ink/10 hover:text-ink"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 6-6 6 6 6" />
            </svg>
            {t("carte.back")}
          </button>
          {/* Photos keep their own shape (1792 × 2400): full width on a phone, beside the dishes on a wide screen. */}
          <div className="mt-5 md:grid md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:items-start md:gap-10">
            <CardPhoto id={current.id} icon={current.icon} className="aspect-[1792/2400] w-full rounded-3xl md:sticky md:top-28" />
            <div>
              <h2 className="mt-6 font-display text-3xl font-extrabold leading-tight md:mt-0 md:text-4xl">{current.title}</h2>
              {(() => {
                const c = current.category;
                const note = c ? (lang === "en" ? categoryEn[c.id]?.note ?? c.note : c.note) : null;
                return <p className="mt-1.5 text-sm text-ink/55 md:text-base">{note ?? current.sub}</p>;
              })()}
              <ul className="menu-reveal mt-6 rounded-2xl bg-white px-5">{current.category ? dishes(current.category) : specialsList}</ul>
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* Smaller than the page title; always on two lines. */}
          <h2 className="mb-8 text-center font-display text-[clamp(1.9rem,3.4vw,3rem)] font-extrabold leading-[1.05] tracking-[-0.02em] text-ink md:mb-12">
            {t("carte.question")}
            <br />
            <Alt>{t("carte.questionAlt")}</Alt>
          </h2>
          <div className="grid grid-cols-2 gap-3 md:gap-5">
            {cards.map((c) => (
              <button
                key={c.id}
                id={`card-${c.id}`}
                onClick={() => openCat(c.id)}
                className="group flex flex-col text-left transition-transform duration-300 active:scale-[0.98]"
              >
                <CardPhoto id={c.id} icon={c.icon} className="aspect-[1792/2400] w-full rounded-2xl md:rounded-3xl" />
                <span className="block px-1 pb-2 pt-3 md:pt-4">
                  <span className="block font-display text-lg font-extrabold leading-tight md:text-2xl">{c.title}</span>
                  <span className="mt-1 line-clamp-2 text-xs text-ink/55 md:text-sm">{c.preview}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {choicePicker}
      <p className="mt-12 text-center text-xs text-ink/45">{t("order.prices")}</p>

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {orderable ? (
          <button onClick={() => cart.setOpen(true)} className={btnPrimary}>
            {t("order.viewCart")}
            {cart.count > 0 ? ` (${cart.count})` : ""}
          </button>
        ) : reservations.enabled ? (
          <button onClick={openReservation} className={btnPrimary}>
            {t("surPlace.reserve")}
          </button>
        ) : (
          <a href={telHref(info.phoneDisplay)} className={btnPrimary}>
            {t("contact.call")} · {info.phoneDisplay}
          </a>
        )}
      </div>

      {/* Cart bar: slides up from the bottom while the header is tucked away (scrolling down) or right after adding a dish,
          and slides back down when the header returns. */}
      <AnimatePresence>
        {orderable && (navHidden || toast) && (
          <motion.div
            key="cart-bar"
            role="status"
            initial={{ y: 96, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 96, opacity: 0, scale: 0.96, transition: { duration: 0.28, ease: [0.4, 0, 1, 1] } }}
            transition={{ type: "spring", stiffness: 360, damping: 30, mass: 0.9 }}
            className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex justify-center px-4"
          >
            <button
              onClick={() => cart.setOpen(true)}
              aria-label={t("order.viewCart")}
              className="pointer-events-auto flex max-w-full items-center gap-4 rounded-full bg-ink py-2 pl-5 pr-2 text-paper shadow-xl"
            >
              <span className="min-w-0 truncate text-sm">
                {toast ? (
                  toast
                ) : cart.count > 0 ? (
                  <>
                    <b className="font-bold">{cart.count}</b> {cart.count === 1 ? t("carte.dish") : t("carte.dishes")} · <b className="font-bold">{formatPrice(cart.subtotal)}</b>
                  </>
                ) : (
                  t("cart.empty")
                )}
              </span>
              <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-red-600 text-paper">
                <BagIcon />
                {cart.count > 0 && (
                  <span className="absolute -right-1 -top-1 grid min-w-[18px] place-items-center rounded-full bg-paper px-1 text-[10px] font-bold leading-[18px] text-red-600">{cart.count}</span>
                )}
              </span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Photos of the menu sections (public/menu/<id>.webp). A section without one shows its icon on the same red. */
const PHOTOS = new Set([
  "notre-delicieuse-pizza",
  "promos-pizza",
  "sous-marins",
  "poutines-speciales",
  "sandwichs",
  "les-repas",
  "les-salades",
  "les-casse-croutes",
  "ailes-de-poulet",
  "les-breuvages",
  "specialites-italiennes",
  SPECIALS_ID,
]);

function CardPhoto({ id, icon, className }: { id: string; icon: string; className: string }) {
  const { t } = useI18n();
  if (PHOTOS.has(id))
    return (
      <span className={`block overflow-hidden bg-[#7a0a10] ${className}`}>
        <img
          src={asset(`/menu/${id}.webp`)}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
        />
      </span>
    );
  return (
    <span className={`relative grid place-items-center bg-[#7a0a10] text-paper/85 ${className}`}>
      <Icon id={icon} className="h-16 w-16 md:h-24 md:w-24" />
      <span className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-dashed border-paper/50 px-3 py-1 text-[11px] font-semibold text-paper/80">
        {t("carte.photoSoon")}
      </span>
    </span>
  );
}
