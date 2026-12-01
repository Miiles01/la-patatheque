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

export function ticketHtml(o: Stored<Order>, round?: TicketRound) {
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
@page { size: 80mm auto; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
body { width: 72mm; margin: 0 auto; padding: 4mm 0 8mm; font: 15px/1.35 "Arial Narrow", "Roboto Condensed", "Helvetica Neue", Arial, sans-serif; font-stretch: condensed; text-transform: uppercase; }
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
export function printTicket(o: Stored<Order>, round?: TicketRound) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(ticketHtml(o, round));
  doc.close();
  const go = () => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  // Wait a tick so the layout is ready before the dialog opens.
  window.setTimeout(go, 150);
}
