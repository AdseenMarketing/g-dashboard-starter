/* ==================================================================
   G-Dashboard — Générateur de facture PDF (template Adseen)
   --------------------------------------------------------------------
   Reproduit fidèlement le template de facture Adseen (noir & blanc,
   logo "adseen" en bas, bandeau Amount Due à droite, BILL TO à gauche).

   Usage : window.InvoicePDF.generate(invoiceId)
     → ouvre une nouvelle fenêtre avec la facture prête à imprimer
     → trigger automatiquement le dialog Imprimer (l'utilisateur
       choisit "Save as PDF").

   Pas de dépendance externe — pur HTML + CSS print.
   ================================================================== */

(function () {
  // ------------------------------------------------------------------
  //   Helpers
  // ------------------------------------------------------------------
  function getInvoicesAll() {
    const refs = (DATA.adseen_business?.invoices || []);
    const user = JSON.parse(localStorage.getItem("gd:biz:invoices:user") || "[]");
    const deleted = new Set(JSON.parse(localStorage.getItem("gd:biz:invoices:deleted") || "[]"));
    const edits = JSON.parse(localStorage.getItem("gd:biz:invoices:edits") || "{}");
    return [...refs.filter(i => !deleted.has(i.id)), ...user]
      .map(inv => edits[inv.id] ? { ...inv, ...edits[inv.id] } : inv);
  }

  const CURRENCY_SYMBOLS = { EUR: "€", GBP: "£", USD: "$", MAD: "DH" };
  function fmtMoney(amount, currency) {
    const sym = CURRENCY_SYMBOLS[currency] || "€";
    const n = Number(amount || 0);
    const formatted = n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (currency === "GBP" || currency === "USD") return `${sym}${formatted}`;
    if (currency === "MAD") return `${formatted} ${sym}`;
    return `${formatted} ${sym}`;
  }

  function fmtLongDate(iso) {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function makeInvoiceNumber(inv) {
    // Si l'ID a déjà un numéro (ex: inv-2026-05-006), on extrait les derniers chiffres
    const m = String(inv.id || "").match(/(\d+)$/);
    if (m) return m[1];
    // Sinon : hash court à partir de l'ID
    return String(inv.id || "").slice(-6).toUpperCase();
  }

  // ------------------------------------------------------------------
  //   Template HTML — fidèle au design Adseen
  // ------------------------------------------------------------------
  function renderInvoiceHTML(inv) {
    // Résolution de la société émettrice : la facture peut explicitement pointer
    // sur une société via billedFromId. Sinon fallback sur la société par défaut.
    const user = DATA.user || {};
    const billedFromId = inv?.billedFromId || user.defaultCompanyId;
    const company = (user.companies && user.companies[billedFromId])
                 || user.company
                 || {};
    const currency = inv.currency || company.defaultCurrency || "EUR";
    const sym = CURRENCY_SYMBOLS[currency] || "€";
    const amountHT = Number(inv.amount || 0);
    const vatPct = Number(inv.vat || 0);
    const vatAmount = amountHT * (vatPct / 100);
    const amountTTC = amountHT + vatAmount;
    const amount = amountTTC; // legacy alias — la facture est TTC

    // Le logo doit être chargeable depuis l'iframe (qui a un blob: URL,
    // donc les chemins relatifs casseraient). On passe en URL absolue.
    const toAbs = (p) => !p ? "" :
      (p.startsWith("http") ? p : window.location.origin + "/" + p.replace(/^\//, ""));
    const logoAbsUrl = toAbs(company.logoPath);
    const logoWhiteAbsUrl = toAbs(company.logoWhitePath) || logoAbsUrl;

    // Paiements (supporte versements multiples)
    // payments = [{date, amount, note?}, ...] OU legacy via paidDate
    const payments = (Array.isArray(inv.payments) && inv.payments.length)
      ? inv.payments
      : (inv.paidDate ? [{ date: inv.paidDate, amount: amountTTC }] : []);
    const amountPaid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const amountDue = Math.max(0, amountTTC - amountPaid);
    const isFullyPaid = amountPaid >= amountTTC && amountPaid > 0;
    const isPartial = amountPaid > 0 && amountDue > 0;
    const isPaid = isFullyPaid;   // legacy alias

    const invoiceNumber = makeInvoiceNumber(inv);
    const issueDateNice = fmtLongDate(inv.issueDate);
    const dueDateNice = fmtLongDate(inv.dueDate || inv.issueDate);
    const lastPayDate = payments.map(p => p.date).filter(Boolean).sort().slice(-1)[0];
    const paidDateNice = lastPayDate ? fmtLongDate(lastPayDate) : null;

    const itemTitle = inv.description || "Prestation";
    const itemQty = 1;
    const itemPrice = amount;
    const itemAmount = amount;

    const bank = company.bank || {};
    const isPaidStamp = isPaid;  // utilisé pour tampon "PAID"

    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<title>INVOICE #${esc(invoiceNumber)} — ${esc(inv.client || "")}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: A4; margin: 0; }
  html, body {
    font-family: "Montserrat", "Helvetica Neue", Helvetica, Arial, sans-serif;
    color: #0a0a0a;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    font-size: 10.5px;
    line-height: 1.45;
    font-weight: 400;
    letter-spacing: 0.01em;
  }
  .invoice {
    width: 210mm;
    min-height: 297mm;
    margin: 0 auto;
    background: #fff;
    display: flex;
    flex-direction: column;
    position: relative;
  }

  /* ════════════════ BANDEAU NOIR — HEADER (compact) ════════════════ */
  .inv-hero {
    background: #0a0a0a;
    color: #fff;
    padding: 14mm 20mm;
    text-align: center;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .inv-hero__logo {
    height: 46px;
    width: auto;
    display: inline-block;
  }

  /* ════════════════ CORPS ════════════════ */
  .inv-body {
    padding: 22mm 20mm 0;
    flex: 1;
    display: flex;
    flex-direction: column;
  }

  /* ─── Bandeau Invoice n° + dates ─── */
  .inv-titlebar {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: end;
    gap: 24px;
    padding-bottom: 18px;
    margin-bottom: 24px;
    border-bottom: 2px solid #0a0a0a;
  }
  .inv-title-block {
    display: flex;
    align-items: baseline;
    gap: 14px;
  }
  .inv-title {
    font-family: "Montserrat", sans-serif;
    font-size: 30px;
    font-weight: 800;
    letter-spacing: 0.04em;
    color: #0a0a0a;
    text-transform: uppercase;
    line-height: 1;
  }
  .inv-title__sub {
    font-family: "Montserrat", sans-serif;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.18em;
    color: #888;
    text-transform: uppercase;
  }
  .inv-titlebar__meta {
    text-align: right;
    font-size: 10.5px;
    color: #0a0a0a;
    line-height: 1.7;
  }
  .inv-titlebar__meta-num {
    background: #0a0a0a;
    color: #fff;
    display: inline-block;
    padding: 4px 14px;
    font-weight: 700;
    letter-spacing: 0.18em;
    font-size: 10px;
    margin-bottom: 6px;
  }
  .inv-titlebar__meta-lbl { color: #888; font-weight: 500; letter-spacing: 0.04em; }
  .inv-titlebar__meta-val { color: #0a0a0a; font-weight: 600; margin-left: 8px; }

  /* ─── BILL TO + AMOUNT DUE ─── */
  .inv-row {
    display: grid;
    grid-template-columns: 1.15fr 1fr;
    gap: 24px;
    margin-bottom: 28px;
  }
  .inv-bill, .inv-due {
    padding: 18px 20px;
    background: #fafafa;
    border-left: 4px solid #0a0a0a;
  }
  .inv-due {
    /* Gris clair plutôt que noir plein — le noir des autres blocs suffit
       pour l'identité graphique, ici on garde la zone "lecture" claire. */
    background: #ececec;
    color: #0a0a0a;
    border-left: 4px solid #0a0a0a;
    text-align: right;
  }

  .inv-section-label {
    font-family: "Montserrat", sans-serif;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.32em;
    color: #0a0a0a;
    text-transform: uppercase;
    margin-bottom: 10px;
  }
  .inv-due .inv-section-label { color: #555; }

  .inv-bill__client {
    font-family: "Montserrat", sans-serif;
    font-size: 16px;
    font-weight: 700;
    color: #0a0a0a;
    margin-bottom: 4px;
    letter-spacing: 0.01em;
  }
  .inv-bill__row { font-size: 10.5px; color: #444; line-height: 1.55; font-weight: 400; }

  .inv-due__amount {
    font-family: "Montserrat", sans-serif;
    font-size: 32px;
    font-weight: 300;
    letter-spacing: 0.01em;
    color: #0a0a0a;
    line-height: 1.05;
    margin-top: 6px;
  }
  .inv-due__meta {
    font-size: 10px;
    color: #555;
    margin-top: 10px;
    font-weight: 500;
    letter-spacing: 0.04em;
  }
  .inv-due__paid {
    display: inline-block;
    margin-top: 10px;
    padding: 5px 16px;
    background: #0a0a0a;
    color: #fff;
    font-family: "Montserrat", sans-serif;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.32em;
    text-transform: uppercase;
  }

  /* ─── ITEMS TABLE ─── */
  .inv-items {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 4px;
  }
  .inv-items thead th {
    font-family: "Montserrat", sans-serif;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.28em;
    color: #fff;
    background: #0a0a0a;
    text-transform: uppercase;
    padding: 12px 14px;
    text-align: left;
  }
  .inv-items thead th.right { text-align: right; }
  .inv-items thead th.center { text-align: center; }
  .inv-items tbody td {
    padding: 18px 14px 22px;
    vertical-align: top;
    border-bottom: 1px solid #e0e0e0;
    font-size: 11px;
    color: #0a0a0a;
  }
  .inv-items tbody td.right { text-align: right; }
  .inv-items tbody td.center { text-align: center; }
  .inv-items__title {
    font-family: "Montserrat", sans-serif;
    font-size: 12.5px;
    font-weight: 600;
    color: #0a0a0a;
    margin-bottom: 4px;
  }
  .inv-items__desc { font-size: 10.5px; color: #555; line-height: 1.55; }
  .inv-items__desc p { margin-bottom: 6px; }

  /* ─── TOTALS ─── */
  .inv-totals {
    display: flex;
    justify-content: flex-end;
    margin-top: 16px;
  }
  .inv-totals__table { width: 52%; font-size: 11px; }
  .inv-totals__row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 24px;
    padding: 6px 14px;
    color: #0a0a0a;
  }
  .inv-totals__row--sep { border-top: 1px solid #ccc; padding-top: 10px; margin-top: 2px; }
  .inv-totals__row--due {
    background: #ececec;
    color: #0a0a0a;
    border-left: 4px solid #0a0a0a;
    font-family: "Montserrat", sans-serif;
    font-weight: 700;
    font-size: 14px;
    padding: 14px;
    margin-top: 8px;
    letter-spacing: 0.04em;
  }
  .inv-totals__label { text-align: right; font-weight: 500; }
  .inv-totals__row--due .inv-totals__label { font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; font-size: 11px; color: #0a0a0a; }
  .inv-totals__value { text-align: right; min-width: 90px; font-weight: 600; }

  /* ─── PAYMENT INFORMATION ─── */
  .inv-payment {
    margin-top: 36px;
    border: 2px solid #0a0a0a;
    overflow: hidden;
  }
  .inv-payment__title {
    background: #0a0a0a;
    color: #fff;
    font-family: "Montserrat", sans-serif;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.32em;
    text-transform: uppercase;
    padding: 10px 20px;
  }
  .inv-payment__body {
    padding: 18px 22px 20px;
    background: #fafafa;
  }
  .inv-payment__grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px 32px;
    font-size: 10.5px;
    color: #0a0a0a;
  }
  .inv-payment__cell { line-height: 1.55; }
  .inv-payment__lbl {
    color: #777;
    font-family: "Montserrat", sans-serif;
    font-size: 8.5px;
    letter-spacing: 0.22em;
    text-transform: uppercase;
    font-weight: 600;
    display: block;
    margin-bottom: 2px;
  }
  .inv-payment__val { font-size: 11px; color: #0a0a0a; font-weight: 500; }
  .inv-payment__val--mono { font-family: "JetBrains Mono", "Courier New", monospace; font-size: 10.5px; font-weight: 500; }
  .inv-payment__cell--full { grid-column: 1 / -1; }

  /* ─── LEGAL NOTE ─── */
  .inv-legal {
    margin: 28px 0 36px;     /* respire bien entre la table et le footer */
    font-size: 9.5px;
    color: #555;
    font-style: italic;
    line-height: 1.65;
    text-align: center;
    padding: 18px 40px;
    font-weight: 400;
    border-top: 1px solid #e0e0e0;
    border-bottom: 1px solid #e0e0e0;
  }

  /* ════════════════ BANDEAU NOIR — FOOTER ════════════════ */
  .inv-foot {
    margin-top: auto;
    background: #0a0a0a;
    color: #fff;
    padding: 22px 20mm 22px;
    text-align: center;
    font-size: 10px;
    line-height: 1.6;
    font-weight: 400;
  }
  .inv-foot__logo {
    height: 28px;
    width: auto;
    display: inline-block;
    margin-bottom: 10px;
    opacity: 0.95;
  }
  .inv-foot__company {
    font-family: "Montserrat", sans-serif;
    font-size: 10.5px;
    font-weight: 700;
    color: #fff;
    margin-bottom: 4px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }
  .inv-foot__legal {
    color: #ccc;
    font-size: 9px;
    letter-spacing: 0.06em;
    margin-bottom: 4px;
    font-weight: 500;
  }
  .inv-foot__address {
    color: #ccc;
    font-size: 9.5px;
    letter-spacing: 0.04em;
  }
  .inv-foot__contact {
    color: #fff;
    font-size: 10px;
    margin-top: 4px;
    font-weight: 500;
    letter-spacing: 0.06em;
  }
  .inv-foot__sep { color: #555; margin: 0 8px; }
  .inv-foot__page {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid #333;
    font-family: "Montserrat", sans-serif;
    font-size: 8.5px;
    color: #888;
    letter-spacing: 0.28em;
    text-transform: uppercase;
    font-weight: 500;
  }

  /* ════════════════ ÉCRAN ════════════════ */
  @media screen {
    body { background: #d9d9d9; padding: 24px; }
    .invoice {
      box-shadow: 0 8px 40px rgba(0,0,0,0.18);
    }
  }
  @media print {
    body { background: #fff; padding: 0; }
    .invoice { box-shadow: none; }
  }
</style>
</head>
<body>
<div class="invoice">

  <!-- ═════ HEADER NOIR — Logo blanc centré (compact) ═════ -->
  <div class="inv-hero">
    ${logoWhiteAbsUrl ? `<img class="inv-hero__logo" src="${esc(logoWhiteAbsUrl)}" alt="${esc(company.name || "")}" />` : `<div style="font-size:32px;font-weight:300;letter-spacing:.4em;color:#fff;">${esc(company.name || "")}</div>`}
  </div>

  <!-- ═════ CORPS ═════ -->
  <div class="inv-body">

    <!-- Titre + n° -->
    <div class="inv-titlebar">
      <div class="inv-title-block">
        <div class="inv-title">${isPaidStamp ? "Reçu" : "Facture"}</div>
        <div class="inv-title__sub">${esc(currency)} · ${esc(issueDateNice)}</div>
      </div>
      <div class="inv-titlebar__meta">
        <div class="inv-titlebar__meta-num">N° ${esc(invoiceNumber)}</div>
        <div><span class="inv-titlebar__meta-lbl">Émission</span><span class="inv-titlebar__meta-val">${esc(issueDateNice)}</span></div>
        <div><span class="inv-titlebar__meta-lbl">Échéance</span><span class="inv-titlebar__meta-val">${esc(dueDateNice)}</span></div>
      </div>
    </div>

    <!-- BILL TO + AMOUNT DUE -->
    <div class="inv-row">
      <div class="inv-bill">
        <div class="inv-section-label">Facturé à</div>
        <div class="inv-bill__client">${esc(inv.client || "")}</div>
        ${inv.clientContact ? `<div class="inv-bill__row">${esc(inv.clientContact)}</div>` : ""}
        ${inv.clientAddress ? `<div class="inv-bill__row inv-bill__row--addr">${esc(inv.clientAddress).split('\n').map(l => `<div>${l}</div>`).join('')}</div>` : ""}
        ${inv.clientPhone ? `<div class="inv-bill__row">${esc(inv.clientPhone)}</div>` : ""}
        ${inv.clientEmail ? `<div class="inv-bill__row">${esc(inv.clientEmail)}</div>` : ""}
      </div>
      <div class="inv-due">
        <div class="inv-section-label">${isFullyPaid ? "Montant Payé" : "Solde dû"} (${esc(currency)})</div>
        <div class="inv-due__amount">${fmtMoney(isFullyPaid ? amountPaid : amountDue, currency)}</div>
        ${isFullyPaid
          ? `<div class="inv-due__paid">PAID · ${esc(paidDateNice)}</div>`
          : isPartial
            ? `<div class="inv-due__meta">${fmtMoney(amountPaid, currency)} déjà reçus · à régler avant le ${esc(dueDateNice)}</div>`
            : `<div class="inv-due__meta">à régler avant le ${esc(dueDateNice)}</div>`}
      </div>
    </div>

    <!-- ITEMS -->
    <table class="inv-items">
      <thead>
        <tr>
          <th style="width:58%">Désignation</th>
          <th class="center" style="width:12%">Quantité</th>
          <th class="right" style="width:15%">Prix unitaire</th>
          <th class="right" style="width:15%">Montant</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <div class="inv-items__title">${esc(itemTitle)}</div>
            ${inv.notes ? `<div class="inv-items__desc">${esc(inv.notes).split('\n').map(p => `<p>${p}</p>`).join('')}</div>` : ""}
          </td>
          <td class="center">${itemQty}</td>
          <td class="right">${fmtMoney(itemPrice, currency)}</td>
          <td class="right">${fmtMoney(itemAmount, currency)}</td>
        </tr>
      </tbody>
    </table>

    <!-- TOTALS -->
    <div class="inv-totals">
      <div class="inv-totals__table">
        <div class="inv-totals__row">
          <span class="inv-totals__label">Sous-total HT</span>
          <span class="inv-totals__value">${fmtMoney(amountHT, currency)}</span>
        </div>
        ${vatPct > 0 ? `
        <div class="inv-totals__row">
          <span class="inv-totals__label">TVA ${vatPct}%</span>
          <span class="inv-totals__value">${fmtMoney(vatAmount, currency)}</span>
        </div>
        <div class="inv-totals__row inv-totals__row--ttc">
          <span class="inv-totals__label">Total TTC</span>
          <span class="inv-totals__value">${fmtMoney(amountTTC, currency)}</span>
        </div>` : ""}
        ${payments.map(p => `
        <div class="inv-totals__row inv-totals__row--sep">
          <span class="inv-totals__label">Paiement reçu le ${esc(fmtLongDate(p.date))}${p.note ? ` <span style="color:#888;font-style:italic">(${esc(p.note)})</span>` : ""}</span>
          <span class="inv-totals__value">− ${fmtMoney(p.amount, currency)}</span>
        </div>`).join("")}
        <div class="inv-totals__row inv-totals__row--due">
          <span class="inv-totals__label">${isFullyPaid ? "Solde" : "Solde dû"} (${esc(currency)})</span>
          <span class="inv-totals__value">${fmtMoney(amountDue, currency)}</span>
        </div>
      </div>
    </div>

    <!-- PAYMENT INFORMATION -->
    ${bank.iban ? `
    <div class="inv-payment">
      <div class="inv-payment__title">Coordonnées Bancaires — Payment Information</div>
      <div class="inv-payment__body">
        <div class="inv-payment__grid">
          <div class="inv-payment__cell inv-payment__cell--full">
            <span class="inv-payment__lbl">Bénéficiaire${bank.accountType ? ` (${esc(bank.accountType)})` : ""}</span>
            <span class="inv-payment__val">${esc(bank.beneficiary || "")}</span>
          </div>
          ${bank.rib ? `
          <div class="inv-payment__cell inv-payment__cell--full">
            <span class="inv-payment__lbl">RIB</span>
            <span class="inv-payment__val inv-payment__val--mono">${esc(bank.rib)}</span>
          </div>` : ""}
          <div class="inv-payment__cell">
            <span class="inv-payment__lbl">IBAN</span>
            <span class="inv-payment__val inv-payment__val--mono">${esc(bank.iban || "")}</span>
          </div>
          <div class="inv-payment__cell">
            <span class="inv-payment__lbl">BIC / SWIFT</span>
            <span class="inv-payment__val inv-payment__val--mono">${esc(bank.bic || "")}</span>
          </div>
          ${bank.intermediaryBic ? `
          <div class="inv-payment__cell">
            <span class="inv-payment__lbl">Intermediary BIC</span>
            <span class="inv-payment__val inv-payment__val--mono">${esc(bank.intermediaryBic)}</span>
          </div>` : ""}
          ${bank.institution ? `
          <div class="inv-payment__cell">
            <span class="inv-payment__lbl">Établissement</span>
            <span class="inv-payment__val">${esc(bank.institution)}</span>
          </div>` : ""}
          ${bank.beneficiaryAddress ? `
          <div class="inv-payment__cell inv-payment__cell--full">
            <span class="inv-payment__lbl">Adresse du bénéficiaire</span>
            <span class="inv-payment__val">${esc(bank.beneficiaryAddress)}</span>
          </div>` : ""}
          ${bank.institutionAddress ? `
          <div class="inv-payment__cell inv-payment__cell--full">
            <span class="inv-payment__lbl">Adresse de l'établissement</span>
            <span class="inv-payment__val">${esc(bank.institutionAddress)}</span>
          </div>` : ""}
        </div>
      </div>
    </div>` : ""}

    <!-- LEGAL NOTE -->
    ${company.legalNote ? `<div class="inv-legal">${esc(company.legalNote)}</div>` : ""}

  </div><!-- /.inv-body -->

  <!-- ═════ FOOTER NOIR ═════ -->
  <div class="inv-foot">
    ${logoWhiteAbsUrl ? `<img class="inv-foot__logo" src="${esc(logoWhiteAbsUrl)}" alt="" />` : ""}
    <div class="inv-foot__company">${esc(company.name || "")}</div>
    ${company.legalLine && company.legalLine !== company.name ? `<div class="inv-foot__legal">${esc(company.legalLine)}</div>` : ""}
    <div class="inv-foot__address">${(company.address || []).map(esc).join(" · ")}</div>
    ${company.website ? `<div class="inv-foot__contact">${esc(company.website)}</div>` : ""}
    <div class="inv-foot__page">Facture N° ${esc(invoiceNumber)} · Page 1 / 1</div>
  </div>

</div>
</body>
</html>`;
  }

  // ------------------------------------------------------------------
  //   Génération : ouvre la facture dans une modal overlay
  //   (utilise un iframe avec Blob URL — marche dans WKWebView sans
  //    popups, contrairement à window.open qui est bloqué)
  // ------------------------------------------------------------------
  // ------------------------------------------------------------------
  //  Lazy-load html2pdf.js DANS L'IFRAME de la facture.
  //  Raison : html2canvas opère sur un Document ; si l'élément cible
  //  est dans un autre document que le script qui appelle, le rendu
  //  est blanc (cas WKWebView avec iframe about:blank). On charge donc
  //  html2pdf dans l'iframe pour que le rendu se fasse dans son propre
  //  contexte. Le Blob produit reste transférable au parent (same-origin).
  // ------------------------------------------------------------------
  const HTML2PDF_CDN = "https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.2/html2pdf.bundle.min.js";

  function ensureHtml2PdfInIframe(iframeWin) {
    if (iframeWin.html2pdf) return Promise.resolve();
    if (iframeWin.__html2pdfLoading) return iframeWin.__html2pdfLoading;
    iframeWin.__html2pdfLoading = new Promise((resolve, reject) => {
      const doc = iframeWin.document;
      const s = doc.createElement("script");
      s.src = HTML2PDF_CDN;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("Impossible de charger html2pdf.js (vérifie ta connexion Internet)"));
      (doc.head || doc.body || doc.documentElement).appendChild(s);
    });
    return iframeWin.__html2pdfLoading;
  }

  function safeFilename(s) {
    return String(s || "").replace(/[^a-zA-Z0-9_\-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "facture";
  }

  // Encode un Blob en string base64 (sans le préfixe data:…;base64,)
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        const idx = dataUrl.indexOf(",");
        resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function generate(invoiceId) {
    const all = getInvoicesAll();
    const inv = all.find(i => i.id === invoiceId);
    if (!inv) {
      alert("Facture introuvable.");
      return;
    }
    const html = renderInvoiceHTML(inv);
    const invoiceNumber = makeInvoiceNumber(inv);

    // Nettoie une éventuelle facture déjà affichée
    closeOverlay();

    // Overlay : preview iframe + bouton "Télécharger en PDF"
    // L'iframe utilise about:blank + document.write pour rester same-origin
    // (sinon le DOM ne serait pas accessible pour html2pdf).
    const overlay = document.createElement("div");
    overlay.id = "invoice-overlay";
    overlay.innerHTML = `
      <div class="invoice-overlay__toolbar">
        <span class="invoice-overlay__title">📄 Facture — ${esc(inv.client || "")}</span>
        <div class="invoice-overlay__actions">
          <button class="invoice-overlay__btn invoice-overlay__btn--primary" id="invoice-overlay-download">
            📥 Télécharger en PDF
          </button>
          <button class="invoice-overlay__btn" id="invoice-overlay-close">× Fermer</button>
        </div>
      </div>
      <iframe class="invoice-overlay__frame" id="invoice-overlay-frame" src="about:blank"></iframe>
    `;
    document.body.appendChild(overlay);

    const frame = document.getElementById("invoice-overlay-frame");
    const writeHtml = () => {
      try {
        const doc = frame.contentDocument || frame.contentWindow?.document;
        if (!doc) return;
        doc.open();
        doc.write(html);
        doc.close();
      } catch (e) {
        console.error("Erreur injection facture iframe :", e);
      }
    };
    if (frame.contentDocument && frame.contentDocument.readyState === "complete") {
      writeHtml();
    } else {
      frame.addEventListener("load", writeHtml, { once: true });
      setTimeout(writeHtml, 50);
    }

    document.getElementById("invoice-overlay-close").addEventListener("click", closeOverlay);

    // ────────────────────────────────────────────────────────────────
    //  Téléchargement direct en PDF (pas de print dialog — fonctionne
    //  dans WKWebView qui bloque window.print() même same-origin).
    // ────────────────────────────────────────────────────────────────
    document.getElementById("invoice-overlay-download").addEventListener("click", async () => {
      const btn = document.getElementById("invoice-overlay-download");
      const originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = "⏳ Génération PDF…";

      try {
        const iframeWin = frame.contentWindow;
        const iframeDoc = frame.contentDocument;

        // Charge html2pdf DANS l'iframe (pas dans le parent)
        await ensureHtml2PdfInIframe(iframeWin);
        try { await iframeDoc.fonts.ready; } catch {}

        const target = iframeDoc.querySelector(".invoice");
        if (!target) throw new Error("Contenu facture introuvable dans l'iframe");

        const filename = `Facture_${safeFilename(invoiceNumber)}_${safeFilename(inv.client)}.pdf`;

        // Génère le PDF DEPUIS L'IFRAME (html2canvas a accès au bon document)
        // Réglages optimisés taille / qualité :
        //   • scale 1.5 → texte reste très net en lecture écran ET en impression A4
        //   • JPEG qualité 0.82 → artefacts invisibles à l'œil, taille divisée par ~3
        //   • compress jsPDF → re-compression des streams
        const blob = await iframeWin.html2pdf().from(target).set({
          margin: 0,
          filename,
          image: { type: "jpeg", quality: 0.82 },
          html2canvas: { scale: 1.5, useCORS: true, allowTaint: true, logging: false, backgroundColor: "#ffffff" },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait", compress: true }
        }).outputPdf("blob");

        // ── Détecte le pont natif Swift (WKWebView) ──
        const hasNativeBridge = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.savePdf);

        if (hasNativeBridge) {
          // WKWebView : envoie le PDF au Swift, qui l'écrit sur ~/Downloads
          btn.textContent = "💾 Sauvegarde…";
          const base64 = await blobToBase64(blob);
          // One-shot listener pour le retour Swift
          const onSaved = (e) => {
            window.removeEventListener("pdfSaved", onSaved);
            if (e.detail?.ok) {
              btn.textContent = "✓ Téléchargé dans ~/Downloads";
            } else {
              btn.textContent = "✗ Erreur";
              alert("Sauvegarde PDF échouée :\n" + (e.detail?.error || "erreur inconnue"));
            }
            setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 2200);
          };
          window.addEventListener("pdfSaved", onSaved, { once: true });
          window.webkit.messageHandlers.savePdf.postMessage({ filename, base64 });
        } else {
          // Browser standard (Safari, Chrome…) : <a download> fonctionne
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = filename;
          a.style.display = "none";
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
          btn.textContent = "✓ Téléchargé";
          setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 1800);
        }
      } catch (e) {
        console.error("PDF generation failed:", e);
        btn.textContent = originalText;
        btn.disabled = false;
        alert("Erreur lors de la génération du PDF :\n" + (e?.message || e) +
              "\n\nVérifie ta connexion Internet (html2pdf.js est chargé depuis un CDN).");
      }
    });

    // Escape ferme la modal
    document.addEventListener("keydown", _escHandler);
  }

  function _escHandler(e) {
    if (e.key === "Escape") closeOverlay();
  }

  function closeOverlay() {
    const overlay = document.getElementById("invoice-overlay");
    if (!overlay) return;
    // Anciennes versions utilisaient un blob URL — on nettoie au cas où
    const blobUrl = overlay.dataset.blobUrl;
    if (blobUrl) {
      try { URL.revokeObjectURL(blobUrl); } catch {}
    }
    overlay.remove();
    document.removeEventListener("keydown", _escHandler);
  }

  window.InvoicePDF = { generate, renderInvoiceHTML, closeOverlay };
})();
