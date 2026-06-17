/* ==================================================================
   G-Dashboard — Business (Finance + Pipeline) avec CRUD
   --------------------------------------------------------------------
   Composants :
     1. Panneau "Finance — mois en cours" en première page (toujours
        visible quel que soit l'onglet) avec donut objectif + pie
        chart CA par client + comparaisons rapides.
     2. Sidebar Adseen : 2 widgets compacts (Finance + Pipeline).
     3. Modal Finance : détail complet + comparaisons + factures CRUD.
     4. Modal Pipeline : kanban 5 stages + leads CRUD.
     5. Modal Form : formulaire générique create/edit pour facture/lead.

   Persistance CRUD en localStorage :
     gd:biz:invoices:user       Array  factures ajoutées par l'utilisateur
     gd:biz:invoices:deleted    Array  IDs de factures data.js à masquer
     gd:biz:invoices:edits      Object {id: patch}  modifications
     gd:biz:leads:user          Array  leads ajoutés
     gd:biz:leads:deleted       Array  IDs de leads data.js à masquer
     gd:biz:leads:edits         Object {id: patch}
     gd:lead-stage:<id>         String stage override (legacy, conservé)

   Les données de référence dans data.js ne sont JAMAIS modifiées.
   ================================================================== */

(function () {
  // ==================================================================
  //  Utilitaires
  // ==================================================================
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  const fmtEur = (n) => (n || 0).toLocaleString("fr-FR") + " €";

  // Helper devise : formate un montant avec le bon symbole selon la devise.
  // Si la devise n'est pas fournie ou inconnue, retombe sur EUR.
  const CURRENCY_SYMBOLS = { EUR: "€", GBP: "£", USD: "$", MAD: "DH" };
  const fmtMoney = (n, currency) => {
    const sym = CURRENCY_SYMBOLS[currency] || "€";
    const formatted = (n || 0).toLocaleString("fr-FR");
    if (currency === "GBP" || currency === "USD") return `${sym}${formatted}`;
    return `${formatted} ${sym}`;   // EUR, MAD, etc. : montant + symbole après
  };
  const fmtPct = (n) => `${n >= 0 ? "+" : ""}${n.toFixed(0)}%`;
  const todayISO = () => {
    const d = new Date(); const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  const fmtDate = (iso) => {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  };
  const fmtDateFull = (iso) => {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  };
  const monthKey = (iso) => iso ? iso.slice(0, 7) : null;
  const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const now = () => new Date();
  const curYM = () => {
    const d = now(); const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
  };
  const prevYM = () => {
    const d = now(); d.setMonth(d.getMonth() - 1);
    const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
  };
  const sameMonthLastYear = () => {
    const d = now(); d.setFullYear(d.getFullYear() - 1);
    const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
  };
  const curYear = () => now().getFullYear();
  const curMonthName = () => new Date().toLocaleDateString("fr-FR", { month: "long" });

  // ==================================================================
  //  Storage CRUD layer
  // ==================================================================
  const LS = {
    get(key, def) { try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? def; } catch { return def; } },
    set(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
  };

  // Renvoie la liste effective des factures (data.js + ajouts user - supprimées + edits)
  function getInvoices() {
    const refs = (DATA.adseen_business?.invoices || []);
    const user = LS.get("gd:biz:invoices:user", []);
    const deleted = new Set(LS.get("gd:biz:invoices:deleted", []));
    const edits = LS.get("gd:biz:invoices:edits", {});
    return [...refs.filter(i => !deleted.has(i.id)), ...user]
      .map(inv => edits[inv.id] ? { ...inv, ...edits[inv.id] } : inv);
  }

  function isReferenceInvoice(id) {
    return (DATA.adseen_business?.invoices || []).some(i => i.id === id);
  }

  // Sauve une facture (création ou édition)
  function saveInvoice(inv, isNew) {
    if (isNew) {
      if (!inv.id) inv.id = uid("inv");
      const user = LS.get("gd:biz:invoices:user", []);
      user.push(inv);
      LS.set("gd:biz:invoices:user", user);
    } else {
      if (isReferenceInvoice(inv.id)) {
        // référence data.js → patch dans edits
        const edits = LS.get("gd:biz:invoices:edits", {});
        edits[inv.id] = inv;
        LS.set("gd:biz:invoices:edits", edits);
      } else {
        // user-added → écrase dans le tableau user
        const user = LS.get("gd:biz:invoices:user", []);
        const idx = user.findIndex(i => i.id === inv.id);
        if (idx >= 0) user[idx] = inv; else user.push(inv);
        LS.set("gd:biz:invoices:user", user);
      }
    }
  }

  // Marque une facture comme payée (paidDate = ISO du jour par défaut).
  // Si la facture est une référence data.js, on patch via edits ;
  // sinon on modifie directement dans :user. Retourne true si OK.
  function markInvoicePaid(id, isoDate) {
    const date = isoDate || todayISO();
    const inv = getInvoices().find(i => i.id === id);
    if (!inv) return false;
    // Solde restant à régler aujourd'hui
    const remaining = getOutstanding(inv);
    const payments = [...getPayments(inv)];
    if (remaining > 0) payments.push({ date, amount: remaining, note: "Solde" });
    const updated = { ...inv, payments, paidDate: date };
    saveInvoice(updated, false);
    return true;
  }

  // Ajoute un paiement PARTIEL à une facture. Met à jour paidDate si la
  // facture devient entièrement payée avec ce paiement.
  function addInvoicePayment(id, amount, isoDate, note) {
    const inv = getInvoices().find(i => i.id === id);
    if (!inv) return false;
    const amt = Number(amount);
    if (!(amt > 0)) return false;
    const date = isoDate || todayISO();
    const payments = [...getPayments(inv), { date, amount: amt, note: note || "" }];
    const totalPaid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const updated = {
      ...inv,
      payments,
      // paidDate ne s'enclenche QUE si la facture est totalement réglée
      paidDate: totalPaid >= getInvoiceTTC(inv) ? date : null
    };
    saveInvoice(updated, false);
    return true;
  }

  // Retire le dernier paiement enregistré (undo)
  function removeLastPayment(id) {
    const inv = getInvoices().find(i => i.id === id);
    if (!inv) return false;
    const payments = getPayments(inv).slice(0, -1);
    const totalPaid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const updated = {
      ...inv,
      payments,
      paidDate: totalPaid >= getInvoiceTTC(inv) && payments.length
        ? payments[payments.length - 1].date : null
    };
    saveInvoice(updated, false);
    return true;
  }

  // Retire un paiement spécifique (par index dans le tableau payments)
  function removePaymentAt(id, idx) {
    const inv = getInvoices().find(i => i.id === id);
    if (!inv) return false;
    const payments = getPayments(inv);
    const i = Number(idx);
    if (!Number.isInteger(i) || i < 0 || i >= payments.length) return false;
    const next = payments.slice(0, i).concat(payments.slice(i + 1));
    const totalPaid = next.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const updated = {
      ...inv,
      payments: next,
      paidDate: totalPaid >= getInvoiceTTC(inv) && next.length
        ? next[next.length - 1].date : null
    };
    saveInvoice(updated, false);
    return true;
  }

  function deleteInvoice(id) {
    if (isReferenceInvoice(id)) {
      const del = LS.get("gd:biz:invoices:deleted", []);
      if (!del.includes(id)) del.push(id);
      LS.set("gd:biz:invoices:deleted", del);
    } else {
      const user = LS.get("gd:biz:invoices:user", []);
      LS.set("gd:biz:invoices:user", user.filter(i => i.id !== id));
    }
    // nettoie les edits éventuels
    const edits = LS.get("gd:biz:invoices:edits", {});
    delete edits[id];
    LS.set("gd:biz:invoices:edits", edits);
  }

  // Idem pour leads
  function getLeads() {
    const refs = (DATA.adseen_business?.leads || []);
    const user = LS.get("gd:biz:leads:user", []);
    const deleted = new Set(LS.get("gd:biz:leads:deleted", []));
    const edits = LS.get("gd:biz:leads:edits", {});
    // Appliquer aussi les overrides de stage (legacy gd:lead-stage:<id>)
    const result = [...refs.filter(l => !deleted.has(l.id)), ...user]
      .map(l => edits[l.id] ? { ...l, ...edits[l.id] } : l);
    result.forEach(l => {
      const s = localStorage.getItem(`gd:lead-stage:${l.id}`);
      if (s) l.stage = s;
    });
    return result;
  }
  function isReferenceLead(id) {
    return (DATA.adseen_business?.leads || []).some(l => l.id === id);
  }
  function saveLead(lead, isNew) {
    if (isNew) {
      if (!lead.id) lead.id = uid("lead");
      const user = LS.get("gd:biz:leads:user", []);
      user.push(lead);
      LS.set("gd:biz:leads:user", user);
    } else {
      if (isReferenceLead(lead.id)) {
        const edits = LS.get("gd:biz:leads:edits", {});
        edits[lead.id] = lead;
        LS.set("gd:biz:leads:edits", edits);
      } else {
        const user = LS.get("gd:biz:leads:user", []);
        const idx = user.findIndex(l => l.id === lead.id);
        if (idx >= 0) user[idx] = lead; else user.push(lead);
        LS.set("gd:biz:leads:user", user);
      }
    }
    // sync stage override
    localStorage.setItem(`gd:lead-stage:${lead.id}`, lead.stage);
  }
  function deleteLead(id) {
    if (isReferenceLead(id)) {
      const del = LS.get("gd:biz:leads:deleted", []);
      if (!del.includes(id)) del.push(id);
      LS.set("gd:biz:leads:deleted", del);
    } else {
      const user = LS.get("gd:biz:leads:user", []);
      LS.set("gd:biz:leads:user", user.filter(l => l.id !== id));
    }
    const edits = LS.get("gd:biz:leads:edits", {});
    delete edits[id];
    LS.set("gd:biz:leads:edits", edits);
    localStorage.removeItem(`gd:lead-stage:${id}`);
  }

  // Objectif mensuel : valeur stockée en localStorage (override de data.js)
  // → modifiable via l'UI (bouton ✎ dans le widget FINANCE)
  function target() {
    const override = LS.get("gd:biz:monthlyTarget", null);
    if (override != null) return Number(override);
    return DATA.adseen_business?.monthlyTarget || 0;
  }
  function setTarget(n) {
    if (n == null || isNaN(n) || n < 0) return;
    LS.set("gd:biz:monthlyTarget", n);
  }

  // ==================================================================
  //  Computations
  // ==================================================================

  // ------------------------------------------------------------------
  //  Paiements — support des paiements PARTIELS (versements multiples).
  //  Format moderne : inv.payments = [{date, amount, note?}, ...]
  //  Format legacy : inv.paidDate + inv.amount → 1 paiement = montant total
  //  getPaidAmount renvoie la somme reçue, getOutstanding ce qui reste dû.
  // ------------------------------------------------------------------
  function getPayments(inv) {
    if (Array.isArray(inv.payments) && inv.payments.length) return inv.payments;
    // Legacy : paidDate sans payments[] = 1 paiement = montant total
    if (inv.paidDate) return [{ date: inv.paidDate, amount: inv.amount }];
    return [];
  }
  // ────────────────────────────────────────────────────────────────
  //  SOCIÉTÉS ÉMETTRICES — multi-entité (Adseen UK / Adseen Maroc / …)
  //  Chaque facture stocke `billedFromId` qui pointe vers DATA.user.companies.
  // ────────────────────────────────────────────────────────────────
  function getAllCompanies() {
    const u = DATA.user || {};
    if (u.companies && Object.keys(u.companies).length) {
      return Object.values(u.companies);
    }
    // Legacy fallback : si seulement `user.company` existe
    if (u.company) return [{ id: "default", label: u.company.name || "Société", ...u.company }];
    return [];
  }
  function getDefaultCompanyId() {
    const u = DATA.user || {};
    return u.defaultCompanyId || (u.companies ? Object.keys(u.companies)[0] : "default");
  }
  function getCompanyById(id) {
    const u = DATA.user || {};
    if (id && u.companies?.[id]) return u.companies[id];
    return u.company || (u.companies ? Object.values(u.companies)[0] : {});
  }
  function getInvoiceCompany(inv) {
    return getCompanyById(inv?.billedFromId || getDefaultCompanyId());
  }

  // Total facturé TTC = HT × (1 + TVA/100). Sans TVA, TTC = HT.
  // C'est ce montant qui détermine la créance et ce que le client paie.
  function getInvoiceVAT(inv) { return Number(inv.vat) || 0; }
  function getInvoiceHT(inv)  { return Number(inv.amount) || 0; }
  function getInvoiceTTC(inv) {
    const ht = getInvoiceHT(inv);
    const vat = getInvoiceVAT(inv);
    return ht * (1 + vat / 100);
  }
  function getInvoiceVATAmount(inv) {
    return getInvoiceHT(inv) * (getInvoiceVAT(inv) / 100);
  }

  function getPaidAmount(inv) {
    return getPayments(inv).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  }
  function getOutstanding(inv) {
    // Le total à régler est TTC (avec TVA) — c'est ce que le client paie.
    return Math.max(0, getInvoiceTTC(inv) - getPaidAmount(inv));
  }
  function isFullyPaid(inv) {
    const ttc = getInvoiceTTC(inv);
    return getPaidAmount(inv) >= ttc && getPaidAmount(inv) > 0;
  }
  function lastPaymentDate(inv) {
    const ps = getPayments(inv);
    if (!ps.length) return null;
    return ps.map(p => p.date).filter(Boolean).sort().slice(-1)[0] || null;
  }

  // Statut étendu : paid / partial / pending / overdue
  function invoiceStatus(inv) {
    if (isFullyPaid(inv)) return "paid";
    const paid = getPaidAmount(inv);
    if (paid > 0) return "partial";
    if (inv.dueDate && inv.dueDate < todayISO()) return "overdue";
    return "pending";
  }
  // Renvoie toutes les factures FACTURABLES — tout sauf les devis
  // (un devis n'est pas une créance tant qu'il n'est pas accepté).
  // Les documents uploadés et les factures créées dans l'app sont
  // tous deux des "vraies" factures qui comptent dans les KPIs.
  function billableInvoices() {
    return getInvoices().filter(i => i.documentType !== "quote");
  }

  // Le revenu d'un mois = somme de TOUS les paiements (partiels inclus)
  // dont la date tombe dans ce mois — pas le total des factures payées.
  function revenueForMonth(ym) {
    let total = 0;
    billableInvoices().forEach(inv => {
      getPayments(inv).forEach(p => {
        if (monthKey(p.date) === ym) total += Number(p.amount) || 0;
      });
    });
    return total;
  }
  function revenueYTD(year) {
    const today = todayISO();
    const cutoff = year === curYear() ? today : `${year}-${today.slice(5)}`;
    let total = 0;
    billableInvoices().forEach(inv => {
      getPayments(inv).forEach(p => {
        if (!p.date) return;
        const y = parseInt(p.date.slice(0, 4), 10);
        if (y !== year || p.date > cutoff) return;
        total += Number(p.amount) || 0;
      });
    });
    return total;
  }
  function revenueLast12Months() {
    const out = [];
    const d = now();
    for (let i = 11; i >= 0; i--) {
      const dd = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const p = n => String(n).padStart(2, "0");
      const ym = `${dd.getFullYear()}-${p(dd.getMonth() + 1)}`;
      out.push({ ym, amount: revenueForMonth(ym) });
    }
    return out;
  }
  // Par client + devise : somme des paiements reçus ce mois.
  // Renvoie un tableau de {client, currency, value} pour préserver la devise
  // de chaque facture (un même client peut avoir plusieurs devises mais c'est rare).
  function revenueByClientForMonth(ym) {
    const out = {};
    billableInvoices().forEach(inv => {
      const cur = inv.currency || "EUR";
      getPayments(inv).forEach(p => {
        if (monthKey(p.date) === ym) {
          const key = inv.client + "||" + cur;
          if (!out[key]) out[key] = { client: inv.client, currency: cur, value: 0 };
          out[key].value += Number(p.amount) || 0;
        }
      });
    });
    return Object.values(out);
  }
  // Créances = TOUT ce qui reste à encaisser (outstanding > 0), groupées par
  // (client, devise). Préserve la devise pour un affichage correct.
  function receivablesByClient() {
    const out = {};
    billableInvoices().forEach(inv => {
      const due = getOutstanding(inv);
      if (due > 0) {
        const cur = inv.currency || "EUR";
        const key = inv.client + "||" + cur;
        if (!out[key]) out[key] = { client: inv.client, currency: cur, value: 0 };
        out[key].value += due;
      }
    });
    return Object.values(out);
  }
  function receivables() { return billableInvoices().filter(i => getOutstanding(i) > 0); }
  function receivablesTotal() { return receivables().reduce((s, i) => s + getOutstanding(i), 0); }
  function receivablesOverdueCount() { return receivables().filter(i => invoiceStatus(i) === "overdue").length; }

  // ────────────────────────────────────────────────────────────────
  //  AGRÉGATS PAR DEVISE — pour afficher des totaux séparés quand
  //  plusieurs devises sont en jeu (sans conversion).
  // ────────────────────────────────────────────────────────────────
  function revenueForMonthByCurrency(ym) {
    const out = {};
    billableInvoices().forEach(inv => {
      const cur = inv.currency || "EUR";
      getPayments(inv).forEach(p => {
        if (monthKey(p.date) === ym) out[cur] = (out[cur] || 0) + (Number(p.amount) || 0);
      });
    });
    return out;
  }
  function receivablesByCurrency() {
    const out = {};
    receivables().forEach(inv => {
      const cur = inv.currency || "EUR";
      out[cur] = (out[cur] || 0) + getOutstanding(inv);
    });
    return out;
  }
  function subscriptionsMRRByCurrency() {
    const out = {};
    activeSubscriptions().forEach(s => {
      const cur = s.currency || "EUR";
      out[cur] = (out[cur] || 0) + (s.amount || 0);
    });
    return out;
  }
  // ─── Animation count-up vanilla (sans lib) ───
  // Anime un nombre dans un élément DOM de `from` à `to` en respectant
  // prefers-reduced-motion. Ease-out cubic, durée par défaut 1100ms.
  function animateNumber(el, from, to, opts = {}) {
    const duration = opts.duration || 1100;
    const format = opts.format || ((n) => Math.round(n).toLocaleString("fr-FR"));
    // Reduced-motion : pas d'animation, valeur cible directement
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.textContent = format(to);
      return;
    }
    const start = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3); // ease-out cubic
    function frame(now) {
      const t = Math.min(1, (now - start) / duration);
      const v = from + (to - from) * ease(t);
      el.textContent = format(v);
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // Branche les compteurs présents dans un host (cherche [data-counter])
  // et déclenche l'animation count-up de 0 vers la valeur cible.
  function bindCounters(host, opts = {}) {
    const delay = opts.delay || 150;
    host.querySelectorAll("[data-counter]").forEach(el => {
      const target = Number(el.dataset.counter);
      const currency = el.dataset.currency || "EUR";
      if (!isFinite(target)) return;
      // Démarre après le délai initial (laisse la fadeUp se faire)
      setTimeout(() => {
        animateNumber(el, 0, target, {
          duration: opts.duration || 1100,
          format: (n) => fmtMoney(Math.round(n), currency)
        });
      }, delay);
    });
  }

  // ─── Conversion vers EUR via les taux fixes de data.js ───
  function getExchangeRates() {
    return (DATA.user && DATA.user.exchangeRates) || { EUR: 1 };
  }
  function convertToEUR(amount, currency) {
    if (!amount) return 0;
    const cur = currency || "EUR";
    if (cur === "EUR") return amount;
    const rates = getExchangeRates();
    const rate = rates[cur];
    if (rate == null) return amount;  // devise inconnue → pas de conversion
    return amount * rate;
  }
  // Convertit une map {EUR: X, MAD: Y, ...} en un total unique en EUR
  function totalInEUR(byCurrency) {
    return Object.entries(byCurrency).reduce(
      (s, [cur, val]) => s + convertToEUR(val, cur), 0
    );
  }
  // Rend une chaîne HTML : total converti en EUR (en gros) + détail des
  // devises d'origine (en plus petit dessous) si plusieurs devises.
  function renderMultiCurrencyTotal(byCurrency, opts = {}) {
    const animatable = opts.animatable !== false;
    const entries = Object.entries(byCurrency).filter(([_, v]) => v > 0)
      .sort((a, b) => b[1] - a[1]);
    // Helper : enveloppe le montant principal dans un span animable.
    const wrap = (val, cur) => animatable
      ? `<span data-counter="${val}" data-currency="${cur}">${fmtMoney(val, cur)}</span>`
      : fmtMoney(val, cur);
    if (entries.length === 0) return wrap(0, "EUR");
    if (entries.length === 1) {
      const [c, v] = entries[0];
      if (c === "EUR") return wrap(v, "EUR");
      // Devise non-EUR seule : converti en EUR (animé) + valeur d'origine en sous-titre
      const inEur = Math.round(convertToEUR(v, c));
      return `${wrap(inEur, "EUR")}<div class="biz-hero-card__big-extra">≈ ${fmtMoney(v, c)} <span class="biz-hero-card__big-extra-rate">(taux fixe)</span></div>`;
    }
    // Multi-devise : total converti en EUR (animé) + détail par devise d'origine
    const total = Math.round(entries.reduce((s, [c, v]) => s + convertToEUR(v, c), 0));
    const breakdown = entries.map(([c, v]) => fmtMoney(v, c)).join(" + ");
    return `${wrap(total, "EUR")}<div class="biz-hero-card__big-extra">${breakdown}</div>`;
  }

  // ----------------------------------------------------------------
  // ABONNEMENTS — agrégation des factures récurrentes mensuelles
  // ----------------------------------------------------------------
  // Un "abonnement actif" = 1 entrée par combo client+description ayant
  // au moins une facture flaggée recurring:"monthly". On garde la
  // facture TEMPLATE (la plus ancienne — c'est celle saisie à la main,
  // les suivantes sont auto-générées). MRR = somme des montants.
  function activeSubscriptions() {
    // Un abonnement est par essence une facture récurrente — peu importe
    // qu'elle ait été créée dans l'app ou uploadée.
    const recurring = billableInvoices().filter(i => i.recurring === "monthly");
    const byTpl = {};
    recurring.forEach(inv => {
      const key = `${inv.client}::${inv.description || ""}`;
      // garde la plus ancienne issueDate (= template original)
      if (!byTpl[key] || (inv.issueDate || "9999") < (byTpl[key].issueDate || "9999")) {
        byTpl[key] = inv;
      }
    });
    return Object.values(byTpl).sort((a, b) => (b.amount || 0) - (a.amount || 0));
  }
  function subscriptionsMRR() {
    return activeSubscriptions().reduce((s, i) => s + (i.amount || 0), 0);
  }
  function subscriptionsARR() { return subscriptionsMRR() * 12; }
  // Pour un abonnement, retourne la dernière facture (= la plus récente)
  // afin de connaître son statut courant (payée ce mois ? en attente ?)
  function latestInstanceFor(sub) {
    const all = getInvoices().filter(i =>
      i.recurring === "monthly" &&
      i.client === sub.client &&
      (i.description || "") === (sub.description || "")
    );
    return all.sort((a, b) => (b.issueDate || "").localeCompare(a.issueDate || ""))[0] || sub;
  }

  const STAGES = [
    { key: "lead",      label: "Lead",        color: "var(--ink-faint)" },
    { key: "qualified", label: "Qualifié",    color: "var(--azure)" },
    { key: "proposal",  label: "Proposition", color: "var(--cyan)" },
    { key: "won",       label: "Gagné",       color: "var(--green)" },
    { key: "lost",      label: "Perdu",       color: "var(--red)" }
  ];
  function leadsByStage() {
    const out = {}; STAGES.forEach(s => out[s.key] = []);
    getLeads().forEach(l => (out[l.stage] || (out[l.stage] = [])).push(l));
    return out;
  }
  function activeLeads() { return getLeads().filter(l => ["lead","qualified","proposal"].includes(l.stage)); }
  function pipeValue() { return activeLeads().reduce((s, l) => s + (l.value || 0), 0); }
  function conversionRate() {
    const won = getLeads().filter(l => l.stage === "won").length;
    const lost = getLeads().filter(l => l.stage === "lost").length;
    if (won + lost === 0) return null;
    return (won / (won + lost)) * 100;
  }
  function leadsToFollowUp() {
    const today = todayISO();
    return activeLeads().filter(l => l.nextDueDate && l.nextDueDate <= today);
  }

  // ==================================================================
  //  SVG visualisations
  // ==================================================================

  // Donut "% objectif atteint" — affiche le score au centre
  function svgGoalDonut(pct, size = 160) {
    const r = size / 2 - 12;
    const cx = size / 2, cy = size / 2;
    const C = 2 * Math.PI * r;
    const p = Math.max(0, Math.min(100, pct));
    const len = (p / 100) * C;
    const color = p >= 100 ? "var(--green)" : p >= 70 ? "var(--cyan)" : p >= 40 ? "var(--azure)" : "var(--amber)";
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-donut">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--line)" stroke-width="12"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
              stroke="${color}" stroke-width="12"
              stroke-linecap="round"
              stroke-dasharray="${len} ${C - len}"
              transform="rotate(-90 ${cx} ${cy})"
              style="filter: drop-shadow(0 0 6px var(--glow));"/>
      <text x="${cx}" y="${cy - 6}" text-anchor="middle" dominant-baseline="central"
            font-family="var(--font-display)" font-size="36" fill="var(--ink)"
            style="letter-spacing:0.02em">${p}%</text>
      <text x="${cx}" y="${cy + 22}" text-anchor="middle"
            font-family="var(--font-mono)" font-size="9" fill="var(--ink-soft)"
            style="letter-spacing:0.18em">D'OBJECTIF</text>
    </svg>`;
  }

  // Donut empilé pour l'objectif : chaque tranche = un client payé,
  // proportionnelle à son montant / objectif total. Néon, gradient bleu.
  function svgStackedGoalDonut(slices, total, size = 160) {
    const r = size / 2 - 20;   // -20 pour laisser la place aux tick marks
    const cx = size / 2, cy = size / 2;
    const C = 2 * Math.PI * r;
    const sumPaid = slices.reduce((s, x) => s + x.value, 0);
    const pctOfGoal = total ? Math.min(100, Math.round((sumPaid / total) * 100)) : 0;
    const idP = `donut-${Math.floor(Math.random()*1e6)}`;

    let offset = 0;
    const segs = slices.map((s, i) => {
      const len = total ? Math.min(C, (s.value / total) * C) : 0;
      if (len <= 0) return "";
      const pct = total ? Math.round((s.value / total) * 100) : 0;
      const finalDash = `${Math.max(0, len - 1)} ${C - (len - 1)}`;
      // BUG WebKit : transform="rotate(-90 cx cy)" cassait le rendu du stroke.
      // Fix : on retire le transform, on décale le départ via dashoffset (+C/4).
      const segPath = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
                         stroke="${neonStroke(idP, i)}" stroke-width="14"
                         stroke-linecap="round"
                         stroke-dasharray="${finalDash}"
                         stroke-dashoffset="${C/4 - offset}"
                         filter="url(#${idP}-glow)"
                         class="hud-segment hud-segment--draw"
                         style="--seg-delay: ${(0.15 + i * 0.10).toFixed(2)}s;"
                         data-label="${esc(s.label)}"
                         data-value="${fmtMoney(s.originalValue != null ? s.originalValue : s.value, s.currency || "EUR")}"
                         data-pct="${pct}%"
                         data-context="objectif">
                         <title>${esc(s.label)} : ${fmtMoney(s.originalValue != null ? s.originalValue : s.value, s.currency || "EUR")}</title>
                       </circle>`;
      offset += len;
      return segPath;
    }).join("");

    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-donut">
      ${neonDefs(idP)}
      <!-- Halo radial central (effet data display lumineux) -->
      <circle cx="${cx}" cy="${cy}" r="${r - 7}" fill="url(#${idP}-halo)"/>
      <!-- Tick marks radiaux extérieurs (style infographic HUD) -->
      ${neonTicks(cx, cy, r + 8, r + 13, 40)}
      <!-- Rail (track) en bleu très sombre, légèrement glow -->
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(56,189,248,0.10)" stroke-width="14"/>
      <!-- Anneau intérieur fin pointillé -->
      <circle cx="${cx}" cy="${cy}" r="${r - 12}" fill="none" stroke="rgba(125, 211, 252, 0.30)" stroke-width="0.8"
              stroke-dasharray="2 4"/>
      ${segs}
      <!-- Petit point glowing au centre -->
      <circle cx="${cx}" cy="${cy}" r="2" fill="#22d3ee" filter="url(#${idP}-glow-strong)"/>
      <text x="${cx}" y="${cy - 6}" text-anchor="middle" dominant-baseline="central"
            font-family="var(--font-display)" font-size="32" fill="#e0f2fe"
            style="letter-spacing:0.02em">${pctOfGoal}%</text>
      <text x="${cx}" y="${cy + 18}" text-anchor="middle"
            font-family="var(--font-mono)" font-size="9" fill="#7dd3fc"
            style="letter-spacing:0.22em">D'OBJECTIF</text>
    </svg>`;
  }

  // Pie chart néon — slices proportionnelles avec gradients
  // opts.palette : palette à utiliser (NEON_PALETTE par défaut, MAGENTA_PALETTE possible)
  // opts.context : libellé tooltip (par défaut "créance")
  // opts.tickColor / opts.tickMajorColor : couleurs des ticks radiaux
  // opts.ringColor : couleur de l'anneau extérieur pointillé
  function svgPie(slices, size = 160, opts = {}) {
    const palette = opts.palette || NEON_PALETTE;
    const context = opts.context || "créance";
    const idP = `pie-${Math.floor(Math.random()*1e6)}`;
    const total = slices.reduce((s, x) => s + x.value, 0);
    if (total === 0) {
      return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
        <circle cx="${size/2}" cy="${size/2}" r="${size/2 - 4}" fill="none" stroke="rgba(236,72,153,0.20)" stroke-width="2" stroke-dasharray="3 4"/>
        <text x="${size/2}" y="${size/2}" text-anchor="middle" dominant-baseline="central"
              font-family="var(--font-mono)" font-size="10" fill="var(--ink-faint)"
              style="letter-spacing:0.1em">PAS DE DONNÉES</text>
      </svg>`;
    }
    const cx = size/2, cy = size/2, r = size/2 - 14;
    let angle = -Math.PI / 2;
    const paths = slices.map((s, i) => {
      const a = (s.value / total) * 2 * Math.PI;
      if (a <= 0) return "";
      const pct = Math.round((s.value / total) * 100);
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const nextAngle = angle + a;
      const x2 = cx + r * Math.cos(nextAngle);
      const y2 = cy + r * Math.sin(nextAngle);
      const large = a > Math.PI ? 1 : 0;
      const path = `<path d="M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z"
                          fill="${neonStroke(idP, i, palette)}" stroke="rgba(8,15,32,0.85)" stroke-width="1.5"
                          filter="url(#${idP}-glow)"
                          class="hud-segment"
                          data-label="${esc(s.label)}"
                          data-value="${fmtMoney(s.originalValue != null ? s.originalValue : s.value, s.currency || "EUR")}"
                          data-pct="${pct}%"
                          data-context="${context}">
                          <title>${esc(s.label)} : ${fmtMoney(s.originalValue != null ? s.originalValue : s.value, s.currency || "EUR")}</title>
                    </path>`;
      angle = nextAngle;
      return path;
    });
    const tickColor = opts.tickColor || "rgba(125, 211, 252, 0.55)";
    const tickMajor = opts.tickMajorColor || "rgba(34, 211, 238, 0.95)";
    const ringColor = opts.ringColor || "rgba(56,189,248,0.40)";
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-pie">
      ${neonDefs(idP, palette)}
      <!-- Tick marks extérieurs (HUD radar) -->
      ${neonTicks(cx, cy, r + 5, r + 9, 36, { color: tickColor, majorColor: tickMajor })}
      ${paths.join("")}
      <!-- Ring extérieur pointillé pour l'effet HUD -->
      <circle cx="${cx}" cy="${cy}" r="${r + 2}" fill="none" stroke="${ringColor}" stroke-width="0.8"
              stroke-dasharray="2 4"/>
    </svg>`;
  }

  // ------------------------------------------------------------------
  //  HUD Waveform Gauge — style ENERGY 75% (réf. infographic HUD)
  //  Cercle extérieur avec ticks radar, barres equalizer verticales
  //  à l'intérieur (une par client, hauteur proportionnelle), center
  //  avec total + label. Idéal pour "En attente" / créances.
  // ------------------------------------------------------------------
  function svgWaveformGauge(slices, totalLabel, size = 140) {
    const cx = size / 2, cy = size / 2;
    const idP = `wave-${Math.floor(Math.random()*1e6)}`;
    const total = slices.reduce((s, x) => s + x.value, 0);

    // Empty state
    if (total === 0) {
      return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-donut">
        <circle cx="${cx}" cy="${cy}" r="${size/2 - 14}" fill="none" stroke="rgba(56,189,248,0.15)" stroke-width="2" stroke-dasharray="3 4"/>
        <text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central"
              font-family="var(--font-mono)" font-size="9" fill="var(--ink-faint)"
              style="letter-spacing:0.2em">— vide —</text>
      </svg>`;
    }

    // Ring extérieur épais (style HUD ENERGY gauge)
    const rRing = size / 2 - 8;
    const rInner = size / 2 - 18;

    // Barres equalizer verticales DANS le cercle
    // Espace utile = diamètre de rInner avec un peu de marge
    const barAreaR = rInner - 6;   // rayon de la zone des barres
    const barCount = Math.min(Math.max(slices.length, 5), 12);  // 5 à 12 barres
    const barWidth = Math.max(2, Math.floor((barAreaR * 1.6) / barCount));
    const barGap = 2;
    const totalBarsWidth = barCount * barWidth + (barCount - 1) * barGap;
    const startX = cx - totalBarsWidth / 2;
    const maxBarH = rInner * 1.1;   // hauteur maximale

    // Génère les hauteurs : si on a moins de slices que de barres, on remplit
    // avec une distribution gaussienne autour du max pour faire la forme
    // de waveform symétrique (style audio equalizer).
    const heights = [];
    const sortedSlices = [...slices].sort((a, b) => b.value - a.value);
    for (let i = 0; i < barCount; i++) {
      // Distance au centre, normalisée [0, 1]
      const distFromCenter = Math.abs((barCount - 1) / 2 - i) / Math.max(1, (barCount - 1) / 2);
      // Atténuation par distance + variation par slice
      const sliceIdx = i % sortedSlices.length;
      const sliceWeight = sortedSlices[sliceIdx].value / sortedSlices[0].value;  // 0..1
      // Pattern : plus haut au centre, plus court aux extrémités, modulé par les slices
      const baseH = Math.max(0.25, (1 - distFromCenter * 0.55) * sliceWeight);
      // Petite variation pseudo-aléatoire déterministe pour casser le rythme
      const wobble = 0.85 + 0.15 * Math.sin(i * 1.7);
      heights.push(Math.max(0.20, baseH * wobble));
    }

    const bars = heights.map((h, i) => {
      const x = startX + i * (barWidth + barGap);
      const barH = h * maxBarH;
      // Garde la barre INSIDE le cercle (clip visuel par la circle ring)
      // y centré : la barre monte du centre vers le haut ET descend vers le bas, symétrique
      const y = cy - barH / 2;
      const sliceIdx = i % sortedSlices.length;
      const slice = sortedSlices[sliceIdx];
      const valFmt = fmtMoney(slice.originalValue != null ? slice.originalValue : slice.value, slice.currency || "EUR");
      const beginS = (0.15 + i * 0.06).toFixed(2);
      return `<rect x="${x}" y="${cy}" width="${barWidth}" height="0"
                    rx="${barWidth/2}" ry="${barWidth/2}"
                    fill="${neonStroke(idP, sliceIdx)}"
                    filter="url(#${idP}-glow)"
                    class="hud-segment"
                    data-label="${esc(slice.label)}"
                    data-value="${valFmt}"
                    data-pct="${Math.round((slice.value/total)*100)}%"
                    data-context="créance">
                <title>${esc(slice.label)} : ${valFmt}</title>
                <animate attributeName="height" from="0" to="${barH}"
                         dur="0.8s" begin="${beginS}s" fill="freeze"
                         calcMode="spline" keySplines="0.4 0 0.2 1"/>
                <animate attributeName="y" from="${cy}" to="${y}"
                         dur="0.8s" begin="${beginS}s" fill="freeze"
                         calcMode="spline" keySplines="0.4 0 0.2 1"/>
              </rect>`;
    }).join("");

    // Format du total pour le centre (compact)
    const fmtCompact = (n) => n >= 1000 ? (Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, "") + "k" : Math.round(n);

    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-donut hud-waveform-gauge">
      ${neonDefs(idP)}
      <!-- Anneau principal HUD (épais, glowing) -->
      <circle cx="${cx}" cy="${cy}" r="${rRing}" fill="none"
              stroke="url(#${idP}-grad-0)" stroke-width="2.5"
              filter="url(#${idP}-glow)"/>
      <!-- Anneau intérieur fin -->
      <circle cx="${cx}" cy="${cy}" r="${rInner}" fill="none"
              stroke="rgba(34, 211, 238, 0.45)" stroke-width="1"/>
      <!-- Tick marks radiaux entre les 2 anneaux -->
      ${neonTicks(cx, cy, rInner + 2, rRing - 2, 60, { majorEvery: 5, majorExtra: 2 })}
      <!-- Halo radial central -->
      <circle cx="${cx}" cy="${cy}" r="${rInner - 4}" fill="url(#${idP}-halo)"/>
      <!-- Barres equalizer (les data) -->
      ${bars}
      <!-- Label en haut -->
      <text x="${cx}" y="${cy - rInner * 0.55}" text-anchor="middle"
            font-family="var(--font-mono)" font-size="7.5" fill="#7dd3fc"
            style="letter-spacing:0.25em">${esc(totalLabel || "EN ATTENTE")}</text>
      <!-- Total en bas, en gros, sous les barres -->
      <text x="${cx}" y="${cy + rInner * 0.72}" text-anchor="middle"
            font-family="var(--font-display)" font-size="16" font-weight="600" fill="#e0f2fe"
            style="letter-spacing:0.02em">${fmtCompact(total)}€</text>
    </svg>`;
  }

  // ------------------------------------------------------------------
  //  Donut MRR pour les abonnements — futuriste, total au centre.
  //  Chaque segment = un client. Plus de "rail" complet : on remplit
  //  exactement le cercle (100% = total MRR), comme un radar plein.
  // ------------------------------------------------------------------
  function svgMrrDonut(slices, size = 140) {
    const r = size / 2 - 20;   // -20 pour laisser la place aux tick marks
    const cx = size / 2, cy = size / 2;
    const C = 2 * Math.PI * r;
    const total = slices.reduce((s, x) => s + x.value, 0);
    const idP = `mrr-${Math.floor(Math.random()*1e6)}`;

    if (total === 0) {
      return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-donut">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(56,189,248,0.15)" stroke-width="14" stroke-dasharray="3 4"/>
        <text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central"
              font-family="var(--font-mono)" font-size="9" fill="var(--ink-faint)"
              style="letter-spacing:0.2em">— vide —</text>
      </svg>`;
    }

    let offset = 0;
    const segs = slices.map((s, i) => {
      const len = (s.value / total) * C;
      if (len <= 0) return "";
      const pct = Math.round((s.value / total) * 100);
      const finalDash = `${Math.max(0, len - 1.5)} ${C - (len - 1.5)}`;
      // BUG WebKit : transform="rotate(-90 cx cy)" cassait le rendu du stroke.
      // Fix : retire le transform, décale le départ via dashoffset (+C/4).
      const segPath = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
                         stroke="${neonStroke(idP, i)}" stroke-width="14"
                         stroke-dasharray="${finalDash}"
                         stroke-dashoffset="${C/4 - offset}"
                         filter="url(#${idP}-glow)"
                         class="hud-segment hud-segment--draw"
                         style="--seg-delay: ${(0.15 + i * 0.10).toFixed(2)}s;"
                         data-label="${esc(s.label)}"
                         data-value="${fmtMoney(s.originalValue != null ? s.originalValue : s.value, s.currency || "EUR")}/mois"
                         data-pct="${pct}%"
                         data-context="MRR">
                         <title>${esc(s.label)} : ${fmtMoney(s.originalValue != null ? s.originalValue : s.value, s.currency || "EUR")}/mois</title>
                       </circle>`;
      offset += len;
      return segPath;
    }).join("");

    // Format compact pour le centre : "1.4k" si > 1000
    const fmtCompact = (n) => n >= 1000 ? (Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, "") + "k" : Math.round(n);

    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-donut">
      ${neonDefs(idP)}
      <!-- Halo radial central -->
      <circle cx="${cx}" cy="${cy}" r="${r - 7}" fill="url(#${idP}-halo)"/>
      <!-- Tick marks extérieurs (HUD radar) -->
      ${neonTicks(cx, cy, r + 7, r + 11, 36)}
      <!-- Ring extérieur pointillé fin -->
      <circle cx="${cx}" cy="${cy}" r="${r + 13}" fill="none" stroke="rgba(56,189,248,0.18)" stroke-width="0.6"
              stroke-dasharray="2 4"/>
      <!-- Anneau intérieur fin -->
      <circle cx="${cx}" cy="${cy}" r="${r - 12}" fill="none" stroke="rgba(125, 211, 252, 0.30)" stroke-width="0.8"
              stroke-dasharray="2 4"/>
      ${segs}
      <!-- centre : MRR -->
      <circle cx="${cx}" cy="${cy}" r="2" fill="#22d3ee" filter="url(#${idP}-glow-strong)"/>
      <text x="${cx}" y="${cy - 8}" text-anchor="middle" dominant-baseline="central"
            font-family="var(--font-display)" font-size="22" fill="#e0f2fe" font-weight="600"
            style="letter-spacing:0.02em">${fmtCompact(total)}€</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle"
            font-family="var(--font-mono)" font-size="8" fill="#7dd3fc"
            style="letter-spacing:0.22em">MRR / MOIS</text>
    </svg>`;
  }

  // Bars 12 mois (réutilisée dans modal finance)
  function svgBars12(history, ymCur, tgt, maxV) {
    return history.map(h => {
      const pct = maxV ? (h.amount / maxV) * 100 : 0;
      const tgtPct = maxV && tgt ? (tgt / maxV) * 100 : 0;
      const isCur = h.ym === ymCur;
      const [y, m] = h.ym.split("-").map(Number);
      const lbl = new Date(y, m - 1, 1).toLocaleDateString("fr-FR", { month: "short" });
      return `
        <div class="biz-bars__col" title="${h.ym} : ${fmtEur(h.amount)}">
          ${tgtPct > 0 ? `<div class="biz-bars__target" style="bottom:${tgtPct}%"></div>` : ""}
          <div class="biz-bars__bar ${isCur ? "is-current" : ""}" style="height:${pct}%"></div>
          <div class="biz-bars__lbl">${lbl}</div>
        </div>`;
    }).join("");
  }

  // ------------------------------------------------------------------
  //  Palette néon — bleus futuristes pour tous les charts Finance.
  //  Chaque entrée a une couleur principale + une couleur "centre" plus
  //  claire pour les gradients radiaux (donne l'effet halo HUD).
  // ------------------------------------------------------------------
  const NEON_PALETTE = [
    { main: "#22d3ee", lite: "#a5f3fc" },  // electric cyan
    { main: "#0ea5e9", lite: "#7dd3fc" },  // sky blue
    { main: "#3b82f6", lite: "#93c5fd" },  // royal blue
    { main: "#6366f1", lite: "#a5b4fc" },  // indigo
    { main: "#06b6d4", lite: "#67e8f9" },  // bright cyan
    { main: "#0284c7", lite: "#7dd3fc" },  // deep ocean
    { main: "#818cf8", lite: "#c7d2fe" },  // soft indigo
    { main: "#38bdf8", lite: "#bae6fd" }   // ice
  ];
  const PIE_COLORS = NEON_PALETTE.map(p => p.main); // backward compat

  // Palette MAGENTA/PINK néon — dédiée au pie "En attente" (créances).
  // Sémantique "attention" sans agressivité, néon façon Freepik infographic.
  const MAGENTA_PALETTE = [
    { main: "#ec4899", lite: "#fbcfe8" },  // hot pink
    { main: "#d946ef", lite: "#f0abfc" },  // magenta
    { main: "#f472b6", lite: "#fce7f3" },  // rose
    { main: "#fb7185", lite: "#fecdd3" },  // coral
    { main: "#a855f7", lite: "#e9d5ff" },  // violet
    { main: "#e879f9", lite: "#f5d0fe" },  // soft magenta
    { main: "#c026d3", lite: "#e879f9" },  // fuchsia deep
    { main: "#ff79c6", lite: "#ffc0e2" }   // pink synthwave
  ];
  const MAGENTA_COLORS = MAGENTA_PALETTE.map(p => p.main);

  // <defs> commun à tous les SVG charts : gradients radiaux + filter glow
  // (un seul nœud injecté par chart, partagé par toutes ses segments).
  function neonDefs(idPrefix, palette = NEON_PALETTE) {
    return `
      <defs>
        <filter id="${idPrefix}-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3.5" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
        <filter id="${idPrefix}-glow-strong" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" result="blur1"/>
          <feGaussianBlur stdDeviation="2" result="blur2" in="SourceGraphic"/>
          <feMerge>
            <feMergeNode in="blur1"/>
            <feMergeNode in="blur2"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
        ${neonHalo(idPrefix)}
        ${palette.map((c, i) => `
          <linearGradient id="${idPrefix}-grad-${i}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${c.lite}" stop-opacity="1"/>
            <stop offset="100%" stop-color="${c.main}" stop-opacity="1"/>
          </linearGradient>
        `).join("")}
      </defs>`;
  }

  // Renvoie l'URL CSS d'un gradient pour un slice donné (par index).
  function neonStroke(idPrefix, idx, palette = NEON_PALETTE) {
    return `url(#${idPrefix}-grad-${idx % palette.length})`;
  }

  // ------------------------------------------------------------------
  //  Tick marks radiaux autour d'un cercle — donne le look "HUD radar"
  //  Chaque Nème tick est plus long pour faire la graduation principale.
  // ------------------------------------------------------------------
  function neonTicks(cx, cy, rInner, rOuter, count, opts = {}) {
    const color = opts.color || "rgba(125, 211, 252, 0.55)";
    const majorColor = opts.majorColor || "rgba(34, 211, 238, 0.95)";
    const majorEvery = opts.majorEvery || 5;
    const majorExtra = opts.majorExtra || 4;  // ticks majeurs plus longs
    // Animation : ticks apparaissent en cascade autour du cercle.
    // Durée totale fixée pour qu'elle reste fluide quel que soit `count`.
    const animate = opts.animate !== false;
    const totalDur = 0.9;    // durée totale d'apparition (s)
    const tickDur  = 0.35;   // durée d'apparition d'un tick (s)
    let out = "";
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 2 * Math.PI - Math.PI / 2;
      const isMajor = i % majorEvery === 0;
      const ri = rInner;
      const ro = rOuter + (isMajor ? majorExtra : 0);
      const x1 = cx + ri * Math.cos(a);
      const y1 = cy + ri * Math.sin(a);
      const x2 = cx + ro * Math.cos(a);
      const y2 = cy + ro * Math.sin(a);
      const stroke = isMajor ? majorColor : color;
      const sw = isMajor ? 1.4 : 0.9;
      // Tick animé : démarre à opacity 0 + part du rayon intérieur,
      // puis se déploie vers l'extérieur (anim conjointe opacity + position).
      const animPart = animate ? `
        <animate attributeName="opacity" from="0" to="1"
                 dur="${tickDur}s" begin="${(0.15 + (i / count) * totalDur).toFixed(3)}s"
                 fill="freeze" calcMode="spline" keySplines="0.4 0 0.2 1"/>
        <animate attributeName="x2" from="${x1.toFixed(2)}" to="${x2.toFixed(2)}"
                 dur="${tickDur}s" begin="${(0.15 + (i / count) * totalDur).toFixed(3)}s"
                 fill="freeze" calcMode="spline" keySplines="0.4 0 0.2 1"/>
        <animate attributeName="y2" from="${y1.toFixed(2)}" to="${y2.toFixed(2)}"
                 dur="${tickDur}s" begin="${(0.15 + (i / count) * totalDur).toFixed(3)}s"
                 fill="freeze" calcMode="spline" keySplines="0.4 0 0.2 1"/>` : "";
      out += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}"
              x2="${animate ? x1.toFixed(2) : x2.toFixed(2)}" y2="${animate ? y1.toFixed(2) : y2.toFixed(2)}"
              stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"
              ${animate ? `opacity="0"` : ""}>${animPart}</line>`;
    }
    return out;
  }

  // Halo radial pour fond du centre (effet "data display" lumineux)
  function neonHalo(idPrefix) {
    return `
      <radialGradient id="${idPrefix}-halo" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="rgba(34, 211, 238, 0.18)"/>
        <stop offset="60%" stop-color="rgba(34, 211, 238, 0.05)"/>
        <stop offset="100%" stop-color="rgba(34, 211, 238, 0)"/>
      </radialGradient>`;
  }

  // ==================================================================
  //  RENDU : Bandeau "Business" (Finance + Pipeline) sous "À faire"
  //  ----------------------------------------------------------------
  //  Toujours visible quel que soit l'onglet. 2 cartes côte à côte.
  // ==================================================================

  function renderBizStrip() {
    const host = document.getElementById("biz-strip");
    if (!host || !DATA.adseen_business) return;

    // -------- Données Finance --------
    const ymCur = curYM();
    // Totaux par devise (sources de vérité)
    const curRevByCurrency = revenueForMonthByCurrency(ymCur);
    const recByCurrency    = receivablesByCurrency();
    const prevRevByCur     = revenueForMonthByCurrency(prevYM());
    const n1RevByCur       = revenueForMonthByCurrency(sameMonthLastYear());
    // Totaux convertis en EUR pour les comparaisons (objectif, donut, %)
    const curRev = totalInEUR(curRevByCurrency);
    const prevRev = totalInEUR(prevRevByCur);
    const n1Rev = totalInEUR(n1RevByCur);
    const ytd = revenueYTD(curYear());     // déjà somme brute, à raffiner si besoin
    const ytdN1 = revenueYTD(curYear() - 1);
    const tgt = target();
    const pctTarget = tgt ? Math.min(100, Math.round((curRev / tgt) * 100)) : 0;
    const deltaPrev = prevRev ? ((curRev - prevRev) / prevRev) * 100 : 0;
    const deltaN1 = n1Rev ? ((curRev - n1Rev) / n1Rev) * 100 : 0;
    const deltaYtd = ytdN1 ? ((ytd - ytdN1) / ytdN1) * 100 : 0;
    const recT = totalInEUR(recByCurrency);
    const recOver = receivablesOverdueCount();

    // -------- Données Pipeline --------
    const pipe = pipeValue();
    const byStage = leadsByStage();
    const followUp = leadsToFollowUp();
    const cur = activeLeads().length;
    const convRate = conversionRate();

    // -------- Données pour pie charts --------
    // Pour les charts (donut/pie), on a besoin des proportions en EUR :
    //   `.value`       = valeur convertie en EUR (sert au calcul de longueur de segment)
    //   `.originalValue` + `.currency` = valeur d'origine (sert à l'affichage par row)
    // Encaissé ce mois : par client+devise (tranches du donut empilé)
    const paidSorted = revenueByClientForMonth(ymCur)
      .map(s => ({ ...s, valueEUR: convertToEUR(s.value, s.currency) }))
      .sort((a, b) => b.valueEUR - a.valueEUR);
    const paidSlices = paidSorted.map((s, i) => ({
      label: s.client,
      value: s.valueEUR,            // pour le rendu du donut (proportions EUR)
      originalValue: s.value,       // pour l'affichage par row
      currency: s.currency,
      color: PIE_COLORS[i % PIE_COLORS.length]
    }));
    // En attente : créances par client+devise — palette CYAN/BLEU néon
    const unpaidSorted = receivablesByClient()
      .map(s => ({ ...s, valueEUR: convertToEUR(s.value, s.currency) }))
      .sort((a, b) => b.valueEUR - a.valueEUR);
    const unpaidSlices = unpaidSorted.map((s, i) => ({
      label: s.client,
      value: s.valueEUR,
      originalValue: s.value,
      currency: s.currency,
      color: PIE_COLORS[i % PIE_COLORS.length]
    }));

    // -------- Données Abonnements (avec couleurs néon) --------
    const subs = activeSubscriptions();
    const mrr = subscriptionsMRR();
    const arr = subscriptionsARR();
    const mrrByCurrency = subscriptionsMRRByCurrency();
    // ARR par devise = MRR × 12, devise par devise
    const arrByCurrency = Object.fromEntries(
      Object.entries(mrrByCurrency).map(([c, v]) => [c, v * 12])
    );
    const subSlices = subs.map((s, i) => {
      const orig = s.amount || 0;
      const cur = s.currency || "EUR";
      return {
        label: s.client,
        value: convertToEUR(orig, cur),   // pour le donut en EUR
        originalValue: orig,
        currency: cur,
        color: PIE_COLORS[i % PIE_COLORS.length]
      };
    });

    // ────────────────────────────────────────────────────────────────
    //  NOUVEAU LAYOUT : 3 grosses cartes Finance alignées en haut
    //  (Encaissé · En attente · Abonnements), puis Pipeline plein large.
    // ────────────────────────────────────────────────────────────────
    host.innerHTML = `
      <!-- En-tête de section -->
      <div class="biz-section-head">
        <div class="biz-section-head__left">
          <span class="biz-widget__pip"></span>
          <span class="biz-section-head__title">FINANCE</span>
          <span class="biz-section-head__period">${esc(curMonthName())} ${curYear()}</span>
        </div>
        <div class="biz-section-head__right">
          <span class="biz-cmp-pill ${deltaPrev >= 0 ? "up" : "down"}">${prevRev ? fmtPct(deltaPrev) + " vs mois dernier" : "— vs mois dernier"}</span>
          <span class="biz-cmp-pill">YTD ${fmtEur(ytd)}</span>
          <span class="biz-cmp-pill biz-cmp-pill--target" title="Modifier l'objectif" id="biz-edit-target">🎯 ${fmtEur(tgt)} <span style="opacity:.6">✎</span></span>
          <button class="biz-cta-inline" id="biz-open-clients">👥 Tous les clients</button>
          <button class="biz-cta-inline" id="biz-open-finance">→ Détail</button>
        </div>
      </div>

      <!-- 3 cartes Finance hero alignées -->
      <div class="biz-hero-grid">

        <!-- ━━━━━ CARTE 1 : ENCAISSÉ (% Objectif) ━━━━━ -->
        <div class="biz-hero-card biz-hero-card--paid">
          <div class="biz-hero-card__head">
            <span class="biz-hero-card__dot biz-hero-card__dot--paid"></span>
            <span class="biz-hero-card__lbl">Encaissé</span>
            <span class="biz-hero-card__period">${esc(curMonthName())}</span>
            <button class="biz-hero-card__add" id="biz-quick-add-paid" title="Ajouter un encaissement reçu">+</button>
          </div>
          <div class="biz-hero-card__chart">${svgStackedGoalDonut(paidSlices, tgt, 240)}</div>
          <div class="biz-hero-card__big">${renderMultiCurrencyTotal(curRevByCurrency)}</div>
          <div class="biz-hero-card__sub">sur objectif de <b>${fmtEur(tgt)}</b></div>
          <div class="biz-hero-card__list">
            ${paidSlices.length === 0 ? `<div class="biz-fin-empty">— aucune facture payée ce mois —</div>` :
              paidSlices.map((s, idx) => `
                <div class="biz-fin-block__row ${idx >= 4 ? "biz-fin-block__row--extra" : ""}">
                  <span class="biz-fin-block__row-dot" style="background:${s.color}"></span>
                  <span class="biz-fin-block__row-name biz-fin-block__row-name--clickable" data-client="${esc(s.label)}" title="Voir le détail client">${esc(s.label)}</span>
                  <span class="biz-fin-block__row-amount">${fmtMoney(s.originalValue, s.currency || "EUR")}</span>
                </div>`).join("")}
            ${paidSlices.length > 4 ? `<button class="biz-fin-block__more" data-toggle-list type="button">+ ${paidSlices.length - 4} autres ▼</button>` : ""}
          </div>
        </div>

        <!-- ━━━━━ CARTE 2 : EN ATTENTE ━━━━━ -->
        <div class="biz-hero-card biz-hero-card--unpaid">
          <div class="biz-hero-card__head">
            <span class="biz-hero-card__dot biz-hero-card__dot--unpaid"></span>
            <span class="biz-hero-card__lbl">En attente</span>
            ${recOver > 0
              ? `<span class="biz-hero-card__alert">⚠ ${recOver} en retard</span>`
              : `<span class="biz-hero-card__period">à encaisser</span>`}
            <button class="biz-hero-card__add" id="biz-quick-add-unpaid" title="Ajouter une facture en attente">+</button>
          </div>
          <div class="biz-hero-card__chart">${svgWaveformGauge(unpaidSlices, "EN ATTENTE", 240)}</div>
          <div class="biz-hero-card__big">${renderMultiCurrencyTotal(recByCurrency)}</div>
          <div class="biz-hero-card__sub">${unpaidSlices.length} client${unpaidSlices.length > 1 ? "s" : ""} ${unpaidSlices.length > 1 ? "concernés" : "concerné"}</div>
          <div class="biz-hero-card__list">
            ${unpaidSlices.length === 0 ? `<div class="biz-fin-empty">— tout est encaissé ✨ —</div>` :
              unpaidSlices.map((s, idx) => `
                <div class="biz-fin-block__row ${idx >= 4 ? "biz-fin-block__row--extra" : ""}">
                  <span class="biz-fin-block__row-dot" style="background:${s.color}"></span>
                  <span class="biz-fin-block__row-name biz-fin-block__row-name--clickable" data-client="${esc(s.label)}" title="Voir le détail client">${esc(s.label)}</span>
                  <span class="biz-fin-block__row-amount">${fmtMoney(s.originalValue, s.currency || "EUR")}</span>
                </div>`).join("")}
            ${unpaidSlices.length > 4 ? `<button class="biz-fin-block__more" data-toggle-list type="button">+ ${unpaidSlices.length - 4} autres ▼</button>` : ""}
          </div>
        </div>

        <!-- ━━━━━ CARTE 3 : ABONNEMENTS (MRR) ━━━━━ -->
        <div class="biz-hero-card biz-hero-card--subs">
          <div class="biz-hero-card__head">
            <span class="biz-hero-card__dot biz-hero-card__dot--subs"></span>
            <span class="biz-hero-card__lbl">Abonnements</span>
            <span class="biz-hero-card__period">${subs.length} actif${subs.length > 1 ? "s" : ""}</span>
          </div>
          <div class="biz-hero-card__chart">${svgMrrDonut(subSlices, 240)}</div>
          <div class="biz-hero-card__big">${renderMultiCurrencyTotal(mrrByCurrency)}<span class="biz-hero-card__big-unit">/mois</span></div>
          <div class="biz-hero-card__sub">ARR projeté <b>${renderMultiCurrencyTotal(arrByCurrency)}</b></div>
          <div class="biz-hero-card__list">
            ${subs.length === 0 ? `<div class="biz-fin-empty">— aucun abonnement actif (coche 🔄 sur une facture) —</div>` :
              subs.map((s, i) => {
                const inst = latestInstanceFor(s);
                const st = invoiceStatus(inst);
                const stColor = st === "paid" ? "#34d399" : st === "overdue" ? "#f87171" : "#fbbf24";
                const color = PIE_COLORS[i % PIE_COLORS.length];
                // Jour du mois où ce paiement tombe (issueDate du template)
                const dayOfMonth = s.issueDate ? parseInt(s.issueDate.slice(8, 10), 10) : null;
                const dayBadge = dayOfMonth
                  ? `<span class="biz-fin-block__row-day" title="Paiement le ${dayOfMonth} de chaque mois">le ${dayOfMonth}</span>`
                  : "";
                return `
                  <div class="biz-fin-block__row ${i >= 4 ? "biz-fin-block__row--extra" : ""}">
                    <span class="biz-fin-block__row-dot" style="background:${color}"></span>
                    <span class="biz-fin-block__row-name biz-fin-block__row-name--clickable" data-client="${esc(s.client)}" title="Voir le détail client">${esc(s.client)}${dayBadge}</span>
                    <span class="biz-fin-block__row-status" style="background:${stColor}" title="${st}"></span>
                    <span class="biz-fin-block__row-amount">${fmtMoney(s.amount || 0, s.currency || "EUR")}<span class="biz-fin-block__row-amount-unit">/m</span></span>
                  </div>`;
              }).join("")}
            ${subs.length > 4 ? `<button class="biz-fin-block__more" data-toggle-list type="button">+ ${subs.length - 4} autres ▼</button>` : ""}
          </div>
        </div>

      </div>

      <!-- ━━━━━━━━━━ PIPELINE — Pleine largeur ━━━━━━━━━━ -->
      <div class="biz-widget biz-widget--pipeline">
        <div class="biz-widget__title">
          <span class="biz-widget__pip"></span>PIPELINE
          <span class="biz-widget__meta">
            ${fmtEur(pipe)} · ${cur} lead${cur > 1 ? "s" : ""} actif${cur > 1 ? "s" : ""}${convRate != null ? ` · ${convRate.toFixed(0)}% conv.` : ""}
          </span>
          <button class="btn biz-btn-add" id="biz-add-lead-inline">+ Nouveau lead</button>
        </div>

        ${followUp.length > 0 ? `
          <div class="biz-followup">
            <div class="biz-followup__icon">🔥</div>
            <div>
              <b>${followUp.length} lead${followUp.length > 1 ? "s" : ""} à relancer</b>
              <div class="biz-row__sub">échéance atteinte ou dépassée</div>
            </div>
          </div>` : ""}

        <div class="biz-kanban biz-kanban--inline">
          ${STAGES.map(s => {
            const cards = byStage[s.key] || [];
            const value = cards.reduce((acc, l) => acc + (l.value || 0), 0);
            return `
              <div class="biz-kan-col biz-kan-col--${s.key}">
                <div class="biz-kan-col__head" style="--c:${s.color}">
                  <span class="biz-kan-col__dot"></span>
                  <span class="biz-kan-col__title">${s.label}</span>
                  <span class="biz-kan-col__count">${cards.length}</span>
                </div>
                <div class="biz-kan-col__val">${fmtEur(value)}</div>
                <div class="biz-kan-col__list">
                  ${cards.length === 0 ? `<div class="biz-kan-empty">—</div>` : cards.map(l => leadCard(l)).join("")}
                </div>
              </div>`;
          }).join("")}
        </div>
      </div>
    `;

    document.getElementById("biz-open-finance")?.addEventListener("click", openFinanceModal);
    document.getElementById("biz-edit-target")?.addEventListener("click", openTargetForm);
    document.getElementById("biz-open-clients")?.addEventListener("click", openAllClientsModal);

    // Count-up des big numbers (0 → cible). Démarre 200ms après le rendu pour
    // laisser la fadeUp des cards finir. Respecte prefers-reduced-motion.
    bindCounters(host, { delay: 200, duration: 1100 });

    // Toggle "+ N autres" : déploie / replie la suite de la liste sur clic
    host.querySelectorAll("[data-toggle-list]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const list = btn.closest(".biz-hero-card__list");
        if (!list) return;
        const isOpen = list.classList.toggle("is-expanded");
        // Update label : "+ 3 autres ▼" ↔ "Réduire ▲"
        if (isOpen) {
          btn.dataset.originalText = btn.textContent;
          btn.textContent = "Réduire ▲";
        } else {
          btn.textContent = btn.dataset.originalText || btn.textContent;
        }
      });
    });

    // Boutons "+ ajouter rapidement" sur les cartes Finance
    // Encaissé : ouvre form de nouvelle facture avec paidDate = aujourd'hui
    document.getElementById("biz-quick-add-paid")?.addEventListener("click", () => {
      openInvoiceForm({ paidDate: todayISO(), issueDate: todayISO() });
    });
    // En attente : ouvre form de nouvelle facture sans paidDate
    document.getElementById("biz-quick-add-unpaid")?.addEventListener("click", () => {
      openInvoiceForm({ issueDate: todayISO() });
    });

    // Pipeline inline : + Nouveau lead + clic sur les cartes
    document.getElementById("biz-add-lead-inline")?.addEventListener("click", () => openLeadForm());
    host.querySelectorAll(".biz-kanban--inline .biz-card").forEach(card => {
      // Le clic ouvre le détail, MAIS pas si on est en train de drag
      let downX = 0, downY = 0, moved = false;
      card.addEventListener("mousedown", (e) => { downX = e.clientX; downY = e.clientY; moved = false; });
      card.addEventListener("mousemove", (e) => {
        if (Math.abs(e.clientX - downX) > 4 || Math.abs(e.clientY - downY) > 4) moved = true;
      });
      card.addEventListener("click", (e) => {
        if (moved) return;     // c'était un drag, pas un clic
        openLeadDetail(card.dataset.lead);
      });
    });

    // Drag & drop entre stages (HTML5 native)
    bindKanbanDnD(host);

    // Hover interactif sur les segments des charts (tooltip flottant)
    bindChartHover(host);

    // Clic sur un nom de client dans les 3 listes → vue détail client
    host.querySelectorAll(".biz-fin-block__row-name--clickable").forEach(el => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        openClientDetail(el.dataset.client);
      });
    });
  }

  // ==================================================================
  //  MODAL — Détail Client (toutes ses factures + actions)
  // ==================================================================
  // ==================================================================
  //  MODAL — Tous les clients (vue agrégée + historique paiements)
  // ==================================================================
  function openAllClientsModal() {
    const allInvs = getInvoices();
    if (!allInvs.length) {
      alert("Aucun client à afficher.");
      return;
    }

    // Agrège par nom de client
    const byClient = {};
    allInvs.forEach(inv => {
      if (!inv.client) return;
      if (!byClient[inv.client]) {
        byClient[inv.client] = {
          name: inv.client,
          invs: [], payments: [],
          totalPaid: 0, totalDue: 0, totalAmount: 0,
          overdueCount: 0, paidCount: 0, partialCount: 0, pendingCount: 0,
          lastPaymentDate: null, lastIssueDate: null,
          contact: null, email: null, phone: null,
          hasSub: false, mrr: 0
        };
      }
      const c = byClient[inv.client];
      c.invs.push(inv);
      const paid = getPaidAmount(inv);
      const due = getOutstanding(inv);
      c.totalPaid += paid;
      c.totalDue += due;
      c.totalAmount += getInvoiceTTC(inv);
      const st = invoiceStatus(inv);
      if (st === "overdue") c.overdueCount++;
      if (st === "paid") c.paidCount++;
      if (st === "partial") c.partialCount++;
      if (st === "pending") c.pendingCount++;
      getPayments(inv).forEach(p => {
        c.payments.push({ ...p, invoiceId: inv.id, invoiceDesc: inv.description });
        if (!c.lastPaymentDate || p.date > c.lastPaymentDate) c.lastPaymentDate = p.date;
      });
      if (inv.issueDate && (!c.lastIssueDate || inv.issueDate > c.lastIssueDate)) {
        c.lastIssueDate = inv.issueDate;
      }
      if (inv.clientContact && !c.contact) c.contact = inv.clientContact;
      if (inv.clientEmail   && !c.email)   c.email   = inv.clientEmail;
      if (inv.clientPhone   && !c.phone)   c.phone   = inv.clientPhone;
      if (inv.recurring === "monthly") c.hasSub = true;
    });

    // Ajoute le MRR par client depuis activeSubscriptions
    activeSubscriptions().forEach(s => {
      if (byClient[s.client]) byClient[s.client].mrr += (s.amount || 0);
    });

    // Trie par chiffre d'affaires total (paid + due) décroissant
    const clients = Object.values(byClient).sort((a, b) =>
      (b.totalPaid + b.totalDue) - (a.totalPaid + a.totalDue)
    );

    // Stats globales (header)
    const totalClients = clients.length;
    const totalRev   = clients.reduce((s, c) => s + c.totalPaid, 0);
    const totalDueG  = clients.reduce((s, c) => s + c.totalDue, 0);
    const totalMRR   = clients.reduce((s, c) => s + c.mrr, 0);

    const html = `
      <div class="seo-modal__head">
        <div class="seo-modal__title">👥 Tous les clients (${totalClients})</div>
        <div class="seo-modal__subtitle">
          Total encaissé <b>${fmtEur(totalRev)}</b> · En attente <b>${fmtEur(totalDueG)}</b>${totalMRR > 0 ? ` · MRR <b>${fmtEur(totalMRR)}</b>/mois` : ""}
        </div>
      </div>

      <div class="modal__section">
        <div class="biz-clients-list">
          ${clients.map(c => {
            const lastPay = c.lastPaymentDate ? fmtDate(c.lastPaymentDate) : "—";
            const recentPayments = c.payments
              .slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""))
              .slice(0, 3);
            return `
              <div class="biz-clients-row" data-client-detail="${esc(c.name)}" title="Cliquer pour voir le détail">
                <div class="biz-clients-row__main">
                  <div class="biz-clients-row__name">
                    ${c.hasSub ? '<span class="biz-clients-row__sub-badge" title="Abonnement actif">🔄</span>' : ""}
                    ${esc(c.name)}
                  </div>
                  <div class="biz-clients-row__meta">
                    ${c.invs.length} document${c.invs.length > 1 ? "s" : ""}
                    ${c.overdueCount > 0 ? ` · <span class="biz-clients-row__overdue">⚠ ${c.overdueCount} en retard</span>` : ""}
                    ${c.email ? ` · ${esc(c.email)}` : ""}
                  </div>
                </div>
                <div class="biz-clients-row__stats">
                  <div class="biz-clients-row__stat biz-clients-row__stat--paid">
                    <span class="biz-clients-row__stat-lbl">Payé</span>
                    <span class="biz-clients-row__stat-val">${fmtEur(c.totalPaid)}</span>
                  </div>
                  <div class="biz-clients-row__stat ${c.totalDue > 0 ? "biz-clients-row__stat--due" : ""}">
                    <span class="biz-clients-row__stat-lbl">Reste</span>
                    <span class="biz-clients-row__stat-val">${fmtEur(c.totalDue)}</span>
                  </div>
                  ${c.mrr > 0 ? `
                  <div class="biz-clients-row__stat biz-clients-row__stat--mrr">
                    <span class="biz-clients-row__stat-lbl">MRR</span>
                    <span class="biz-clients-row__stat-val">${fmtEur(c.mrr)}<span class="biz-clients-row__stat-unit">/m</span></span>
                  </div>` : ""}
                </div>
                ${recentPayments.length > 0 ? `
                  <div class="biz-clients-row__payments">
                    <span class="biz-clients-row__payments-lbl">Derniers paiements :</span>
                    ${recentPayments.map(p => `
                      <span class="biz-clients-row__payment">
                        <span class="biz-clients-row__payment-date">${fmtDate(p.date)}</span>
                        <span class="biz-clients-row__payment-amount">${fmtEur(p.amount)}</span>
                      </span>`).join("")}
                  </div>` : `
                  <div class="biz-clients-row__payments biz-clients-row__payments--empty">
                    Aucun paiement reçu pour l'instant
                  </div>`}
              </div>`;
          }).join("")}
        </div>
      </div>
    `;
    openModal(html);
    // Clic sur une row → ouvre le détail client complet
    modalBody().querySelectorAll("[data-client-detail]").forEach(row => {
      row.addEventListener("click", () => openClientDetail(row.dataset.clientDetail));
    });
  }

  function openClientDetail(clientName) {
    if (!clientName) return;
    const all = getInvoices().filter(i => i.client === clientName);
    if (!all.length) {
      alert("Aucune facture trouvée pour " + clientName);
      return;
    }

    const sorted = [...all].sort((a, b) => (b.issueDate || "").localeCompare(a.issueDate || ""));
    // On sépare les FACTURES (incluent factures+reçus) des DEVIS (proposals)
    // Les devis n'entrent pas dans le calcul "déjà payé / reste à payer"
    // (un devis n'est pas une créance — il devient une facture une fois accepté).
    const factures = sorted.filter(i => i.documentType !== "quote");
    const devis    = sorted.filter(i => i.documentType === "quote");
    // Stats par DEVISE — pour gérer le multi-devise du client (rare mais possible)
    const totalPaidByCur = {};
    const totalDueByCur  = {};
    factures.forEach(i => {
      const cur = i.currency || "EUR";
      totalPaidByCur[cur] = (totalPaidByCur[cur] || 0) + getPaidAmount(i);
      totalDueByCur[cur]  = (totalDueByCur[cur] || 0) + getOutstanding(i);
    });
    const overdueCount = factures.filter(i => invoiceStatus(i) === "overdue").length;
    const invoicesCount = sorted.length;
    // Abonnement actif pour ce client (premier match recurring)
    const subForClient = activeSubscriptions().filter(s => s.client === clientName);
    const clientMRRByCur = {};
    subForClient.forEach(s => {
      const cur = s.currency || "EUR";
      clientMRRByCur[cur] = (clientMRRByCur[cur] || 0) + (s.amount || 0);
    });
    const hasMRR = subForClient.length > 0;

    // Premier coordonnées trouvées (contact, email, phone, address)
    const withContact = sorted.find(i => i.clientContact || i.clientEmail || i.clientPhone || i.clientAddress);

    const html = `
      <div class="seo-modal__head">
        <div class="seo-modal__title">${esc(clientName)}</div>
        <div class="seo-modal__subtitle">
          ${invoicesCount} document${invoicesCount > 1 ? "s" : ""}
          ${withContact?.clientEmail ? ` · <a class="seo-link" href="mailto:${esc(withContact.clientEmail)}">${esc(withContact.clientEmail)}</a>` : ""}
          ${withContact?.clientPhone ? ` · ${esc(withContact.clientPhone)}` : ""}
        </div>
      </div>

      <div class="modal__section">
        <div class="biz-client-stats">
          <div class="biz-client-stat">
            <div class="biz-client-stat__lbl">💰 Déjà payé</div>
            <div class="biz-client-stat__val biz-client-stat__val--paid">${renderMultiCurrencyTotal(totalPaidByCur)}</div>
          </div>
          <div class="biz-client-stat">
            <div class="biz-client-stat__lbl">⏳ Reste à payer</div>
            <div class="biz-client-stat__val ${overdueCount > 0 ? "biz-client-stat__val--warn" : ""}">${renderMultiCurrencyTotal(totalDueByCur)}${overdueCount > 0 ? `<div class="biz-client-stat__warn">${overdueCount} en retard</div>` : ""}</div>
          </div>
          ${hasMRR ? `
          <div class="biz-client-stat">
            <div class="biz-client-stat__lbl">🔄 MRR</div>
            <div class="biz-client-stat__val biz-client-stat__val--mrr">${renderMultiCurrencyTotal(clientMRRByCur)}<span class="biz-client-stat__unit">/mois</span></div>
          </div>` : ""}
        </div>
      </div>

      ${withContact?.clientAddress ? `
      <div class="modal__section">
        <div class="modal__section-title">Coordonnées</div>
        <div class="biz-client-addr">${esc(withContact.clientAddress).split("\n").map(l => `<div>${l}</div>`).join("")}</div>
      </div>` : ""}

      <div class="modal__section">
        <div class="modal__section-title">
          Factures (${factures.length})
          <button class="btn biz-btn-add" id="biz-add-inv-for-client">+ Nouvelle facture</button>
          <button class="btn biz-btn-add" id="biz-upload-for-client" title="Importer un PDF/image de facture existante (compte dans le dashboard)">📁 Uploader</button>
        </div>
        ${factures.length === 0 ? `
          <div class="today__empty">
            Aucune facture pour ${esc(clientName)}.
            <br><span style="font-size:11px;opacity:.7">
              <b>+ Nouvelle facture</b> → tu génères le PDF brandé Adseen depuis G-Dashboard.<br>
              <b>📁 Uploader</b> → tu importes une facture existante (PDF/image) avec ses données. Elle compte dans le dashboard.
            </span>
          </div>` : `
          <div class="biz-inv-list">
            ${factures.map(inv => invoiceRow(inv)).join("")}
          </div>`}
      </div>

      ${devis.length > 0 ? `
      <div class="modal__section">
        <div class="modal__section-title">
          📋 Devis (${devis.length})
          <span class="biz-inv__hint" style="opacity:.6;font-size:10.5px;font-family:var(--font-mono);text-transform:none">(non comptés en créances tant que non acceptés)</span>
        </div>
        <div class="biz-inv-list">
          ${devis.map(inv => invoiceRow(inv)).join("")}
        </div>
      </div>` : ""}
    `;
    openModal(html);
    bindInvoiceActions();
    // Récupère le dernier set de coords pour pré-remplir les forms
    const last = sorted[0] || {};
    const prefillContact = {
      client: clientName,
      clientContact: last.clientContact || "",
      clientEmail:   last.clientEmail   || "",
      clientPhone:   last.clientPhone   || "",
      clientAddress: last.clientAddress || "",
      currency:      last.currency      || "EUR"
    };
    modalBody().querySelector("#biz-add-inv-for-client")?.addEventListener("click", () => {
      openInvoiceForm(prefillContact);
    });
    modalBody().querySelector("#biz-upload-for-client")?.addEventListener("click", () => {
      openUploadForm({ ...prefillContact, _fromClient: clientName });
    });
  }

  // ------------------------------------------------------------------
  //  Hover interactif sur les segments des charts HUD.
  //  Affiche une tooltip flottante (label + montant + %) qui suit la
  //  souris. Singleton DOM injecté une seule fois dans le body.
  // ------------------------------------------------------------------
  function ensureChartTooltip() {
    let tip = document.getElementById("hud-tooltip");
    if (!tip) {
      tip = document.createElement("div");
      tip.id = "hud-tooltip";
      tip.setAttribute("hidden", "");
      document.body.appendChild(tip);
    }
    return tip;
  }
  function bindChartHover(host) {
    const tip = ensureChartTooltip();
    host.querySelectorAll(".hud-segment").forEach(seg => {
      const svg = seg.closest("svg");
      seg.addEventListener("mouseenter", () => {
        const ctx = seg.dataset.context || "";
        const ctxBadge = ctx ? `<span class="hud-tooltip__ctx">${ctx}</span>` : "";
        tip.innerHTML = `
          <div class="hud-tooltip__head">
            ${ctxBadge}
            <span class="hud-tooltip__label">${seg.dataset.label}</span>
          </div>
          <div class="hud-tooltip__row">
            <span class="hud-tooltip__amount">${seg.dataset.value}</span>
            <span class="hud-tooltip__pct">${seg.dataset.pct}</span>
          </div>`;
        // Tooltip cyan partout — palette unifiée
        tip.classList.remove("hud-tooltip--magenta");
        tip.removeAttribute("hidden");
        if (svg) svg.classList.add("is-hovering");
      });
      seg.addEventListener("mousemove", (e) => {
        // décale légèrement de la souris, et flip vers la gauche si on
        // approche du bord droit pour ne pas sortir du viewport.
        const offX = 14, offY = 18;
        const tipW = tip.offsetWidth || 180;
        const x = e.clientX + tipW + offX + 12 > window.innerWidth
          ? e.clientX - tipW - offX
          : e.clientX + offX;
        tip.style.left = x + "px";
        tip.style.top  = (e.clientY + offY) + "px";
      });
      seg.addEventListener("mouseleave", () => {
        tip.setAttribute("hidden", "");
        if (svg) svg.classList.remove("is-hovering");
      });
    });
  }

  function refreshAll() {
    renderBizStrip();
  }

  // ==================================================================
  //  HERO STRIP — 3 grosses cartes en haut du dashboard
  //  ----------------------------------------------------------------
  //  1) OBJECTIF mensuel — progress vs target
  //  2) AUJOURD'HUI — tâches faites + métriques du jour
  //  3) ABONNEMENTS — MRR + ARR + nb actifs
  //
  //  Conçues pour donner l'info-clé en un coup d'œil, sans avoir à
  //  scroller. Cliquables → ouvrent la vue détaillée correspondante.
  // ==================================================================
  function renderHeroStrip() {
    const host = document.getElementById("hero-strip");
    if (!host) return;
    if (!DATA.adseen_business) { host.innerHTML = ""; return; }

    // ─── Données objectif ───
    const ymCur = curYM();
    const curRev = revenueForMonth(ymCur);
    const tgt = target() || 0;
    const pctTarget = tgt ? Math.min(100, Math.round((curRev / tgt) * 100)) : 0;
    const remaining = Math.max(0, tgt - curRev);

    // ─── Données aujourd'hui ───
    // Les tâches cochées sont stockées sous "gd:task:<taskId>" avec la
    // date du jour comme valeur. On compte celles dont la valeur ===
    // aujourd'hui pour avoir le "done today".
    const todayISOStr = todayISO();
    let doneCount = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("gd:task:") && localStorage.getItem(k) === todayISOStr) {
          doneCount++;
        }
      }
    } catch {}
    // Total des tâches actives (toutes universes, non cochées + cochées)
    const allTasks = [];
    Object.values(DATA.universes || {}).forEach(u => {
      (u.projects || []).forEach(p => (p.tasks || []).forEach(t => allTasks.push(t)));
    });
    const totalActiveTasks = allTasks.length;
    const dayCompletion = totalActiveTasks > 0
      ? Math.round((doneCount / totalActiveTasks) * 100)
      : 0;

    // ─── Données abonnements ───
    const subs = activeSubscriptions();
    const mrr = subscriptionsMRR();
    const arr = subscriptionsARR();

    // ─── Helpers de format ───
    const fmtCompact = (n) => n >= 1000
      ? (Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, "") + "k"
      : Math.round(n);

    host.innerHTML = `
      <div class="hero-strip-grid">

        <!-- ─── HERO 1 : OBJECTIF MENSUEL ─── -->
        <div class="hero-card hero-card--objective" id="hero-card-objective">
          <div class="hero-card__head">
            <span class="hero-card__pip"></span>
            <span class="hero-card__title">Objectif mensuel</span>
            <span class="hero-card__period">${esc(curMonthName())} ${curYear()}</span>
          </div>
          <div class="hero-card__main">
            <div class="hero-card__big">${pctTarget}<span class="hero-card__big-unit">%</span></div>
            <div class="hero-card__progress">
              <div class="hero-card__progress-bar"><div class="hero-card__progress-fill" style="width:${pctTarget}%"></div></div>
              <div class="hero-card__progress-lbl">
                <span class="hero-card__cur">${fmtEur(curRev)}</span>
                <span class="hero-card__sep">/</span>
                <span class="hero-card__tgt">${fmtEur(tgt)}</span>
              </div>
            </div>
          </div>
          <div class="hero-card__foot">
            ${remaining > 0
              ? `<span class="hero-card__foot-lbl">Restant pour atteindre l'objectif</span><span class="hero-card__foot-val">${fmtEur(remaining)}</span>`
              : `<span class="hero-card__foot-lbl">🎯 Objectif atteint</span><span class="hero-card__foot-val hero-card__foot-val--ok">+${fmtEur(curRev - tgt)}</span>`}
          </div>
        </div>

        <!-- ─── HERO 2 : AUJOURD'HUI ─── -->
        <div class="hero-card hero-card--today">
          <div class="hero-card__head">
            <span class="hero-card__pip hero-card__pip--green"></span>
            <span class="hero-card__title">Aujourd'hui</span>
            <span class="hero-card__period">${new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "short" })}</span>
          </div>
          <div class="hero-card__main">
            <div class="hero-card__big hero-card__big--green">${doneCount}<span class="hero-card__big-unit"> ${doneCount > 1 ? "faites" : "faite"}</span></div>
            <div class="hero-card__progress">
              <div class="hero-card__progress-bar hero-card__progress-bar--green"><div class="hero-card__progress-fill hero-card__progress-fill--green" style="width:${dayCompletion}%"></div></div>
              <div class="hero-card__progress-lbl">
                <span class="hero-card__cur">${dayCompletion}%</span>
                <span class="hero-card__sep">·</span>
                <span class="hero-card__tgt">${totalActiveTasks} tâches actives</span>
              </div>
            </div>
          </div>
          <div class="hero-card__foot">
            <span class="hero-card__foot-lbl">Reste à faire</span>
            <span class="hero-card__foot-val">${Math.max(0, totalActiveTasks - doneCount)} tâche${(totalActiveTasks - doneCount) > 1 ? "s" : ""}</span>
          </div>
        </div>

        <!-- ─── HERO 3 : ABONNEMENTS / MRR ─── -->
        <div class="hero-card hero-card--subs">
          <div class="hero-card__head">
            <span class="hero-card__pip hero-card__pip--cyan"></span>
            <span class="hero-card__title">Abonnements · MRR</span>
            <span class="hero-card__period">${subs.length} actif${subs.length > 1 ? "s" : ""}</span>
          </div>
          <div class="hero-card__main">
            <div class="hero-card__big hero-card__big--cyan">${fmtCompact(mrr)}<span class="hero-card__big-unit">€/mois</span></div>
            <div class="hero-card__sublist">
              ${subs.slice(0, 3).map(s => `
                <div class="hero-card__subrow">
                  <span class="hero-card__subrow-name">${esc(s.client)}</span>
                  <span class="hero-card__subrow-amt">${fmtEur(s.amount)}<span class="hero-card__subrow-unit">/m</span></span>
                </div>`).join("")}
              ${subs.length > 3 ? `<div class="hero-card__subrow hero-card__subrow--more">+ ${subs.length - 3} autres</div>` : ""}
              ${subs.length === 0 ? `<div class="hero-card__subrow hero-card__subrow--empty">— aucun abonnement actif —</div>` : ""}
            </div>
          </div>
          <div class="hero-card__foot">
            <span class="hero-card__foot-lbl">ARR projeté</span>
            <span class="hero-card__foot-val hero-card__foot-val--cyan">${fmtEur(arr)}</span>
          </div>
        </div>

      </div>
    `;

    // Clic sur la carte Objectif → ouvre Finance Detail
    document.getElementById("hero-card-objective")?.addEventListener("click", openFinanceModal);
  }

  // Formulaire d'édition de l'objectif mensuel
  function openTargetForm() {
    showForm({
      title: "Modifier l'objectif mensuel",
      subtitle: "Le chiffre d'affaires HT que tu vises chaque mois",
      fields: [
        { key: "amount", label: "Objectif mensuel (€)", type: "number", required: true,
          min: 0, step: "100", placeholder: "18000" }
      ],
      values: { amount: target() },
      onSave: (data) => {
        setTarget(data.amount);
        refreshAll();
      }
    });
  }

  // ==================================================================
  //  MODAL — Finance détail
  // ==================================================================

  function openFinanceModal() {
    const ymCur = curYM();
    const curRev = revenueForMonth(ymCur);
    const prevRev = revenueForMonth(prevYM());
    const n1Rev = revenueForMonth(sameMonthLastYear());
    const ytd = revenueYTD(curYear());
    const ytdN1 = revenueYTD(curYear() - 1);
    const tgt = target();
    const cmp = (a, b) => ({ delta: a - b, pct: b ? ((a - b) / b) * 100 : 0, up: a >= b });
    const vsPrev = cmp(curRev, prevRev);
    const vsN1   = cmp(curRev, n1Rev);
    const vsTgt  = cmp(curRev, tgt);
    const vsYtdN1 = cmp(ytd, ytdN1);
    const hist = revenueLast12Months();
    const maxHist = Math.max(...hist.map(h => h.amount), tgt, 1);

    // Toutes les factures du mois (à plat) — exclut uniquement les devis
    // (qui ne sont pas des créances tant qu'ils ne sont pas acceptés).
    const curInvs = billableInvoices().filter(inv => monthKey(inv.issueDate) === ymCur)
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate));

    // Créances par client
    const recsByClient = {};
    receivables().forEach(inv => {
      (recsByClient[inv.client] = recsByClient[inv.client] || []).push(inv);
    });

    const monthName = new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

    const html = `
      <div class="seo-modal__head">
        <div class="seo-modal__title">Finance — ${esc(monthName)}</div>
        <div class="seo-modal__subtitle">CA réalisé, comparaisons et créances</div>
      </div>

      <div class="modal__section">
        <div class="biz-finance-hero">
          <div>
            <div class="biz-hero__label">Chiffre d'affaires ce mois</div>
            <div class="biz-hero__big">${fmtEur(curRev)}</div>
          </div>
          <div class="biz-hero__target">
            <div class="biz-target__head"><span>Objectif</span><span class="biz-target__pct">${tgt ? Math.min(100, Math.round((curRev/tgt)*100)) : 0}%</span></div>
            <div class="progress__bar"><div class="progress__fill" style="width:${tgt ? Math.min(100, Math.round((curRev/tgt)*100)) : 0}%"></div></div>
            <div class="biz-target__sub">${fmtEur(curRev)} / ${fmtEur(tgt)}</div>
          </div>
        </div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">Comparaisons</div>
        <div class="biz-compare">
          ${cmpRow("vs mois dernier", curRev, prevRev, vsPrev)}
          ${cmpRow("vs même mois N-1", curRev, n1Rev, vsN1)}
          ${cmpRow("YTD " + curYear() + " vs YTD " + (curYear()-1), ytd, ytdN1, vsYtdN1)}
          ${cmpRow("vs objectif mensuel", curRev, tgt, vsTgt)}
        </div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">12 derniers mois</div>
        <div class="biz-bars">${svgBars12(hist, ymCur, tgt, maxHist)}</div>
        <div class="biz-bars__legend">
          <span><span class="biz-bars__legend-dot biz-bars__legend-dot--bar"></span>CA mensuel</span>
          <span><span class="biz-bars__legend-dot biz-bars__legend-dot--target"></span>Objectif (${fmtEur(tgt)})</span>
        </div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">
          🔄 Abonnements actifs (${activeSubscriptions().length}) — MRR ${fmtEur(subscriptionsMRR())}
        </div>
        ${activeSubscriptions().length === 0 ? `<div class="today__empty">Aucun abonnement actif. Pour en créer un : nouvelle facture + coche "🔄 récurrente".</div>` : `
          <div class="biz-subs-modal-list">
            ${activeSubscriptions().map(s => {
              const inst = latestInstanceFor(s);
              const st = invoiceStatus(inst);
              const pillCls = st === "paid" ? "ok" : st === "overdue" ? "err" : "warn";
              const pillLbl = { paid: "Payée", pending: "En attente", overdue: "En retard" }[st];
              return `
                <div class="biz-subs-modal">
                  <div class="biz-subs-modal__head">
                    <div>
                      <div class="biz-subs-modal__client">${esc(s.client)}</div>
                      <div class="biz-subs-modal__desc">${esc(s.description || "—")}</div>
                    </div>
                    <div class="biz-subs-modal__amt">${fmtEur(s.amount)}<span class="biz-subs-row__amt-unit">/mois</span></div>
                  </div>
                  <div class="biz-subs-modal__meta">
                    <span>Depuis ${fmtDate(s.issueDate)}</span>
                    <span>·</span>
                    <span>Dernière facture : ${fmtDate(inst.issueDate)}</span>
                    <span class="seo-pill seo-pill--${pillCls}"><span class="seo-pill__dot"></span>${pillLbl}</span>
                  </div>
                </div>`;
            }).join("")}
            <div class="biz-subs-modal-foot">
              <span>Total mensuel récurrent</span>
              <span class="biz-subs-modal-foot__mrr">${fmtEur(subscriptionsMRR())}</span>
              <span class="biz-subs-modal-foot__arr">soit ${fmtEur(subscriptionsARR())} / an projeté</span>
            </div>
          </div>
        `}
      </div>

      <div class="modal__section">
        <div class="modal__section-title">
          Factures de ${esc(monthName)} (${curInvs.length})
          <button class="btn biz-btn-add" id="biz-add-invoice">+ Nouvelle facture</button>
        </div>
        ${curInvs.length === 0 ? `<div class="today__empty">Aucune facture ce mois.</div>` : `
          <div class="biz-inv-list">
            ${curInvs.map(inv => invoiceRow(inv)).join("")}
          </div>
        `}
      </div>

      <div class="modal__section">
        <div class="modal__section-title">Créances en cours par client (${fmtEur(receivablesTotal())})</div>
        ${Object.keys(recsByClient).length === 0 ? `<div class="today__empty">Tout est encaissé. ✨</div>` : `
          <div class="biz-rec-list">
            ${Object.entries(recsByClient).map(([client, invs]) => {
              const total = invs.reduce((s, i) => s + i.amount, 0);
              const overdue = invs.some(i => invoiceStatus(i) === "overdue");
              return `
                <div class="biz-rec ${overdue ? "is-overdue" : ""}">
                  <div class="biz-rec__head">
                    <div class="biz-rec__client">${esc(client)}</div>
                    <div class="biz-rec__total">${fmtEur(total)}</div>
                  </div>
                  <div class="biz-rec__lines">
                    ${invs.map(inv => `
                      <div class="biz-rec__line" data-rec-inv="${inv.id}">
                        <span class="biz-rec__line-desc">${esc(inv.description || "Facture " + inv.id)}</span>
                        <span class="seo-row-sub">échéance ${fmtDate(inv.dueDate)}</span>
                        <span class="biz-rec__amt ${invoiceStatus(inv) === "overdue" ? "danger" : ""}">${fmtMoney(getInvoiceTTC(inv), inv.currency || "EUR")}</span>
                        <span class="biz-rec__actions">
                          <button class="biz-action-btn biz-action-btn--paid" data-paid-inv="${inv.id}" title="Marquer payée (aujourd'hui)">✓</button>
                          <button class="biz-action-btn biz-action-btn--pdf" data-pdf-inv="${inv.id}" title="Générer le PDF">📄</button>
                          <button class="biz-action-btn" data-edit-inv="${inv.id}" title="Éditer">✎</button>
                          <button class="biz-action-btn biz-action-btn--del" data-del-inv="${inv.id}" title="Supprimer">×</button>
                        </span>
                      </div>`).join("")}
                  </div>
                </div>`;
            }).join("")}
          </div>
        `}
      </div>
    `;
    openModal(html);
    bindInvoiceActions();
  }

  function invoiceRow(inv) {
    const st = invoiceStatus(inv);
    const stLbl = { paid: "Payée", partial: "Partielle", pending: "En attente", overdue: "En retard" }[st];
    const stPill = { paid: "ok", partial: "info", pending: "warn", overdue: "err" }[st];
    const recurringBadge = inv.recurring === "monthly"
      ? `<span class="biz-inv__recurring" title="Facture mensuelle récurrente">🔄</span>`
      : "";
    // Badge type de document (uniquement pour les imports)
    const docTypeIcon = { invoice: "📄", quote: "📋", receipt: "🧾" }[inv.documentType] || "";
    const docTypeBadge = inv._imported
      ? `<span class="biz-inv__doctype" title="${inv.documentType === "quote" ? "Devis" : inv.documentType === "receipt" ? "Reçu" : "Facture"} importé">${docTypeIcon}</span>`
      : "";
    // Drapeau de la société émettrice (uniquement si plusieurs sociétés)
    const companies = getAllCompanies();
    const companyBadge = companies.length > 1 && getInvoiceCompany(inv).flag
      ? `<span class="biz-inv__company" title="Facturé depuis ${esc(getInvoiceCompany(inv).label || getInvoiceCompany(inv).name || "")}">${getInvoiceCompany(inv).flag}</span>`
      : "";
    const attachmentBadge = inv.attachment
      ? `<span class="biz-inv__attach" title="${esc(inv.attachment.name)} (${Math.round(inv.attachment.size/1024)} Ko) — clic 📎 pour ouvrir">📎</span>`
      : "";
    const paid = getPaidAmount(inv);
    const due = getOutstanding(inv);
    const cur = inv.currency || "EUR";
    const vat = getInvoiceVAT(inv);
    const ttc = getInvoiceTTC(inv);
    // Badge TVA si applicable (TVA > 0)
    const vatBadge = vat > 0
      ? `<span class="biz-inv__vat" title="TVA ${vat}% incluse — TTC ${fmtMoney(ttc, cur)}">+TVA ${vat}%</span>`
      : "";
    // Affichage du montant : si partiel, on montre "reçu / total TTC"
    const amountDisplay = st === "partial"
      ? `<span class="biz-inv__amount-paid">${fmtMoney(paid, cur)}</span><span class="biz-inv__amount-sep"> / </span>${fmtMoney(ttc, cur)}${vatBadge}`
      : `${fmtMoney(ttc, cur)}${vatBadge}`;
    return `
      <div class="biz-inv biz-inv--${st}" data-inv="${inv.id}">
        <div class="biz-inv__client">${companyBadge}${docTypeBadge}${recurringBadge}${esc(inv.client)}${attachmentBadge}</div>
        <div class="biz-inv__desc">${esc(inv.description || "—")}</div>
        <div class="biz-inv__amount">${amountDisplay}</div>
        <div class="biz-inv__status">
          <span class="seo-pill seo-pill--${stPill}">
            <span class="seo-pill__dot"></span>${stLbl}
          </span>
        </div>
        <div class="biz-inv__dates">
          Émise ${fmtDate(inv.issueDate)} · Échéance ${fmtDate(inv.dueDate)}
          ${st === "partial" ? ` · <span class="biz-inv__due-rem">Reste ${fmtMoney(due, cur)}</span>` : ""}
          ${inv.paidDate && st === "paid" ? ` · Payée ${fmtDate(inv.paidDate)}` : ""}
        </div>
        <div class="biz-inv__actions">
          ${st !== "paid" ? `<button class="biz-action-btn biz-action-btn--pay" data-pay-inv="${inv.id}" title="Enregistrer un paiement partiel">💰</button>` : ""}
          ${inv.attachment
            ? `<button class="biz-action-btn biz-action-btn--attach" data-view-attach="${inv.id}" title="Ouvrir le fichier attaché">📎</button>`
            : `<button class="biz-action-btn biz-action-btn--pdf" data-pdf-inv="${inv.id}" title="Générer le PDF">📄</button>`}
          <button class="biz-action-btn" data-edit-inv="${inv.id}" title="Éditer">✎</button>
          <button class="biz-action-btn biz-action-btn--del" data-del-inv="${inv.id}" title="Supprimer">×</button>
        </div>
      </div>`;
  }

  // Ouvre le fichier attaché (PDF/image) dans une overlay iframe
  function openAttachment(invoiceId) {
    const inv = getInvoices().find(i => i.id === invoiceId);
    if (!inv || !inv.attachment) return;
    const att = inv.attachment;
    // Reconstitue un Blob depuis le base64 → URL
    const binary = atob(att.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: att.type });
    const url = URL.createObjectURL(blob);

    // Affiche dans la même overlay que celle des PDFs générés
    const old = document.getElementById("invoice-overlay");
    if (old) old.remove();
    const overlay = document.createElement("div");
    overlay.id = "invoice-overlay";
    overlay.innerHTML = `
      <div class="invoice-overlay__toolbar">
        <span class="invoice-overlay__title">📎 ${esc(att.name)} — ${esc(inv.client || "")}</span>
        <div class="invoice-overlay__actions">
          <a class="invoice-overlay__btn invoice-overlay__btn--primary" id="att-download" href="${url}" download="${esc(att.name)}">
            💾 Télécharger une copie
          </a>
          <button class="invoice-overlay__btn" id="att-close">× Fermer</button>
        </div>
      </div>
      <iframe class="invoice-overlay__frame" id="att-frame" src="${url}"></iframe>
    `;
    document.body.appendChild(overlay);
    document.getElementById("att-close").addEventListener("click", () => {
      URL.revokeObjectURL(url);
      overlay.remove();
    });
    // Si on est dans WKWebView, le <a download> ne marchera pas non plus.
    // On utilise le bridge Swift si dispo.
    document.getElementById("att-download").addEventListener("click", (e) => {
      const hasNativeBridge = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.savePdf);
      if (hasNativeBridge) {
        e.preventDefault();
        window.webkit.messageHandlers.savePdf.postMessage({
          filename: att.name,
          base64: att.base64
        });
      }
      // Sinon : le <a download> natif fait le boulot
    });
  }

  // Formulaire pour enregistrer un paiement partiel (acompte / versement)
  function openPaymentForm(invoiceId) {
    const inv = getInvoices().find(i => i.id === invoiceId);
    if (!inv) return;
    const due = getOutstanding(inv);
    const alreadyPaid = getPaidAmount(inv);
    const paymentHist = getPayments(inv);

    // Capture le contexte AVANT que showForm remplace le contenu de la modal
    const mb = modalBody();
    const wasOnClient = !!mb?.querySelector(".biz-client-stats");
    const returnTo = wasOnClient ? () => openClientDetail(inv.client) : openFinanceModal;

    showForm({
      title: `Paiement reçu — ${inv.client}`,
      subtitle: `Facture ${esc(inv.description || inv.id)} · Total TTC ${fmtMoney(getInvoiceTTC(inv), inv.currency || "EUR")} · Déjà reçu ${fmtMoney(alreadyPaid, inv.currency || "EUR")} · Reste à régler ${fmtMoney(due, inv.currency || "EUR")}`,
      fields: [
        { key: "amount", label: "Montant reçu (€)", type: "number", required: true,
          min: 0.01, step: "0.01", placeholder: String(due) },
        { key: "date", label: "Date du paiement", type: "date", required: true },
        { key: "note", label: "Note (facultatif)", type: "text", placeholder: "ex: Acompte / Virement / Chèque…" }
      ],
      values: { date: todayISO(), amount: due },
      onSave: (data) => {
        addInvoicePayment(invoiceId, data.amount, data.date, data.note);
        refreshAll();
        returnTo();
      },
      onCancel: returnTo,
      extraSection: paymentHist.length ? `
        <div class="modal__section">
          <div class="modal__section-title">Historique des paiements (${paymentHist.length})</div>
          <div class="biz-payment-hist">
            ${paymentHist.map((p, i) => `
              <div class="biz-payment-hist__row">
                <span class="biz-payment-hist__date">${fmtDate(p.date)}</span>
                <span class="biz-payment-hist__amount">${fmtEur(p.amount)}</span>
                <span class="biz-payment-hist__note">${esc(p.note || "")}</span>
                <button type="button" class="biz-payment-hist__del" data-del-payment="${i}" title="Supprimer ce paiement">🗑️</button>
              </div>`).join("")}
          </div>
        </div>` : ""
    });

    // Wire les boutons 🗑️ de l'historique. Confirmation 2-clics.
    document.querySelectorAll("[data-del-payment]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (btn.dataset.confirm === "1") {
          removePaymentAt(invoiceId, Number(btn.dataset.delPayment));
          refreshAll();
          openPaymentForm(invoiceId);
        } else {
          btn.dataset.confirm = "1";
          btn.textContent = "Sûr ?";
          btn.classList.add("is-confirm");
          setTimeout(() => {
            if (btn.isConnected) {
              btn.dataset.confirm = "0";
              btn.textContent = "🗑️";
              btn.classList.remove("is-confirm");
            }
          }, 3000);
        }
      });
    });
  }

  function bindInvoiceActions() {
    const mb = modalBody();
    // Détecte quelle modal est actuellement ouverte (Finance globale vs Détail
    // client) pour rouvrir la BONNE après une action (suppression, marquer
    // payée, etc.). La modal client a la classe biz-client-stats.
    const isClientDetailOpen = !!mb.querySelector(".biz-client-stats");
    const clientName = isClientDetailOpen
      ? mb.querySelector(".seo-modal__title")?.textContent.trim() || null
      : null;
    const reopen = isClientDetailOpen && clientName
      ? () => openClientDetail(clientName)
      : openFinanceModal;

    mb.querySelector("#biz-add-invoice")?.addEventListener("click", () => openInvoiceForm());
    mb.querySelector("#biz-upload-invoice")?.addEventListener("click", () => openUploadForm());
    // Bouton 📎 : ouvre le fichier attaché
    mb.querySelectorAll("[data-view-attach]").forEach(b => b.addEventListener("click", (e) => {
      e.stopPropagation();
      openAttachment(b.dataset.viewAttach);
    }));
    // Bouton ✓ : marque la facture comme payée aujourd'hui (avec confirmation
    // 2-clics comme le bouton suppression — évite les paiements fantômes).
    mb.querySelectorAll("[data-paid-inv]").forEach(b => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (b.dataset.confirm === "1") {
          markInvoicePaid(b.dataset.paidInv);
          refreshAll();
          reopen();
        } else {
          b.dataset.confirm = "1";
          b.textContent = "Aujourd'hui ?";
          b.classList.add("is-confirm");
          setTimeout(() => {
            if (b.isConnected) { b.dataset.confirm = "0"; b.textContent = "✓"; b.classList.remove("is-confirm"); }
          }, 3000);
        }
      });
    });
    // Bouton 💰 : enregistre un paiement (partiel ou solde)
    mb.querySelectorAll("[data-pay-inv]").forEach(b => b.addEventListener("click", (e) => {
      e.stopPropagation();
      openPaymentForm(b.dataset.payInv);
    }));
    // Bouton 📄 : génère le PDF de la facture (ouvre nouvelle fenêtre + print dialog)
    mb.querySelectorAll("[data-pdf-inv]").forEach(b => b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (window.InvoicePDF) window.InvoicePDF.generate(b.dataset.pdfInv);
    }));
    mb.querySelectorAll("[data-edit-inv]").forEach(b => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const inv = getInvoices().find(i => i.id === b.dataset.editInv);
      if (!inv) return;
      // Imports : on rouvre dans le form d'upload (avec champ "déjà payé")
      // Factures créées dans l'app : form standard
      if (inv._imported) {
        // Reconstitue `paidAmount` + `paidDate` pour le pré-remplissage
        const paid = getPaidAmount(inv);
        const firstPay = getPayments(inv)[0];
        openUploadForm({
          ...inv,
          paidAmount: paid > 0 ? paid : null,
          paidDate:   firstPay?.date || null
        });
      } else {
        openInvoiceForm(inv);
      }
    }));
    mb.querySelectorAll("[data-del-inv]").forEach(b => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (b.dataset.confirm === "1") {
          deleteInvoice(b.dataset.delInv);
          refreshAll();
          reopen();
        } else {
          b.dataset.confirm = "1";
          b.textContent = "Confirmer ?";
          b.classList.add("is-confirm");
          setTimeout(() => {
            if (b.isConnected) { b.dataset.confirm = "0"; b.textContent = "×"; b.classList.remove("is-confirm"); }
          }, 3000);
        }
      });
    });
  }

  function cmpRow(label, a, b, c) {
    if (!b) {
      return `<div class="biz-cmp">
        <div class="biz-cmp__label">${esc(label)}</div>
        <div class="biz-cmp__val">${fmtEur(a)}</div>
        <div class="biz-cmp__delta">—</div>
      </div>`;
    }
    const arrow = c.up ? "▲" : "▼";
    return `<div class="biz-cmp">
      <div class="biz-cmp__label">${esc(label)}</div>
      <div class="biz-cmp__val">${fmtEur(a)} <span class="biz-cmp__ref">(réf : ${fmtEur(b)})</span></div>
      <div class="biz-cmp__delta ${c.up ? "up" : "down"}">${arrow} ${c.delta >= 0 ? "+" : ""}${fmtEur(c.delta)} <span class="biz-cmp__pct">${fmtPct(c.pct)}</span></div>
    </div>`;
  }

  // ==================================================================
  //  MODAL — Pipeline (kanban)
  // ==================================================================

  function openPipelineModal() {
    const byStage = leadsByStage();
    const stats = {
      total: getLeads().length,
      active: activeLeads().length,
      pipeValue: pipeValue(),
      conv: conversionRate()
    };

    const html = `
      <div class="seo-modal__head">
        <div class="seo-modal__title">Pipeline</div>
        <div class="seo-modal__subtitle">${stats.active} lead${stats.active > 1 ? "s" : ""} actif${stats.active > 1 ? "s" : ""} · Valeur du pipe ${fmtEur(stats.pipeValue)}${stats.conv != null ? ` · Taux conversion ${stats.conv.toFixed(0)}%` : ""}</div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">
          Kanban
          <button class="btn biz-btn-add" id="biz-add-lead">+ Nouveau lead</button>
        </div>
        <div class="biz-kanban">
          ${STAGES.map(s => {
            const cards = byStage[s.key] || [];
            const value = cards.reduce((acc, l) => acc + (l.value || 0), 0);
            return `
              <div class="biz-kan-col biz-kan-col--${s.key}">
                <div class="biz-kan-col__head" style="--c:${s.color}">
                  <span class="biz-kan-col__dot"></span>
                  <span class="biz-kan-col__title">${s.label}</span>
                  <span class="biz-kan-col__count">${cards.length}</span>
                </div>
                <div class="biz-kan-col__val">${fmtEur(value)}</div>
                <div class="biz-kan-col__list">
                  ${cards.length === 0 ? `<div class="biz-kan-empty">—</div>` : cards.map(l => leadCard(l)).join("")}
                </div>
              </div>`;
          }).join("")}
        </div>
      </div>
    `;
    openModal(html);
    modalBody().querySelector("#biz-add-lead")?.addEventListener("click", () => openLeadForm());
    modalBody().querySelectorAll(".biz-card").forEach(card => {
      card.addEventListener("click", () => openLeadDetail(card.dataset.lead));
    });
  }

  function leadCard(l) {
    const overdue = l.nextDueDate && l.nextDueDate < todayISO();
    const today = l.nextDueDate === todayISO();
    return `
      <div class="biz-card" data-lead="${l.id}" draggable="true">
        <div class="biz-card__head">
          <div class="biz-card__name">${esc(l.name)}</div>
          <div class="biz-card__value">${fmtEur(l.value)}</div>
        </div>
        ${l.contact ? `<div class="biz-card__contact">${esc(l.contact)}</div>` : ""}
        ${l.source ? `<div class="biz-card__source">${esc(l.source)}</div>` : ""}
        ${l.nextAction ? `
          <div class="biz-card__next ${overdue ? "is-overdue" : ""} ${today ? "is-today" : ""}">
            ${esc(l.nextAction)}
            ${l.nextDueDate ? `<span class="biz-card__due">${fmtDate(l.nextDueDate)}</span>` : ""}
          </div>` : ""}
      </div>`;
  }

  // ------------------------------------------------------------------
  //  Drag & drop des cartes lead entre colonnes du Kanban inline.
  //  Branche les listeners sur les cartes et colonnes — appelée après
  //  chaque rendu (refreshAll → renderBizStrip).
  // ------------------------------------------------------------------
  function bindKanbanDnD(host) {
    let draggedId = null;

    host.querySelectorAll(".biz-kanban--inline .biz-card").forEach(card => {
      card.addEventListener("dragstart", (e) => {
        draggedId = card.dataset.lead;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", draggedId);
        card.classList.add("is-dragging");
      });
      card.addEventListener("dragend", () => {
        card.classList.remove("is-dragging");
        host.querySelectorAll(".biz-kan-col.is-drop-target")
          .forEach(c => c.classList.remove("is-drop-target"));
        draggedId = null;
      });
    });

    host.querySelectorAll(".biz-kanban--inline .biz-kan-col").forEach(col => {
      col.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        col.classList.add("is-drop-target");
      });
      col.addEventListener("dragleave", (e) => {
        // Ne retire le highlight que si on quitte VRAIMENT la colonne
        if (!col.contains(e.relatedTarget)) col.classList.remove("is-drop-target");
      });
      col.addEventListener("drop", (e) => {
        e.preventDefault();
        col.classList.remove("is-drop-target");
        const id = draggedId || e.dataTransfer.getData("text/plain");
        if (!id) return;
        // Trouve le stage cible (classe biz-kan-col--{key})
        const stageKey = (col.className.match(/biz-kan-col--(\w+)/) || [])[1];
        if (!stageKey) return;
        const lead = getLeads().find(x => x.id === id);
        if (!lead || lead.stage === stageKey) return;
        saveLead({ ...lead, stage: stageKey }, false);
        refreshAll();
      });
    });
  }

  function openLeadDetail(id) {
    const l = getLeads().find(x => x.id === id);
    if (!l) return;
    const stageIdx = STAGES.findIndex(s => s.key === l.stage);
    const prevStage = stageIdx > 0 ? STAGES[stageIdx - 1] : null;
    const nextStage = stageIdx >= 0 && stageIdx < STAGES.length - 1 ? STAGES[stageIdx + 1] : null;

    const html = `
      <div class="seo-modal__head">
        <div class="seo-modal__title">${esc(l.name)}</div>
        <div class="seo-modal__subtitle">${esc(l.contact || "")} ${l.email ? `· <a href="mailto:${esc(l.email)}" class="seo-link">${esc(l.email)}</a>` : ""}</div>
      </div>

      <div class="modal__section">
        <div class="biz-lead-grid">
          <div class="biz-lead-stat"><div class="biz-lead-stat__lbl">Stage</div><div class="biz-lead-stat__val">${STAGES.find(s=>s.key===l.stage)?.label || l.stage}</div></div>
          <div class="biz-lead-stat"><div class="biz-lead-stat__lbl">Valeur</div><div class="biz-lead-stat__val">${fmtEur(l.value)}</div></div>
          <div class="biz-lead-stat"><div class="biz-lead-stat__lbl">Source</div><div class="biz-lead-stat__val">${esc(l.source || "—")}</div></div>
          <div class="biz-lead-stat"><div class="biz-lead-stat__lbl">Créé le</div><div class="biz-lead-stat__val">${fmtDateFull(l.createdAt)}</div></div>
          <div class="biz-lead-stat"><div class="biz-lead-stat__lbl">Dernier contact</div><div class="biz-lead-stat__val">${fmtDateFull(l.lastContact)}</div></div>
          <div class="biz-lead-stat"><div class="biz-lead-stat__lbl">Prochaine échéance</div><div class="biz-lead-stat__val">${fmtDateFull(l.nextDueDate)}</div></div>
        </div>
      </div>

      ${l.nextAction ? `
        <div class="modal__section">
          <div class="modal__section-title">Prochaine action</div>
          <div class="biz-lead-action">${esc(l.nextAction)}</div>
        </div>` : ""}

      ${l.notes ? `
        <div class="modal__section">
          <div class="modal__section-title">Notes</div>
          <div class="biz-lead-notes">${esc(l.notes)}</div>
        </div>` : ""}

      <div class="modal__section">
        <div class="modal__section-title">Faire avancer le lead</div>
        <div class="biz-lead-actions">
          ${prevStage ? `<button class="btn" data-stage="${prevStage.key}">← ${prevStage.label}</button>` : ""}
          ${nextStage ? `<button class="btn biz-btn-primary" data-stage="${nextStage.key}">${nextStage.label} →</button>` : ""}
          ${l.stage !== "won" ? `<button class="btn biz-btn-won" data-stage="won">Marquer gagné ✓</button>` : ""}
          ${l.stage !== "lost" ? `<button class="btn biz-btn-lost" data-stage="lost">Marquer perdu</button>` : ""}
        </div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">Gestion</div>
        <div class="biz-lead-actions">
          <button class="btn" id="biz-edit-lead">✎ Éditer le lead</button>
          <button class="btn biz-btn-lost" id="biz-del-lead">× Supprimer</button>
          <button class="btn" id="biz-back-pipeline">← Retour au pipeline</button>
        </div>
      </div>
    `;
    openModal(html);

    modalBody().querySelectorAll("[data-stage]").forEach(btn => {
      btn.addEventListener("click", () => {
        const newStage = btn.dataset.stage;
        l.stage = newStage;
        // Persist via saveLead (gère les bons casiers selon ref vs user)
        saveLead({ ...l }, false);
        refreshAll();
        openLeadDetail(l.id);
      });
    });
    document.getElementById("biz-back-pipeline")?.addEventListener("click", openPipelineModal);
    document.getElementById("biz-edit-lead")?.addEventListener("click", () => openLeadForm(l));
    document.getElementById("biz-del-lead")?.addEventListener("click", () => {
      const btn = document.getElementById("biz-del-lead");
      if (btn.dataset.confirm === "1") {
        deleteLead(l.id);
        refreshAll();
        openPipelineModal();
      } else {
        btn.dataset.confirm = "1";
        btn.textContent = "× Confirmer la suppression ?";
        setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = "0"; btn.textContent = "× Supprimer"; } }, 3000);
      }
    });
  }

  // ==================================================================
  //  MODAL — Formulaires CRUD (Invoice / Lead)
  // ==================================================================

  function renderField(f, value) {
    const v = value ?? "";
    const id = `f-${f.key}`;
    if (f.type === "checkbox") {
      const checked = !!value;
      return `<label class="biz-field biz-field--check ${f.full ? "biz-field--full" : ""}">
        <input id="${id}" name="${f.key}" type="checkbox" value="${esc(f.checkedValue || "1")}" ${checked ? "checked" : ""}>
        <span class="biz-field__lbl">${esc(f.label)}</span>
        ${f.hint ? `<span class="biz-field__hint">${esc(f.hint)}</span>` : ""}
      </label>`;
    }
    if (f.type === "textarea") {
      return `<label class="biz-field biz-field--full">
        <span class="biz-field__lbl">${esc(f.label)}${f.required ? " *" : ""}</span>
        <textarea id="${id}" name="${f.key}" rows="3" ${f.required ? "required" : ""} placeholder="${esc(f.placeholder || "")}">${esc(v)}</textarea>
      </label>`;
    }
    if (f.type === "select") {
      return `<label class="biz-field">
        <span class="biz-field__lbl">${esc(f.label)}${f.required ? " *" : ""}</span>
        <select id="${id}" name="${f.key}" ${f.required ? "required" : ""}>
          ${f.options.map(o => `<option value="${esc(o.value)}" ${o.value === v ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
        </select>
      </label>`;
    }
    // Champ FILE (upload PDF/image) — stocké en base64
    // IMPORTANT : le wrapper est un <div>, pas un <label> — sinon le label
    // parent intercepte le clic et le <label for> interne ne déclenche
    // jamais le file picker (WKWebView et certains navigateurs).
    if (f.type === "file") {
      const existing = value && value.name ? value : null;
      return `<div class="biz-field biz-field--file ${f.full ? "biz-field--full" : ""}">
        <span class="biz-field__lbl">${esc(f.label)}${f.required ? " *" : ""}</span>
        <div class="biz-field__file-wrap">
          <input id="${id}" name="${f.key}" type="file"
                 ${f.required && !existing ? "required" : ""}
                 ${f.accept ? `accept="${esc(f.accept)}"` : ""}
                 class="biz-field__file-input">
          <label for="${id}" class="biz-field__file-btn">
            📎 <span class="biz-field__file-btn-lbl">${existing ? "Remplacer le fichier" : "Choisir un fichier"}</span>
          </label>
          ${existing ? `
            <div class="biz-field__file-current">
              <span class="biz-field__file-icon">📄</span>
              <span class="biz-field__file-name">${esc(existing.name)}</span>
              <span class="biz-field__file-size">${(existing.size / 1024).toFixed(0)} Ko</span>
              <input type="hidden" name="${f.key}__keep" value="1">
            </div>` : ""}
          <span class="biz-field__file-status" id="${id}-status"></span>
        </div>
        ${f.hint ? `<span class="biz-field__hint">${esc(f.hint)}</span>` : ""}
      </div>`;
    }
    // Champ DATE en format français JJ/MM/AAAA (uniforme, pas dépendant de la région macOS)
    if (f.type === "date") {
      return `<label class="biz-field">
        <span class="biz-field__lbl">${esc(f.label)}${f.required ? " *" : ""}</span>
        <input id="${id}" name="${f.key}" type="text" ${f.required ? "required" : ""}
               value="${esc(isoToFR(v))}"
               placeholder="JJ/MM/AAAA  (ex: 25/05/2026)"
               inputmode="numeric"
               pattern="\\d{1,2}[\\/\\-\\.\\s]\\d{1,2}[\\/\\-\\.\\s]\\d{2,4}"
               data-date-fr="1">
      </label>`;
    }
    return `<label class="biz-field">
      <span class="biz-field__lbl">${esc(f.label)}${f.required ? " *" : ""}</span>
      <input id="${id}" name="${f.key}" type="${f.type || "text"}" ${f.required ? "required" : ""}
             value="${esc(v)}" ${f.step ? `step="${f.step}"` : ""} ${f.min != null ? `min="${f.min}"` : ""}
             ${f.list ? `list="${esc(f.list)}"` : ""}
             ${f.autocomplete === false ? `autocomplete="off"` : ""}
             placeholder="${esc(f.placeholder || "")}">
    </label>`;
  }

  // Renvoie la liste alphabétique de tous les noms clients connus
  // (factures + leads, dédupliqués). Utilisée pour l'autosuggest.
  function getKnownClients() {
    const set = new Set();
    getInvoices().forEach(i => { if (i.client) set.add(i.client); });
    getLeads().forEach(l => { if (l.name) set.add(l.name); });
    return [...set].sort((a, b) => a.localeCompare(b, "fr"));
  }

  // ------------------------------------------------------------------
  //  Lit un File en base64 + métadonnées (nom, type MIME, taille).
  //  Structure stockée dans inv.attachment : {name, type, size, base64}.
  // ------------------------------------------------------------------
  function fileToBase64Meta(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        const idx = dataUrl.indexOf(",");
        resolve({
          name: file.name,
          type: file.type || "application/octet-stream",
          size: file.size,
          base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl
        });
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  function showForm({ title, subtitle, fields, values, datalists, onSave, onCancel, extraSection }) {
    const dlHtml = (datalists || []).map(dl => `
      <datalist id="${esc(dl.id)}">
        ${dl.options.map(o => `<option value="${esc(o)}">`).join("")}
      </datalist>
    `).join("");

    const html = `
      <div class="seo-modal__head">
        <div class="seo-modal__title">${esc(title)}</div>
        ${subtitle ? `<div class="seo-modal__subtitle">${esc(subtitle)}</div>` : ""}
      </div>
      <form class="biz-form" id="biz-form">
        ${fields.map(f => renderField(f, values?.[f.key])).join("")}
        ${dlHtml}
        <div class="biz-form__actions">
          <button type="submit" class="btn biz-btn-primary">Enregistrer</button>
          <button type="button" class="btn" id="biz-form-cancel">Annuler</button>
        </div>
      </form>
      ${extraSection || ""}
    `;
    openModal(html);

    // Feedback live sur les inputs file : nom + taille à côté du bouton dès sélection
    document.querySelectorAll(".biz-field__file-input").forEach(input => {
      input.addEventListener("change", () => {
        const file = input.files?.[0];
        const status = document.getElementById(input.id + "-status");
        if (file && status) {
          const sizeKb = Math.round(file.size / 1024);
          const sizeLabel = sizeKb > 1024 ? `${(sizeKb/1024).toFixed(1)} Mo` : `${sizeKb} Ko`;
          status.innerHTML = `<span style="color:#7dd3fc">📄 ${esc(file.name)}</span> <span style="color:var(--ink-faint)">· ${sizeLabel}</span>`;
        } else if (status) {
          status.textContent = "";
        }
      });
    });
    // Fallback : bind explicite du clic sur le bouton "Choisir un fichier"
    // (au cas où le <label for> ne se propage pas — observé dans certains
    // contextes WKWebView avec input display:none).
    document.querySelectorAll(".biz-field__file-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        const id = btn.getAttribute("for");
        const input = id && document.getElementById(id);
        if (input && input.type === "file") {
          e.preventDefault();
          input.click();
        }
      });
    });
    // Permettre aussi de cliquer n'importe où dans la zone du file wrap
    document.querySelectorAll(".biz-field__file-wrap").forEach(wrap => {
      wrap.addEventListener("click", (e) => {
        // Si on a déjà cliqué le bouton OU le status, l'event s'occupe lui-même
        if (e.target.closest(".biz-field__file-btn") ||
            e.target.closest(".biz-field__file-current")) return;
        const input = wrap.querySelector(".biz-field__file-input");
        if (input) input.click();
      });
    });

    document.getElementById("biz-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const formEl = e.target;
      const fd = new FormData(formEl);
      const out = {};
      let dateError = null;
      const filePromises = [];
      fields.forEach(f => {
        let v = fd.get(f.key);
        if (f.type === "file") {
          // Si un nouveau fichier est uploadé → lire en base64
          const fileInput = formEl.querySelector(`input[name="${f.key}"][type="file"]`);
          const file = fileInput?.files?.[0];
          if (file) {
            // Garde-fou taille : warn si > 2 Mo (le localStorage est limité)
            if (file.size > 2 * 1024 * 1024) {
              const ok = confirm(
                `Le fichier "${file.name}" fait ${(file.size/1024/1024).toFixed(1)} Mo.\n\n` +
                `Le localStorage a une limite (~5-10 Mo total). Continuer quand même ?`
              );
              if (!ok) { out[f.key] = "__cancel__"; return; }
            }
            filePromises.push(
              fileToBase64Meta(file).then(meta => { out[f.key] = meta; })
            );
            return;
          }
          // Sinon : garde l'existant si "__keep" est posté, sinon null
          const keep = fd.get(f.key + "__keep");
          out[f.key] = keep ? (values?.[f.key] || null) : (values?.[f.key] || null);
          return;
        }
        if (v === "") v = null;
        if (f.type === "number" && v != null) v = Number(v);
        if (f.type === "date" && v != null) {
          const iso = frToISO(v);
          if (!iso) { dateError = f.label; return; }
          v = iso;
        }
        if (f.type === "checkbox" && v == null) v = null;
        out[f.key] = v;
      });
      if (out.attachment === "__cancel__") return; // user a refusé le gros fichier
      if (dateError) {
        alert(`Format de date invalide pour "${dateError}". Utilise JJ/MM/AAAA.`);
        return;
      }
      // Attend la lecture des fichiers avant de save
      try {
        if (filePromises.length) await Promise.all(filePromises);
        onSave(out);
      } catch (err) {
        alert("Erreur lecture du fichier : " + (err?.message || err));
      }
    });
    document.getElementById("biz-form-cancel").addEventListener("click", () => {
      if (onCancel) onCancel(); else openFinanceModal();
    });
  }

  function openInvoiceForm(existing) {
    // "Nouvelle facture" si pas d'`id` (un objet sans id = préremplissage,
    // pas une édition d'enregistrement existant).
    const isNew = !existing || !existing.id;
    const knownClients = getKnownClients();

    // Valeurs par défaut intelligentes pour une nouvelle facture
    const p2 = n => String(n).padStart(2, "0");
    const today = todayISO();
    const dueIn30 = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 30);
      return `${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`;
    })();
    const initialValues = isNew
      ? { issueDate: today, dueDate: dueIn30, billedFromId: getDefaultCompanyId(), ...(existing || {}) }
      : existing;

    showForm({
      title: isNew ? "Nouvelle facture" : "Éditer la facture",
      subtitle: isNew ? "Les dates sont auto-suggérées selon le client choisi" : `ID : ${existing.id}`,
      fields: [
        // Société émettrice — uniquement si plusieurs sociétés sont configurées
        ...(getAllCompanies().length > 1 ? [{
          key: "billedFromId", label: "Société émettrice", type: "select", required: true,
          options: getAllCompanies().map(c => ({
            value: c.id,
            label: `${c.flag || ""} ${c.label || c.name}`.trim()
          }))
        }] : []),
        { key: "client",        label: "Client (raison sociale)",   type: "text",  required: true,  list: "known-clients", placeholder: "Tape pour suggérer (ex: Sol Secur)" },
        { key: "clientContact", label: "Contact (personne)",        type: "text",  placeholder: "ex: Dr. Sarah Lambert" },
        { key: "clientEmail",   label: "Email client",              type: "email", placeholder: "ex: contact@..." },
        { key: "clientPhone",   label: "Téléphone client",          type: "text",  placeholder: "ex: +33 6 12 34 56 78" },
        { key: "clientAddress", label: "Adresse client (multi-ligne)", type: "textarea",
          placeholder: "12 rue de la Paix\n75002 Paris\nFrance" },
        { key: "amount",        label: "Montant HT",                type: "number", required: true,  min: 0, step: "0.01", placeholder: "1200" },
        { key: "vat",           label: "TVA (%)",                   type: "select",
          options: [
            { value: "0",    label: "0 % — Pas de TVA / hors UE" },
            { value: "5.5",  label: "5.5 % — Taux réduit FR" },
            { value: "10",   label: "10 % — Taux intermédiaire FR" },
            { value: "20",   label: "20 % — Taux normal FR / UK / DE" }
          ] },
        { key: "currency",      label: "Devise",                    type: "select",
          options: [
            { value: "EUR", label: "EUR — €" },
            { value: "GBP", label: "GBP — £" },
            { value: "USD", label: "USD — $" },
            { value: "MAD", label: "MAD — DH" }
          ] },
        { key: "issueDate",     label: "Date d'émission",           type: "date",  required: true },
        { key: "dueDate",       label: "Échéance",                  type: "date" },
        { key: "paidDate",      label: "Date de paiement (vide si non payée)", type: "date" },
        { key: "description",   label: "Désignation (titre court de la prestation)", type: "text",
          placeholder: "ex: Audit SEO Q3 2026" },
        { key: "notes",         label: "Description détaillée (apparaît sous la désignation)", type: "textarea",
          placeholder: "ex: Audit technique complet, analyse on-page, plan d'actions 90 jours, kickoff." },
        { key: "recurring",     label: "🔄 Facture mensuelle récurrente — auto-générée chaque mois (en attente)",
          type: "checkbox", checkedValue: "monthly", full: true,
          hint: "Au début de chaque mois suivant, une copie sera créée automatiquement avec paiement en attente." }
      ],
      values: initialValues,
      datalists: [{ id: "known-clients", options: knownClients }],
      onSave: (data) => {
        const inv = { ...(existing || {}), ...data };
        if (isNew) inv.id = uid("inv");
        saveInvoice(inv, isNew);
        refreshAll();
        openFinanceModal();
      },
      onCancel: openFinanceModal
    });

    // ----- Auto-suggestion intelligente des dates selon le client -----
    // Quand l'utilisateur sélectionne un client connu, on regarde sa dernière
    // facture et on suggère :
    //   • issueDate = même jour-du-mois, mois suivant
    //   • dueDate   = même offset (J+30 par ex.) que la précédente
    //   • description = idem si la dernière en avait une (récurrence)
    if (isNew) {
      const clientInput = document.querySelector('#biz-form [name="client"]');
      const issueInput  = document.querySelector('#biz-form [name="issueDate"]');
      const dueInput    = document.querySelector('#biz-form [name="dueDate"]');
      const descInput   = document.querySelector('#biz-form [name="description"]');
      const amountInput = document.querySelector('#biz-form [name="amount"]');

      const suggestForClient = () => {
        const name = clientInput.value.trim();
        if (!name) return;
        const past = getInvoices()
          .filter(i => i.client === name && i.issueDate)
          .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
        if (!past.length) return;
        const last = past[0];

        // Suggestion issueDate : mois suivant, même jour
        const [y, m, d] = last.issueDate.split("-").map(Number);
        const nextIssue = new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()));
        const nextIssueISO = `${nextIssue.getFullYear()}-${p2(nextIssue.getMonth()+1)}-${p2(nextIssue.getDate())}`;
        issueInput.value = isoToFR(nextIssueISO);

        // Suggestion dueDate : même offset (en jours) qu'avant
        if (last.dueDate && dueInput) {
          const offset = Math.round((new Date(last.dueDate) - new Date(last.issueDate)) / 86400000);
          const nextDue = new Date(nextIssue);
          nextDue.setDate(nextDue.getDate() + offset);
          dueInput.value = isoToFR(`${nextDue.getFullYear()}-${p2(nextDue.getMonth()+1)}-${p2(nextDue.getDate())}`);
        }

        // Suggestion description (seulement si vide actuellement)
        if (descInput && !descInput.value && last.description) {
          // Si la description contient un nom de mois, on essaie de le remplacer
          const months = ["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"];
          const newMonthName = months[nextIssue.getMonth()];
          let suggDesc = last.description;
          months.forEach(m => {
            const re = new RegExp(`\\b${m}\\b`, "gi");
            suggDesc = suggDesc.replace(re, newMonthName);
          });
          // Idem pour l'année (4 chiffres)
          suggDesc = suggDesc.replace(/\b(20\d{2})\b/g, String(nextIssue.getFullYear()));
          descInput.value = suggDesc;
        }

        // Suggestion montant si vide
        if (amountInput && !amountInput.value && last.amount) {
          amountInput.value = last.amount;
        }
      };

      clientInput.addEventListener("change", suggestForClient);
      clientInput.addEventListener("blur", suggestForClient);
    }
  }

  // ==================================================================
  //  UPLOAD — Importer une ancienne facture / devis / reçu
  // ==================================================================
  function openUploadForm(existing) {
    // Détecte : nouvel upload, édition d'un import existant, ou upload
    // pré-rempli depuis une fiche client (passe `_fromClient`).
    const isNew = !existing || !existing.id;
    const fromClient = existing?._fromClient || (existing && !existing.id ? existing.client : null);
    const knownClients = getKnownClients();
    const initialValues = isNew
      ? { issueDate: todayISO(), documentType: "invoice", currency: "EUR", billedFromId: getDefaultCompanyId(), ...(existing || {}) }
      : existing;
    // Si on vient d'une fiche client, on revient dessus en fin de submit/cancel
    const returnTo = fromClient ? () => openClientDetail(fromClient) : openFinanceModal;

    showForm({
      title: isNew ? `📁 Uploader un document${fromClient ? ` pour ${fromClient}` : ""}` : "Éditer le document archivé",
      subtitle: isNew
        ? "Ajoute une ancienne facture, un devis ou un reçu. Le document sera archivé dans la fiche client et reste accessible à tout moment."
        : `Document archivé · ID ${existing.id}`,
      fields: [
        // Société émettrice — uniquement si plusieurs sociétés configurées
        ...(getAllCompanies().length > 1 ? [{
          key: "billedFromId", label: "Société émettrice", type: "select", required: true,
          options: getAllCompanies().map(c => ({
            value: c.id,
            label: `${c.flag || ""} ${c.label || c.name}`.trim()
          }))
        }] : []),
        { key: "documentType", label: "Type de document", type: "select", required: true,
          options: [
            { value: "invoice", label: "📄 Facture" },
            { value: "quote",   label: "📋 Devis" },
            { value: "receipt", label: "🧾 Reçu" }
          ] },
        { key: "client", label: "Client", type: "text", required: true, list: "known-clients",
          placeholder: "ex: Sol Secur" },
        { key: "amount", label: "Montant HT", type: "number", required: true,
          min: 0, step: "0.01", placeholder: "1200" },
        { key: "vat",    label: "TVA (%)",   type: "select",
          options: [
            { value: "0",    label: "0 % — Pas de TVA / hors UE" },
            { value: "5.5",  label: "5.5 % — Taux réduit FR" },
            { value: "10",   label: "10 % — Taux intermédiaire FR" },
            { value: "20",   label: "20 % — Taux normal FR / UK / DE" }
          ] },
        { key: "paidAmount", label: "Déjà payé TTC — laisse vide si non payé",
          type: "number", min: 0, step: "0.01", placeholder: "ex: 500 pour acompte" },
        { key: "paidDate",  label: "Date du paiement (si déjà payé)", type: "date" },
        { key: "currency", label: "Devise", type: "select",
          options: [
            { value: "EUR", label: "EUR — €" },
            { value: "GBP", label: "GBP — £" },
            { value: "USD", label: "USD — $" },
            { value: "MAD", label: "MAD — DH" }
          ] },
        { key: "issueDate", label: "Date d'émission", type: "date", required: true },
        { key: "dueDate",   label: "Échéance",        type: "date" },
        { key: "description", label: "Désignation (titre court)", type: "text",
          placeholder: "ex: Audit SEO mars 2025" },
        { key: "notes", label: "Description / notes (détails, contexte…)", type: "textarea",
          placeholder: "ex: Audit complet, livré le 30 mars 2025. Acompte 500€ reçu par virement.\nDocument original retrouvé dans archives 2025." },
        { key: "attachment", label: "Fichier (PDF, image)", type: "file",
          accept: "application/pdf,image/*", full: true,
          hint: "PDF, JPG ou PNG. < 2 Mo recommandé (stockage local)." }
      ],
      values: initialValues,
      datalists: [{ id: "known-clients", options: knownClients }],
      onSave: (data) => {
        const paid = Number(data.paidAmount) || 0;
        const total = Number(data.amount) || 0;
        // Date du paiement : le champ explicite si rempli, sinon issueDate,
        // sinon aujourd'hui. C'est cette date qui détermine le mois de revenu.
        const payDate = data.paidDate || data.issueDate || todayISO();
        // Convertit "déjà payé" en payments[] pour rester cohérent
        // avec le système existant.
        const payments = [];
        if (paid > 0) {
          payments.push({
            date: payDate,
            amount: paid,
            note: existing?._imported ? "Import — paiement reçu" : "Paiement initial"
          });
        }
        const inv = {
          ...(existing || {}),
          ...data,
          payments,
          paidDate: paid >= total && total > 0 ? payDate : null,
          _imported: true   // flag pour identifier les imports vs créations
        };
        // Ces champs sont dérivés ou temporaires — pas stockés
        delete inv.paidAmount;
        delete inv._fromClient;
        if (isNew) inv.id = uid("imp");
        saveInvoice(inv, isNew);
        refreshAll();
        returnTo();
      },
      onCancel: returnTo
    });
  }

  function openLeadForm(existing) {
    const isNew = !existing;
    const today = todayISO();
    const knownClients = getKnownClients();
    showForm({
      title: isNew ? "Nouveau lead" : "Éditer le lead",
      subtitle: isNew ? "" : `ID : ${existing.id}`,
      datalists: [{ id: "known-clients", options: knownClients }],
      fields: [
        { key: "name",         label: "Nom (entreprise)",      type: "text",   required: true, list: "known-clients", autocomplete: false, placeholder: "ex: Pharmacie Dupont" },
        { key: "contact",      label: "Personne contact",      type: "text",   placeholder: "ex: M. Dupont" },
        { key: "email",        label: "Email",                  type: "email",  placeholder: "ex: contact@..." },
        { key: "source",       label: "Source",                 type: "text",   placeholder: "Recommandation / Cold email / Site / Salon..." },
        { key: "value",        label: "Valeur estimée (€)",    type: "number", min: 0, step: "1", placeholder: "5000" },
        { key: "stage",        label: "Stage",                  type: "select", required: true, options: STAGES.map(s => ({ value: s.key, label: s.label })) },
        { key: "createdAt",    label: "Date de création",      type: "date",   required: true },
        { key: "lastContact",  label: "Dernier contact",       type: "date" },
        { key: "nextAction",   label: "Prochaine action",      type: "text",   placeholder: "ex: Envoyer proposition" },
        { key: "nextDueDate",  label: "Date prochaine action", type: "date" },
        { key: "notes",        label: "Notes",                  type: "textarea", placeholder: "Contexte, besoins, retours..." }
      ],
      values: existing || { stage: "lead", createdAt: today },
      onSave: (data) => {
        const lead = { ...(existing || {}), ...data };
        if (isNew) lead.id = uid("lead");
        saveLead(lead, isNew);
        refreshAll();
        openPipelineModal();
      },
      onCancel: openPipelineModal
    });
  }

  // ==================================================================
  //  Modal infrastructure (réutilise #seo-modal-backdrop)
  // ==================================================================
  function modal() { return document.getElementById("seo-modal-backdrop"); }
  function modalBody() { return document.querySelector("#seo-modal .seo-modal__body"); }
  function openModal(html) {
    modalBody().innerHTML = html;
    modal().classList.add("is-open");
  }

  // ==================================================================
  //  AUTO-GÉNÉRATION des factures récurrentes mensuelles
  //  ----------------------------------------------------------------
  //  Pour chaque "template" (= dernière facture flaggée recurring:"monthly"
  //  d'un combo client+description), génère les instances manquantes
  //  jusqu'au mois en cours. Les nouvelles instances ont paidDate=null
  //  (en attente) et le flag _autoGen pour identification.
  // ==================================================================
  function autoGenerateRecurring() {
    const all = getInvoices();
    const recurring = all.filter(i => i.recurring === "monthly");
    if (!recurring.length) return;

    // Group par client+description (signature du template)
    const groups = {};
    recurring.forEach(i => {
      const key = `${i.client}::${i.description || ""}`;
      (groups[key] = groups[key] || []).push(i);
    });

    const cur = curYM();
    const newInvoices = [];
    const p2 = n => String(n).padStart(2, "0");

    Object.values(groups).forEach(group => {
      const sorted = [...group].sort((a, b) => (b.issueDate || "").localeCompare(a.issueDate || ""));
      const latest = sorted[0];
      if (!latest.issueDate) return;

      // Offset jours entre issueDate et dueDate pour reproduire le cycle
      const dueOffsetDays = latest.dueDate
        ? Math.round((new Date(latest.dueDate) - new Date(latest.issueDate)) / 86400000)
        : null;

      let [y, m] = latest.issueDate.split("-").map(Number);
      const day = parseInt(latest.issueDate.slice(8, 10), 10);

      let safety = 0;
      while (safety++ < 120) {  // garde-fou : max 120 mois
        m++;
        if (m > 12) { m = 1; y++; }
        const newYM = `${y}-${p2(m)}`;
        if (newYM > cur) break;

        // Ne pas générer si une instance existe déjà pour ce mois
        const exists = all.some(i =>
          i.client === latest.client &&
          (i.description || "") === (latest.description || "") &&
          monthKey(i.issueDate) === newYM
        );
        if (exists) continue;

        // issueDate = même jour du mois (ou dernier jour si le mois est plus court)
        const lastDayOfMonth = new Date(y, m, 0).getDate();
        const issueDay = Math.min(day, lastDayOfMonth);
        const issueDate = `${newYM}-${p2(issueDay)}`;

        let dueDate = null;
        if (dueOffsetDays != null) {
          const d = new Date(issueDate);
          d.setDate(d.getDate() + dueOffsetDays);
          dueDate = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
        }

        newInvoices.push({
          id: uid("inv"),
          client: latest.client,
          amount: latest.amount,
          issueDate,
          dueDate,
          paidDate: null,
          description: latest.description,
          recurring: "monthly",
          _autoGen: true
        });
      }
    });

    if (newInvoices.length) {
      const user = LS.get("gd:biz:invoices:user", []);
      LS.set("gd:biz:invoices:user", [...user, ...newInvoices]);
    }
  }

  // ==================================================================
  //  Init
  // ==================================================================
  function init() {
    if (!DATA.adseen_business) return;
    autoGenerateRecurring();
    refreshAll();
    initScrollReveal();
  }

  // ─── Apparition au scroll : fade + translate-Y des sections principales
  //  quand elles entrent dans le viewport. Respecte reduced-motion. ───
  function initScrollReveal() {
    // Cibles : panels (À faire), universes (Adseen/Hindi/Personnel)
    const targets = document.querySelectorAll("main.app > .panel, main.app > .universe");
    // Reduced-motion : on saute l'observer, tout est visible directement
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !window.IntersectionObserver) {
      targets.forEach(el => el.classList.add("is-revealed"));
      return;
    }
    targets.forEach(el => el.classList.add("reveal-on-scroll"));
    const observer = new IntersectionObserver((entries, obs) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-revealed");
          obs.unobserve(entry.target);
        }
      });
    }, { rootMargin: "-60px 0px -40px 0px", threshold: 0.05 });
    targets.forEach(el => observer.observe(el));
  }

  window.BIZ = { renderBizStrip, refreshAll, openFinanceModal, openPipelineModal, openInvoiceForm, openLeadForm };

  document.addEventListener("DOMContentLoaded", init);
})();
