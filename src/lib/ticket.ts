import { businessInfo } from "./business";
import type { Order, OrderLine, Stored } from "./demoStore";
import { menuStore } from "./menuStore";

// Kitchen ticket for a thermal printer (80 mm roll), printed from the browser: customer, order number, date and time,
// how it is served and paid, every dish with quantity, size and price, the customer's instructions in full,
// allergy alerts that cannot be missed, and subtotal, discount, taxes and total.

const money = (n: number) => n.toFixed(2).replace(".", ",");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const dateFmt = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("fr-CA", { hour: "numeric", minute: "2-digit" });

/** Words that mean "careful: allergy" in the notes (French, English, Spanish). */
export const ALLERGY = /allerg|alergi|anaphyl|arachide|peanut|cacahuate|\bnuts?\b|noix|gluten|lactose|fruits? de mer|shellfish|mariscos|c[oœ]liaque|celiac/i;
export const hasAllergy = (text?: string) => !!text && ALLERGY.test(text);

const MODE: Record<Order["mode"], string> = { emporter: "POUR EMPORTER", livraison: "LIVRAISON", surplace: "SUR PLACE" };

function categoryName(id?: string) {
  if (!id) return "";
  return menuStore.get().categories.find((c) => c.id === id)?.name ?? "";
}

function lineHtml(l: OrderLine) {
  const cat = categoryName(l.category);
  return `<div class="line">
    ${cat ? `<div class="cat">${esc(cat.toUpperCase())}</div>` : ""}
    <div class="row"><span class="dish">${l.qty}× ${esc(l.name.toUpperCase())}</span><span class="amt">${money(l.price * l.qty)}</span></div>
    ${l.size ? `<div class="sub">TAILLE : ${esc(l.size)}</div>` : ""}
    ${l.qty > 1 ? `<div class="sub">${l.qty} × ${money(l.price)}</div>` : ""}
  </div>`;
}

/** A round added to the order later (« Ajout »): printed on its own, with only its dishes. */
export type TicketRound = { n: number; at: string; lines: OrderLine[] };

export function ticketHtml(o: Stored<Order>, round?: TicketRound) {
  const info = businessInfo.get();
  const ajout = round && round.n > 0 ? round : undefined;
  const when = new Date(ajout ? ajout.at : o.createdAt);
  const lines = ajout ? ajout.lines : o.lines;
  const num = o.id.replace(/^#/, "");
  const allergy = hasAllergy(o.notes);
  const paid = o.paid ? "PAYÉ" : "À PAYER AU COMPTOIR";
  const rows: string[] = [];
  const row = (a: string, b: string, cls = "") => rows.push(`<div class="row ${cls}"><span>${a}</span><span class="amt">${b}</span></div>`);
  row("SOUS-TOTAL", money(o.subtotal));
  if (o.discount > 0) row(`RABAIS${o.promoCode ? ` (${esc(o.promoCode)})` : ""}`, `−${money(o.discount)}`);
  for (const c of o.charges ?? []) row(`${esc(c.name.toUpperCase())} (${c.percent} %)`, money(c.amount));
  const totals = rows.join("");
  const ajoutSubtotal = ajout ? ajout.lines.reduce((n, l) => n + l.price * l.qty, 0) : 0;

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Ticket #${esc(num)}</title><style>
@page { size: 80mm auto; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
body { width: 72mm; margin: 0 auto; padding: 3mm 0 6mm; font: 12.5px/1.3 "Arial Narrow", "Helvetica Neue", Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.c { text-align: center; }
h1 { margin: 0 0 1mm; font-size: 17px; letter-spacing: .02em; }
.muted { font-size: 11px; }
hr { border: 0; border-top: 1px dashed #000; margin: 2.5mm 0; }
.big { font-size: 15px; font-weight: 700; }
.row { display: flex; justify-content: space-between; gap: 3mm; align-items: baseline; }
.amt { white-space: nowrap; font-variant-numeric: tabular-nums; }
.line { margin: 2mm 0; break-inside: avoid; }
.cat { font-size: 11px; letter-spacing: .04em; }
.dish { font-weight: 700; font-size: 14px; }
.sub { font-size: 11.5px; padding-left: 2mm; }
.note { margin: 2mm 0; padding: 1.5mm 2mm; border: 1px solid #000; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
.alert { margin: 2.5mm 0; padding: 2mm; background: #000; color: #fff; text-align: center; font-weight: 800; font-size: 18px; letter-spacing: .06em; }
.alert small { display: block; font-size: 11px; font-weight: 600; letter-spacing: 0; margin-top: .5mm; }
.total { font-size: 16px; font-weight: 800; }
</style></head><body>
<div class="c"><h1>LA PATATHÈQUE</h1>
<div class="muted">${esc(info.address)}</div>
<div class="muted">TEL : ${esc(info.phoneDisplay)}</div></div>
<hr>
<div class="row"><span class="big">COMMANDE #${esc(num)}</span></div>
${ajout ? `<div class="alert">AJOUT N° ${ajout.n}<small>Plats ajoutés à la commande</small></div>` : ""}
<div>${dateFmt.format(when)}, ${timeFmt.format(when)}</div>
<div class="big">${MODE[o.mode]}${o.mode === "surplace" && o.table ? ` · TABLE ${esc(o.table)}` : ""}</div>
${o.mode !== "surplace" ? `<div>Pour : ${esc(o.when || "Dès que possible")}</div>` : o.server ? `<div>Serveur : ${esc(o.server)}</div>` : ""}
<div>Paiement : <b>${paid}</b></div>
<hr>
${o.mode !== "surplace" ? `<div class="big">${esc(o.name)}</div>${o.phone ? `<div>TEL : ${esc(o.phone)}</div>` : ""}${o.email ? `<div>${esc(o.email)}</div>` : ""}${o.address ? `<div>${esc(o.address)}</div>` : ""}<hr>` : ""}
${allergy ? `<div class="alert">*** ALLERGIE ***<small>Lire la demande du client</small></div>` : ""}
${lines.map(lineHtml).join("")}
${o.notes ? `<hr><div class="muted">DEMANDE DU CLIENT :</div><div class="note">${esc(o.notes)}</div>` : ""}
${allergy ? `<div class="alert">*** ALLERGIE ***</div>` : ""}
<hr>
${
  ajout
    ? `<div class="row total"><span>SOUS-TOTAL AJOUT</span><span class="amt">${money(ajoutSubtotal)}</span></div>`
    : `${totals}<div class="row total"><span>TOTAL</span><span class="amt">${money(o.total)}</span></div>`
}
<hr>
<div class="c muted">Merci et bon appétit !</div>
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
