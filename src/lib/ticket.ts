import { businessInfo } from "./business";
import type { Order, OrderLine, Stored } from "./demoStore";
import { menuStore } from "./menuStore";

// Kitchen ticket for a thermal printer (80 mm roll), printed from the browser. Laid out like the
// tickets the restaurant already gets from RestoMenu: header, customer, payment, order number,
// one block per dish (category and price, quantity and dish, size), the customer's request, and
// subtotal, tax, total and grand total.

const money = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
/** « 27 nov. 2026, 5:44 PM », as on the RestoMenu tickets. */
function stamp(d: Date) {
  const h = d.getHours();
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Words that mean "careful: allergy" in the notes (French, English, Spanish). */
export const ALLERGY = /allerg|alergi|anaphyl|arachide|peanut|cacahuate|\bnuts?\b|noix|gluten|lactose|fruits? de mer|shellfish|mariscos|c[oœ]liaque|celiac/i;
export const hasAllergy = (text?: string) => !!text && ALLERGY.test(text);

const MODE: Record<Order["mode"], string> = { emporter: "POUR EMPORTER", livraison: "LIVRAISON", surplace: "SUR PLACE" };

function categoryName(id?: string) {
  if (!id) return "";
  return menuStore.get().categories.find((c) => c.id === id)?.name ?? "";
}

function lineHtml(l: OrderLine) {
  const cat = categoryName(l.category) || "Plat";
  return `<div class="item">
    <div class="row"><span>${esc(cat.toUpperCase())}</span><span class="amt">${money(l.price * l.qty)}</span></div>
    <div class="dish">${l.qty}X ${esc(l.name.toUpperCase())}</div>
    ${l.size ? `<div class="size">TAILLE: ${esc(l.size)}</div>` : ""}
  </div><hr>`;
}

/** A round added to the order later (« Ajout »): printed on its own, with only its dishes. */
export type TicketRound = { n: number; at: string; lines: OrderLine[] };

/** Paper roll width: 80 mm (72 mm printed) or 58 mm (48 mm printed). */
export type PaperWidth = 80 | 58;

export function ticketHtml(o: Stored<Order>, round?: TicketRound, paper: PaperWidth = 80) {
  const info = businessInfo.get();
  const ajout = round && round.n > 0 ? round : undefined;
  const when = new Date(ajout ? ajout.at : o.createdAt);
  const lines = ajout ? ajout.lines : o.lines;
  const num = o.id.replace(/^#/, "");
  const street = info.address.split(",")[0].trim();
  const paid = o.paid ? "PAYÉ" : o.mode === "livraison" ? "À PAYER À LA LIVRAISON" : "À PAYER AU COMPTOIR";
  // The customer's request, flagged like on the RestoMenu tickets when it is about an allergy.
  const request = o.notes && (!ajout || ajout.n === 0) ? o.notes.trim() : "";
  const allergy = hasAllergy(o.notes);
  const flagged = request && allergy && !/\*allergie\*/i.test(request) ? `${request} *ALLERGIE*` : request;
  const sub = ajout ? ajout.lines.reduce((n, l) => n + l.price * l.qty, 0) : o.subtotal;
  const tax = ajout ? 0 : (o.charges ?? []).reduce((n, c) => n + c.amount, 0);

  const customer =
    o.mode === "surplace"
      ? `<div class="big">TABLE ${esc(o.table ?? "")}</div>${o.server ? `<div>SERVEUR: ${esc(o.server.toUpperCase())}</div>` : ""}`
      : `<div>${esc(o.name.toUpperCase())}</div>${o.address ? `<div>${esc(o.address.toUpperCase())}</div>` : ""}${o.phone ? `<div>TEL: ${esc(o.phone)}</div>` : ""}${o.mode === "emporter" ? `<div>POUR: ${esc((o.when || "Dès que possible").toUpperCase())}</div>` : ""}`;

  const totals = ajout
    ? `<div class="row"><span>SOUS-TOTAL AJOUT</span><span class="amt">${money(sub)}</span></div>`
    : `<div class="row"><span>SOUS-TOTAL</span><span class="amt">${money(sub)}</span></div>
${o.discount > 0 ? `<div class="row"><span>RABAIS${o.promoCode ? ` (${esc(o.promoCode)})` : ""}</span><span class="amt">−${money(o.discount)}</span></div>` : ""}
<div class="row"><span>TAXE</span><span class="amt">${money(tax)}</span></div>
<div class="row"><span>TOTAL</span><span class="amt">${money(o.total)}</span></div>
<div class="row"><span>GRAND TOTAL</span><span class="amt">${money(o.total)}</span></div>`;

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Ticket #${esc(num)}</title><style>
@page { size: ${paper}mm auto; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
body { width: ${paper === 58 ? 48 : 72}mm; margin: 0 auto; padding: 4mm 0 8mm; font: 15px/1.35 "Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif; font-stretch: condensed; text-transform: uppercase; }
.c { text-align: center; }
h1 { margin: 0 0 1mm; font-size: 21px; font-weight: 400; letter-spacing: .03em; }
hr { border: 0; border-top: 1px dashed #000; margin: 2.5mm 0; }
.big { font-size: 18px; }
.row { display: flex; justify-content: space-between; gap: 4mm; align-items: baseline; }
.amt { white-space: nowrap; }
.item { margin: 1mm 0; break-inside: avoid; }
.dish { margin-top: 1mm; }
.size, .req { text-transform: none; font-size: 14px; margin-top: 1mm; }
.req { white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
.totals .row { margin: .6mm 0; }
</style></head><body>
<div class="c"><h1>LA PATATHÈQUE</h1>
<div>${esc(street.toUpperCase())}, QC, CA</div>
<div>TEL: ${esc(info.phoneDisplay)}</div>
<div style="text-transform:none">${stamp(when)}</div></div>
<hr>
${customer}
<hr>
<div class="c big">${paid}</div>
<hr>
<div class="c big">COMMANDE #${esc(num)} - ${ajout ? `AJOUT N° ${ajout.n}` : MODE[o.mode]}</div>
<hr>
${lines.map(lineHtml).join("")}
${flagged ? `<div class="req">Demande du client: ${esc(flagged)}</div><hr>` : ""}
<div class="totals">${totals}</div>
</body></html>`;
}

/** Opens the print dialog with the ticket. Uses a hidden frame so no pop-up can be blocked. */
export function printTicket(o: Stored<Order>, round?: TicketRound, paper: PaperWidth = 80) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(ticketHtml(o, round, paper));
  doc.close();
  const go = () => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  // Wait a tick so the layout is ready before the dialog opens.
  window.setTimeout(go, 150);
}

/**
 * The same ticket as plain text, for a Bluetooth thermal printer driven by the RawBT app on
 * Android (it prints straight away, no dialog): 48 characters a line on 80 mm paper, 32 on 58 mm.
 */
export function ticketText(o: Stored<Order>, round?: TicketRound, paper: PaperWidth = 80) {
  const cols = paper === 58 ? 32 : 48;
  const info = businessInfo.get();
  const ajout = round && round.n > 0 ? round : undefined;
  const when = new Date(ajout ? ajout.at : o.createdAt);
  const lines = ajout ? ajout.lines : o.lines;
  const num = o.id.replace(/^#/, "");
  const out: string[] = [];
  const dash = "-".repeat(cols);
  const center = (t: string) => " ".repeat(Math.max(0, Math.floor((cols - t.length) / 2))) + t;
  const wrap = (t: string, indent = "") => {
    const words = t.split(/\s+/);
    let line = "";
    for (const w of words) {
      if ((line + " " + w).trim().length > cols) {
        out.push(line);
        line = indent + w;
      } else line = line ? `${line} ${w}` : w;
    }
    if (line) out.push(line);
  };
  const row = (a: string, b: string) => {
    const room = cols - b.length - 1;
    out.push(a.length > room ? a.slice(0, room) + " " + b : a + " ".repeat(cols - a.length - b.length) + b);
  };
  const money = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;

  out.push(center("LA PATATHEQUE"));
  wrap(`${info.address.split(",")[0].trim().toUpperCase()}, QC, CA`);
  out.push(center(`TEL: ${info.phoneDisplay}`));
  out.push(center(stamp(when)));
  out.push(dash);
  if (o.mode === "surplace") {
    out.push(`TABLE ${o.table ?? ""}`);
    if (o.server) out.push(`SERVEUR: ${o.server.toUpperCase()}`);
  } else {
    out.push(o.name.toUpperCase());
    if (o.address) wrap(o.address.toUpperCase());
    if (o.phone) out.push(`TEL: ${o.phone}`);
    if (o.mode === "emporter") out.push(`POUR: ${(o.when || "Dès que possible").toUpperCase()}`);
  }
  out.push(dash);
  out.push(center(o.paid ? "PAYE" : o.mode === "livraison" ? "A PAYER A LA LIVRAISON" : "A PAYER AU COMPTOIR"));
  out.push(dash);
  wrap(`COMMANDE #${num} - ${ajout ? `AJOUT N° ${ajout.n}` : MODE[o.mode]}`);
  out.push(dash);
  for (const l of lines) {
    row((categoryName(l.category) || "Plat").toUpperCase(), money(l.price * l.qty));
    wrap(`${l.qty}X ${l.name.toUpperCase()}`);
    if (l.size) out.push(`TAILLE: ${l.size}`);
    out.push(dash);
  }
  const request = o.notes && !ajout ? o.notes.trim() : "";
  if (request) {
    if (hasAllergy(o.notes)) out.push(center("*** ALLERGIE ***"));
    wrap(`Demande du client: ${request}`);
    out.push(dash);
  }
  if (ajout) {
    row("SOUS-TOTAL AJOUT", money(ajout.lines.reduce((n, l) => n + l.price * l.qty, 0)));
  } else {
    row("SOUS-TOTAL", money(o.subtotal));
    if (o.discount > 0) row("RABAIS", `-${money(o.discount)}`);
    row("TAXE", money((o.charges ?? []).reduce((n, c) => n + c.amount, 0)));
    row("TOTAL", money(o.total));
    row("GRAND TOTAL", money(o.total));
  }
  out.push("", "", "", "");
  return out.join("\n");
}

/**
 * Sends the ticket to the RawBT app (Android), which prints it on the paired Bluetooth printer
 * without asking. Needs RawBT installed on the tablet; elsewhere nothing happens.
 */
export function printWithRawBT(o: Stored<Order>, round?: TicketRound, paper: PaperWidth = 80) {
  const bytes = new TextEncoder().encode(ticketText(o, round, paper));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  window.location.href = `rawbt:base64,${btoa(bin)}`;
}
