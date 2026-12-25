/* ==================================================================
   Ma Voiture — échéances (assurance, contrôle technique, révision…)
   --------------------------------------------------------------------
   - Données : localStorage (échéances + véhicule), IndexedDB (photos)
   - Rappels : export .ics avec alarmes → agenda du téléphone
               + notifications de l'appli quand elle est ouverte
   - 100 % local : rien n'est envoyé sur Internet.
   ================================================================== */
(function () {
  "use strict";

  const TYPES = {
    assurance: { label: "Assurance", emoji: "🛡️", every: 12, reminders: [30, 7, 2, 1] },
    ct:        { label: "Contrôle technique", emoji: "🔍", every: 24, reminders: [30, 7, 2, 1] },
    revision:  { label: "Révision / entretien", emoji: "🛠️", every: 12, reminders: [30, 7, 2, 1] },
    vidange:   { label: "Vidange", emoji: "🛢️", every: 12, reminders: [30, 7, 2, 1] },
    pneus:     { label: "Pneus", emoji: "🛞", every: 0, reminders: [30, 7, 2, 1] },
    freins:    { label: "Freins", emoji: "🛑", every: 0, reminders: [30, 7, 2, 1] },
    batterie:  { label: "Batterie", emoji: "🔋", every: 0, reminders: [30, 7, 2, 1] },
    financement:{ label: "Crédit / LOA / LLD", emoji: "💶", every: 1, reminders: [30, 7, 2, 1] },
    vignette:  { label: "Vignette / taxe annuelle", emoji: "🏷️", every: 12, reminders: [30, 7, 2, 1] },
    papiers:   { label: "Papiers (carte grise, permis…)", emoji: "🪪", every: 0, reminders: [30, 7, 2, 1] },
    autre:     { label: "Autre", emoji: "📌", every: 0, reminders: [30, 7, 2, 1] },
  };

  const LS_ITEMS = "voiture.items.v1";
  const LS_CAR = "voiture.car.v1";
  const LS_HISTORY = "voiture.history.v1";
  const LS_NOTIFIED = "voiture.notified.v1";
  const SOON_DAYS = 30;
  const KM_SOON = 1500;
  const money = (v) => Number(v).toLocaleString("fr-FR", { style: "currency", currency: car.currency || "EUR" });

  // ---------------------------------------------------------------- storage
  function load(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; }
    catch { return fallback; }
  }
  function save(key, value) {
    if (key === LS_ITEMS || key === LS_CAR || key === LS_HISTORY) noter(key);
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch (e) { toast("⚠ Sauvegarde impossible (stockage plein ?)"); console.error(e); }
  }

  let items = load(LS_ITEMS, []);
  let car = load(LS_CAR, {});
  let history = load(LS_HISTORY, []);

  // ---------------------------------------------------------------- partage entre appareils
  // Chaque changement est daté, puis envoyé à /api/donnees, qui fusionne et renvoie l'état commun.
  // Le code est celui des documents. Sans code, l'appli reste utilisable sur cet appareil seul.
  const LS_DOCPASS = "voiture.docs.pass";
  const LS_SUP = "voiture.supprimes.v1";
  const LS_RELIE = "voiture.relie.v1";
  const LS_ENVOYEES = "voiture.photos.envoyees.v1";
  const enLigne = location.protocol !== "file:";
  const nomDe = (x) => `${x.type}|${String(x.title || "").toLowerCase().trim()}`;
  const nu = (x) => JSON.stringify({ ...x, m: 0 });
  let supprimes = load(LS_SUP, {});
  let connus = new Map(items.map((x) => [x.id, { nu: nu(x), nom: nomDe(x) }]));
  let carConnu = nu(car);
  let changement = 0, enCours = null, minuteur = null, etatPartage = "";

  const codeActuel = () => { try { return localStorage.getItem(LS_DOCPASS); } catch { return null; } };
  function noter(key) {
    const t = Date.now();
    if (key === LS_ITEMS) {
      const ids = new Set();
      for (const x of items) {
        ids.add(x.id);
        const avant = connus.get(x.id);
        if (!avant || avant.nu !== nu(x)) x.m = t;
        if (avant && avant.nom !== nomDe(x)) supprimes[avant.nom] = t - 1;
      }
      for (const [id, a] of connus) if (!ids.has(id)) supprimes[id] = supprimes[a.nom] = t - 1;
      connus = new Map(items.map((x) => [x.id, { nu: nu(x), nom: nomDe(x) }]));
      try { localStorage.setItem(LS_SUP, JSON.stringify(supprimes)); } catch {}
    } else if (key === LS_CAR && nu(car) !== carConnu) { car.m = t; carConnu = nu(car); }
    changement++;
    clearTimeout(minuteur);
    minuteur = setTimeout(synchroniser, 600);
  }
  const appel = (url, code, o = {}) => fetch(url, { cache: "no-store", ...o, headers: { ...o.headers, Authorization: "Bearer " + encodeURIComponent(code) } });

  function synchroniser() {
    if (enCours) return enCours;
    enCours = echanger().catch(() => { etatPartage = "attente"; }).finally(() => { enCours = null; afficherPartage(); });
    return enCours;
  }
  async function echanger() {
    const code = codeActuel();
    if (!enLigne || !code) { etatPartage = "seul"; return; }
    for (let tour = 0; tour < 4; tour++) {
      const n = changement;
      const r = await appel("api/donnees", code, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, car, history, supprimes, depart: load("voiture.seed.v1", null), premier: !load(LS_RELIE, false) && items.length > 0 }) });
      if (r.status === 401) { etatPartage = "code"; return; }
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      if (n !== changement) continue; // modifié pendant l'échange : on renvoie
      items = d.items; car = d.car; history = d.history; supprimes = d.supprimes;
      connus = new Map(items.map((x) => [x.id, { nu: nu(x), nom: nomDe(x) }]));
      carConnu = nu(car);
      for (const [k, v] of [[LS_ITEMS, items], [LS_CAR, car], [LS_HISTORY, history], [LS_SUP, supprimes], [LS_RELIE, true], ["voiture.seed.v1", d.depart]])
        localStorage.setItem(k, JSON.stringify(v));
      etatPartage = "ok";
      render();
      await envoyerPhotos(code);
      return;
    }
    minuteur = setTimeout(synchroniser, 1500);
  }
  async function envoyerPhotos(code) {
    const faites = new Set(load(LS_ENVOYEES, []));
    for (const pid of new Set(items.flatMap((x) => x.photos || []))) {
      if (faites.has(pid)) continue;
      const blob = await photoGet(pid).catch(() => null);
      if (!blob) continue;
      const r = await appel("api/donnees?photo=" + pid, code, { method: "PUT", body: blob });
      if (r.ok || r.status === 413) { faites.add(pid); localStorage.setItem(LS_ENVOYEES, JSON.stringify([...faites])); }
      if (r.status === 413) toast("Une photo est trop lourde pour être partagée");
    }
  }
  async function recevoirPhoto(pid) {
    const code = codeActuel();
    if (!enLigne || !code) return null;
    const r = await appel("api/donnees?photo=" + pid, code);
    if (!r.ok) return null;
    const blob = await r.blob();
    await photoPut(pid, blob).catch(() => {});
    localStorage.setItem(LS_ENVOYEES, JSON.stringify([...new Set([...load(LS_ENVOYEES, []), pid])]));
    return blob;
  }
  function afficherPartage() {
    const seul = etatPartage === "seul" || etatPartage === "code";
    $("#partage").hidden = !enLigne || !seul;
    $("#partageErreur").hidden = etatPartage !== "code";
    $("#partageEtat").textContent = { ok: "Cet appareil est relié : tes changements arrivent sur tous tes appareils.",
      attente: "Relié, en attente du réseau. Tes changements partiront tout seuls.", code: "Le code enregistré n'est pas le bon." }[etatPartage] || "Cet appareil n'est pas encore relié.";
    $("#btnCode").hidden = !codeActuel() || etatPartage === "code";
  }

  // Photos → IndexedDB (trop lourdes pour localStorage)
  const dbP = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("no idb"));
    const req = indexedDB.open("voiture", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("photos");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  async function idb(mode, fn) {
    const db = await dbP;
    return new Promise((resolve, reject) => {
      const tx = db.transaction("photos", mode);
      const r = fn(tx.objectStore("photos"));
      tx.oncomplete = () => resolve(r && r.result);
      tx.onerror = () => reject(tx.error);
    });
  }
  const photoPut = (id, blob) => idb("readwrite", (s) => s.put(blob, id));
  const photoGet = (id) => idb("readonly", (s) => s.get(id));
  const photoDel = (id) => idb("readwrite", (s) => s.delete(id));
  const urlCache = new Map();
  async function photoURL(id) {
    if (urlCache.has(id)) return urlCache.get(id);
    try {
      const blob = (await photoGet(id).catch(() => null)) || (await recevoirPhoto(id));
      if (!blob) return null;
      const u = URL.createObjectURL(blob);
      urlCache.set(id, u);
      return u;
    } catch { return null; }
  }

  // Compresse la photo (max 1600 px) pour ne pas saturer le stockage
  function compress(file) {
    return new Promise((resolve) => {
      const img = new Image();
      const src = URL.createObjectURL(file);
      img.onload = () => {
        const max = 1600;
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(src);
        c.toBlob((b) => resolve(b || file), "image/jpeg", 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(src); resolve(file); };
      img.src = src;
    });
  }

  // ---------------------------------------------------------------- dates
  const pad = (n) => String(n).padStart(2, "0");
  function parseDate(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  function fmtISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function today() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function daysUntil(s) { return Math.round((parseDate(s) - today()) / 86400000); }
  function addMonths(s, n) {
    const d = parseDate(s);
    const day = d.getDate();
    const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    t.setDate(Math.min(day, last));
    return fmtISO(t);
  }
  function fmtLong(s) {
    return parseDate(s).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
  }
  function relative(n) {
    if (n === 0) return "Aujourd'hui";
    if (n === 1) return "Demain";
    if (n === -1) return "Hier — en retard";
    if (n < 0) return `En retard de ${-n} j`;
    if (n < 60) return `Dans ${n} j`;
    const m = Math.round(n / 30.4);
    return m < 24 ? `Dans ${m} mois` : `Dans ${Math.round(n / 365)} ans`;
  }
  function everyLabel(m) {
    if (m === 12) return "tous les ans";
    if (m % 12 === 0) return `tous les ${m / 12} ans`;
    return m === 1 ? "tous les mois" : `tous les ${m} mois`;
  }
  function status(n) { return n < 0 ? "late" : n <= SOON_DAYS ? "soon" : "ok"; }
  const REMINDER_LABEL = { 60: "2 mois avant", 30: "1 mois avant", 7: "1 semaine avant", 2: "2 jours avant", 1: "la veille", 0: "le jour J" };
  function reminderLabel(d) { return REMINDER_LABEL[d] || `${d} j avant`; }

  // ---------------------------------------------------------------- utils
  const $ = (s) => document.querySelector(s);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 3200);
  }
  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---------------------------------------------------------------- priorité
  // Danger : 3 = interdit de rouler / sécurité, 2 = entretien important, 1 = le reste
  const DANGER = { assurance: 3, ct: 3, freins: 3, revision: 2, vidange: 2, pneus: 2, batterie: 2, vignette: 2, papiers: 2, financement: 1, autre: 1 };
  const LS_SORT = "voiture.sort.v2";
  let sortMode = load(LS_SORT, "urgent");

  function assess(it) {
    const n = daysUntil(it.date);
    const kmLeft = it.km && car.km ? Number(it.km) - Number(car.km) : null;
    let st = status(n);
    if (kmLeft !== null && kmLeft < 0) st = "late";
    else if (kmLeft !== null && kmLeft <= KM_SOON && st === "ok") st = "soon";
    return { n, kmLeft, st };
  }
  const RANK = { late: 0, soon: 1, ok: 2 };
  // Date « effective » : une échéance au kilométrage déjà dépassé est due aujourd'hui
  function dueDate(it) {
    const { kmLeft } = assess(it);
    return kmLeft !== null && kmLeft < 0 ? fmtISO(today()) < it.date ? fmtISO(today()) : it.date : it.date;
  }
  function sortItems(list) {
    const byDue = (a, b) => dueDate(a).localeCompare(dueDate(b)) || a.date.localeCompare(b.date);
    if (sortMode === "urgent") return [...list].sort(byDue);
    return [...list]
      .map((it) => ({ it, a: assess(it) }))
      .sort((x, y) =>
        RANK[x.a.st] - RANK[y.a.st] ||
        (DANGER[y.it.type] || 1) - (DANGER[x.it.type] || 1) ||
        byDue(x.it, y.it))
      .map((x) => x.it);
  }

  // ---------------------------------------------------------------- render
  const ICON_BG = { assurance: "#3b82f6", ct: "#8b5cf6", revision: "#14b8a6", vidange: "#f59e0b", pneus: "#64748b",
    freins: "#ef4444", batterie: "#22c55e", financement: "#0ea5e9", vignette: "#ec4899", papiers: "#a855f7", autre: "#94a3b8" };

  function progress(it, n, kmLeft) {
    // Part écoulée du cycle (date) ou du kilométrage, pour la barre de progression
    if (kmLeft !== null) {
      const span = it.every === 12 ? 10000 : Math.max(10000, Number(it.km) - (Number(car.km) - 1));
      return Math.max(0, Math.min(1, 1 - kmLeft / span));
    }
    if (!it.every) return null;
    const total = it.every * 30.4;
    return Math.max(0, Math.min(1, 1 - n / total));
  }

  function countdown(n, kmLeft) {
    if (kmLeft !== null && kmLeft < 0) return { big: `+${(-kmLeft).toLocaleString("fr-FR")}`, small: "km dépassés" };
    if (n < 0) return { big: `${-n}`, small: -n > 1 ? "jours de retard" : "jour de retard" };
    if (n === 0) return { big: "Auj.", small: "aujourd'hui" };
    if (n < 60) return { big: `${n}`, small: n > 1 ? "jours" : "jour" };
    if (n < 730) return { big: `${Math.round(n / 30.4)}`, small: "mois" };
    return { big: `${Math.round(n / 365)}`, small: "ans" };
  }

  function render() {
    $("#carName").textContent = car.name || "Ma Voiture";
    const plate = $("#carPlate");
    plate.hidden = !car.plate;
    plate.textContent = car.plate || "";
    $("#carKm").textContent = car.km ? `${Number(car.km).toLocaleString("fr-FR")} km` : "Ajouter le km";
    const sub = $("#carSub");
    sub.hidden = !!(car.name || car.plate);
    sub.textContent = "Ouvrez Réglages pour renseigner votre véhicule";
    document.querySelectorAll("[data-sort]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.sort === sortMode)));

    const sorted = sortItems(items);
    const list = $("#list");
    list.innerHTML = "";
    $("#empty").hidden = sorted.length > 0;

    let late = 0, soon = 0, ok = 0;
    for (const it of sorted) {
      const t = TYPES[it.type] || TYPES.autre;
      const { n, kmLeft, st } = assess(it);
      if (st === "late") late++; else if (st === "soon") soon++; else ok++;
      const cd = countdown(n, kmLeft);
      const pr = progress(it, n, kmLeft);
      const kmLine = it.km ? `ou à ${Number(it.km).toLocaleString("fr-FR")} km${kmLeft !== null ? ` · ${kmLeft >= 0 ? `encore ${kmLeft.toLocaleString("fr-FR")} km` : `dépassé de ${(-kmLeft).toLocaleString("fr-FR")} km`}` : ""}` : "";
      const li = document.createElement("li");
      li.className = `card ${st}`;
      li.innerHTML = `
        <div class="card-head">
          <span class="card-icon" style="--ic:${ICON_BG[it.type] || ICON_BG.autre}" aria-hidden="true">${t.emoji}</span>
          <div class="card-main">
            <span class="card-type">${esc(t.label)}</span>
            <p class="card-title">${esc(it.title)}</p>
            <div class="card-meta">${esc(fmtLong(it.date))}${it.every ? ` · ${everyLabel(it.every)}` : ""}</div>
            ${kmLine ? `<div class="card-meta">${kmLine}</div>` : ""}
          </div>
          <div class="count"><span class="count-big">${cd.big}</span><span class="count-small">${cd.small}</span></div>
        </div>
        ${pr !== null ? `<div class="bar" aria-hidden="true"><span style="width:${Math.round(pr * 100)}%"></span></div>` : ""}
        ${it.price ? `<span class="chip">${money(it.price)}</span>` : ""}
        ${it.notes ? `<details class="notes"><summary>Notes</summary><p>${esc(it.notes)}</p></details>` : ""}
        <div class="thumbs" data-photos></div>
        <button class="docs-chip" data-act="docs" type="button" hidden>📎 <span data-docs-count></span></button>
        <div class="card-actions">
          <button class="act act-done" data-act="done" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Fait</button>
          <button class="act" data-act="ics" type="button" title="Ajouter au calendrier du téléphone"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Agenda</button>
          <a class="act" target="_blank" rel="noopener" href="${googleLink(it)}" title="Ouvrir dans Google Agenda">Google</a>
          <button class="act act-icon" data-act="edit" type="button" aria-label="Modifier"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg></button>
        </div>`;
      li.querySelector('[data-act="done"]').onclick = () => markDone(it.id);
      li.querySelector('[data-act="ics"]').onclick = () => exportICS([it], slug(it.title));
      li.querySelector('[data-act="edit"]').onclick = () => openItem(it.id);
      attachDocsChip(li.querySelector('[data-act="docs"]'), it);
      renderThumbs(li.querySelector("[data-photos]"), it.photos || [], null);
      list.appendChild(li);
    }
    $("#statLate").textContent = late;
    $("#statSoon").textContent = soon;
    $("#statOk").textContent = ok;
    const ls = $("#listSub");
    if (ls) {
      const nx = sorted[0];
      ls.textContent = nx
        ? `${sorted.length} échéance${sorted.length > 1 ? "s" : ""} · prochaine : ${nx.title}, ${relative(daysUntil(dueDate(nx))).toLowerCase()}`
        : "";
    }

    const b = $("#banner");
    const first = sorted[0];
    if (first && late) {
      b.hidden = false;
      b.className = "banner";
      b.innerHTML = `<strong>À faire en priorité :</strong> ${esc(first.title)}`;
    } else b.hidden = true;

    const h = $("#history");
    h.innerHTML = "";
    $("#historyBox").hidden = history.length === 0;
    $("#historyCount").textContent = history.length ? `(${history.length})` : "";
    for (const e of history.slice(0, 20)) {
      const li = document.createElement("li");
      li.innerHTML = `<span>✓ ${esc(e.title)}</span><small>fait le ${new Date(e.doneAt).toLocaleDateString("fr-FR")}</small>`;
      h.appendChild(li);
    }
  }

  async function renderThumbs(container, ids, onRemove) {
    container.innerHTML = "";
    for (const id of ids) {
      const url = await photoURL(id);
      if (!url) continue;
      const d = document.createElement("div");
      d.className = "thumb";
      d.innerHTML = `<img src="${url}" alt="Photo">` + (onRemove ? `<button type="button" aria-label="Retirer">✕</button>` : "");
      d.querySelector("img").onclick = () => { $("#viewerImg").src = url; $("#dlgPhoto").showModal(); };
      if (onRemove) d.querySelector("button").onclick = () => onRemove(id);
      container.appendChild(d);
    }
  }

  // Raccourci clavier (PC) : N = nouvelle échéance
  document.addEventListener("keydown", (e) => {
    if (e.key !== "n" && e.key !== "N") return;
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    $("#btnAdd").click();
  });

  // ---------------------------------------------------------------- actions
  function markDone(id) {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    history.unshift({ title: it.title, date: it.date, doneAt: new Date().toISOString() });
    history = history.slice(0, 100);
    save(LS_HISTORY, history);
    if (it.every) {
      // Prochaine échéance calculée depuis la date prévue (ex. assurance au même jour chaque année)
      let next = addMonths(it.date, Number(it.every));
      while (daysUntil(next) < 0) next = addMonths(next, Number(it.every));
      it.date = next;
      save(LS_ITEMS, items);
      render();
      toast(`Prochaine échéance : ${fmtLong(next)}. Pensez à la remettre dans le calendrier 📅`);
    } else {
      if (!confirm(`Marquer « ${it.title} » comme fait et le retirer de la liste ?`)) { history.shift(); save(LS_HISTORY, history); return; }
      removeItem(id, true);
      toast("C'est noté ✓");
    }
  }

  function removeItem(id, keepPhotos) {
    const it = items.find((x) => x.id === id);
    if (it && !keepPhotos) (it.photos || []).forEach((p) => photoDel(p).catch(() => {}));
    items = items.filter((x) => x.id !== id);
    save(LS_ITEMS, items);
    render();
  }

  // ---------------------------------------------------------------- form
  const dlg = $("#dlgItem");
  const form = $("#formItem");
  let editing = null;      // id ou null
  let draftPhotos = [];    // ids photos dans le formulaire
  let newPhotos = [];      // ids ajoutés pendant cette édition (à nettoyer si annulé)

  const typeSel = $("#fType");
  typeSel.innerHTML = Object.entries(TYPES).map(([k, t]) => `<option value="${k}">${t.emoji} ${t.label}</option>`).join("");
  typeSel.onchange = () => {
    const t = TYPES[typeSel.value];
    if (!editing) {
      $("#fEvery").value = String(typeSel.value === "ct" ? ctRule().every : t.every);
      setReminders(t.reminders);
      if (!$("#fTitle").value || Object.values(TYPES).some((x) => x.label === $("#fTitle").value)) $("#fTitle").value = t.label;
      if (typeSel.value === "ct" && car.firstReg && !$("#fDate").value) $("#fDate").value = suggestCT();
    }
  };

  // CT — France : 1er à 4 ans puis tous les 2 ans · Maroc : 1re visite à 5 ans puis tous les ans
  const CT_RULES = { FR: { first: 48, every: 24 }, MA: { first: 60, every: 12 } };
  function ctRule() { return CT_RULES[car.country] || CT_RULES.FR; }
  function suggestCT() {
    const r = ctRule();
    let d = addMonths(car.firstReg, r.first);
    while (daysUntil(d) < 0) d = addMonths(d, r.every);
    return d;
  }

  function setReminders(list) {
    form.querySelectorAll('input[name="r"]').forEach((c) => (c.checked = list.includes(Number(c.value))));
  }

  function openItem(id) {
    editing = id || null;
    newPhotos = [];
    const it = items.find((x) => x.id === id);
    $("#dlgItemTitle").textContent = it ? "Modifier l'échéance" : "Nouvelle échéance";
    $("#btnDelete").hidden = !it;
    form.reset();
    if (it) {
      typeSel.value = it.type;
      $("#fTitle").value = it.title;
      $("#fDate").value = it.date;
      $("#fEvery").value = String(it.every || 0);
      $("#fKm").value = it.km || "";
      $("#fPrice").value = it.price || "";
      $("#fNotes").value = it.notes || "";
      setReminders(it.reminders || []);
      draftPhotos = [...(it.photos || [])];
    } else {
      typeSel.value = "assurance";
      typeSel.onchange();
      draftPhotos = [];
    }
    drawDraftPhotos();
    dlg.showModal();
  }

  function drawDraftPhotos() {
    renderThumbs($("#fPhotos"), draftPhotos, (pid) => {
      draftPhotos = draftPhotos.filter((x) => x !== pid);
      drawDraftPhotos();
    });
  }

  $("#fPhotoInput").onchange = async (e) => {
    for (const f of e.target.files) {
      try {
        const blob = await compress(f);
        const pid = "p_" + uid();
        await photoPut(pid, blob);
        draftPhotos.push(pid);
        newPhotos.push(pid);
      } catch (err) { console.error(err); toast("⚠ Photo non enregistrée"); }
    }
    e.target.value = "";
    drawDraftPhotos();
  };

  function closeItem(saved) {
    if (!saved) newPhotos.forEach((p) => photoDel(p).catch(() => {}));
    dlg.close();
  }
  $("#btnCancel").onclick = () => closeItem(false);
  dlg.addEventListener("cancel", () => newPhotos.forEach((p) => photoDel(p).catch(() => {})));

  $("#btnDelete").onclick = () => {
    if (!editing) return;
    if (!confirm("Supprimer cette échéance et ses photos ?")) return;
    dlg.close();
    removeItem(editing, false);
  };

  form.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const prev = items.find((x) => x.id === editing);
    const data = {
      id: editing || uid(),
      type: fd.get("type"),
      title: String(fd.get("title")).trim(),
      date: fd.get("date"),
      every: Number(fd.get("every")) || 0,
      km: fd.get("km") ? Number(fd.get("km")) : null,
      price: fd.get("price") ? Number(fd.get("price")) : null,
      notes: String(fd.get("notes") || "").trim(),
      reminders: fd.getAll("r").map(Number).sort((a, b) => b - a),
      photos: draftPhotos,
    };
    if (prev) {
      (prev.photos || []).filter((p) => !draftPhotos.includes(p)).forEach((p) => photoDel(p).catch(() => {}));
      Object.assign(prev, data);
    } else items.push(data);
    save(LS_ITEMS, items);
    closeItem(true);
    render();
    checkNotifications();
    if (confirm("Enregistré ✓\nL'ajouter maintenant au calendrier du téléphone (avec les rappels) ?")) exportICS([data], slug(data.title));
  };

  $("#btnAdd").onclick = () => openItem(null);

  // ---------------------------------------------------------------- calendrier
  function slug(s) { return (s || "echeance").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase(); }
  function icsEscape(s) { return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
  function fold(line) {
    // Lignes ≤ 75 octets (RFC 5545)
    const out = [];
    let cur = "";
    for (const ch of line) {
      if (new TextEncoder().encode(cur + ch).length > 74) { out.push(cur); cur = " " + ch; }
      else cur += ch;
    }
    out.push(cur);
    return out.join("\r\n");
  }
  function describe(it) {
    const t = TYPES[it.type] || TYPES.autre;
    return [
      `${t.emoji} ${t.label}`,
      car.name || car.plate ? `Véhicule : ${[car.name, car.plate].filter(Boolean).join(" — ")}` : "",
      it.km ? `Ou à ${it.km} km` : "",
      it.price ? `Montant : ${money(it.price)}` : "",
      it.notes || "",
    ].filter(Boolean).join("\n");
  }
  function exportICS(list, name) {
    if (!list.length) return toast("Rien à exporter");
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ma Voiture//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
    for (const it of list) {
      const t = TYPES[it.type] || TYPES.autre;
      const start = it.date.replace(/-/g, "");
      const end = fmtISO(new Date(parseDate(it.date).getTime() + 86400000 * 1.5)).replace(/-/g, "");
      lines.push(
        "BEGIN:VEVENT",
        `UID:${it.id}-${start}@ma-voiture`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${start}`,
        `DTEND;VALUE=DATE:${end}`,
        fold(`SUMMARY:${icsEscape(`${t.emoji} ${it.title}`)}`),
        fold(`DESCRIPTION:${icsEscape(describe(it))}`),
        "TRANSP:TRANSPARENT"
      );
      // Rappels à 9 h : N jours avant un événement « journée entière » (qui commence à 0 h)
      for (const d of it.reminders || []) {
        const trigger = d === 0 ? "PT9H" : `-P${d - 1}DT15H`;
        lines.push("BEGIN:VALARM", "ACTION:DISPLAY", fold(`DESCRIPTION:${icsEscape(`${it.title} — ${reminderLabel(d)}`)}`), `TRIGGER:${trigger}`, "END:VALARM");
      }
      lines.push("END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    download(`${name || "voiture"}.ics`, lines.join("\r\n") + "\r\n", "text/calendar;charset=utf-8");
  }
  function googleLink(it) {
    const t = TYPES[it.type] || TYPES.autre;
    const start = it.date.replace(/-/g, "");
    const end = fmtISO(new Date(parseDate(it.date).getTime() + 86400000 * 1.5)).replace(/-/g, "");
    const p = new URLSearchParams({ action: "TEMPLATE", text: `${t.emoji} ${it.title}`, dates: `${start}/${end}`, details: describe(it) });
    return `https://calendar.google.com/calendar/render?${p}`;
  }
  document.querySelectorAll("[data-sort]").forEach((btn) => {
    btn.onclick = () => { sortMode = btn.dataset.sort; save(LS_SORT, sortMode); render(); };
  });

  // Mise à jour rapide du kilométrage depuis l'en-tête
  $("#carKm").onclick = () => {
    const v = prompt("Kilométrage actuel du compteur :", car.km || "");
    if (v === null) return;
    const km = Number(String(v).replace(/[^0-9]/g, ""));
    if (!km) return toast("Kilométrage invalide");
    car = { ...car, km };
    save(LS_CAR, car);
    render();
    toast("Kilométrage mis à jour ✓");
  };

  $("#btnIcsAll").onclick = () => exportICS([...items].sort((a, b) => a.date.localeCompare(b.date)), "voiture-echeances");

  // ---------------------------------------------------------------- notifications (appli ouverte)
  async function checkNotifications() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const notified = load(LS_NOTIFIED, {});
    const reg = await (navigator.serviceWorker?.ready.catch(() => null));
    for (const it of items) {
      const n = daysUntil(it.date);
      // Rappel le plus proche déjà atteint (ex. à J-5 avec rappels [30,7,1] → celui de J-7)
      const hit = (it.reminders || []).filter((d) => n <= d).sort((a, b) => a - b)[0];
      if (hit === undefined) continue;
      const key = `${it.id}|${it.date}|${hit}`;
      if (notified[key]) continue;
      const t = TYPES[it.type] || TYPES.autre;
      const body = `${relative(n)} — ${fmtLong(it.date)}`;
      const opts = { body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: it.id };
      try {
        if (reg) await reg.showNotification(`${t.emoji} ${it.title}`, opts);
        else new Notification(`${t.emoji} ${it.title}`, opts);
        notified[key] = Date.now();
      } catch (e) { console.warn(e); }
    }
    save(LS_NOTIFIED, notified);
  }

  // ---------------------------------------------------------------- réglages
  const dlgS = $("#dlgSettings");
  const formS = $("#formSettings");
  $("#btnSettings").onclick = () => {
    formS.name.value = car.name || "";
    formS.plate.value = car.plate || "";
    formS.km.value = car.km || "";
    formS.firstReg.value = car.firstReg || "";
    formS.country.value = car.country || "FR";
    formS.currency.value = car.currency || "EUR";
    dlgS.showModal();
  };
  formS.onsubmit = (e) => {
    e.preventDefault();
    car = {
      m: car.m,
      name: formS.name.value.trim(),
      plate: formS.plate.value.trim().toUpperCase(),
      km: formS.km.value ? Number(formS.km.value) : null,
      firstReg: formS.firstReg.value || null,
      country: formS.country.value,
      currency: formS.currency.value,
    };
    save(LS_CAR, car);
    dlgS.close();
    render();
  };
  $("#btnNotif").onclick = async () => {
    if (!("Notification" in window)) {
      return toast("Notifications non disponibles ici. Sur iPhone : ajoutez d'abord l'appli à l'écran d'accueil.");
    }
    const p = await Notification.requestPermission();
    if (p === "granted") { toast("Notifications activées 🔔"); checkNotifications(); }
    else toast("Notifications refusées — utilisez l'export calendrier 📅");
  };

  // Sauvegarde complète (photos incluses) en JSON
  $("#btnExport").onclick = async () => {
    const photos = {};
    for (const it of items) for (const pid of it.photos || []) {
      try {
        const blob = await photoGet(pid);
        if (blob) photos[pid] = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      } catch {}
    }
    download(`ma-voiture-sauvegarde-${fmtISO(today())}.json`, JSON.stringify({ version: 1, car, items, history, photos }), "application/json");
  };
  $("#importInput").onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.items)) throw new Error("format");
      if (!confirm(`Remplacer les données actuelles par cette sauvegarde (${data.items.length} échéances) ?`)) return;
      for (const [pid, dataUrl] of Object.entries(data.photos || {})) {
        const blob = await (await fetch(dataUrl)).blob();
        await photoPut(pid, blob);
      }
      items = data.items; car = data.car || {}; history = data.history || [];
      save(LS_ITEMS, items); save(LS_CAR, car); save(LS_HISTORY, history);
      dlgS.close();
      render();
      toast("Sauvegarde importée ✓");
    } catch (err) { console.error(err); toast("⚠ Fichier invalide"); }
  };

  // ---------------------------------------------------------------- documents chiffrés
  // docs/index.json liste les documents ; chaque fichier .bin est chiffré (AES-256-GCM).
  // Le code est demandé une fois par appareil puis gardé dans ce navigateur.
  let docsIndex = null, docsKey = null;
  const docUrls = new Map();
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function loadDocsIndex() {
    if (docsIndex) return docsIndex;
    try {
      const r = await fetch("docs/index.json", { cache: "no-cache" });
      docsIndex = r.ok ? await r.json() : { docs: [], categories: [] };
    } catch { docsIndex = { docs: [], categories: [] }; }
    return docsIndex;
  }
  function docsFor(it) {
    if (!docsIndex) return [];
    return docsIndex.docs.filter((d) => {
      if (!d.item) return false;
      const [type, word] = d.item.split(":");
      return type === it.type && (!word || it.title.toLowerCase().includes(word));
    });
  }
  function attachDocsChip(btn, it) {
    const list = docsFor(it);
    if (!list.length) return;
    btn.hidden = false;
    btn.querySelector("[data-docs-count]").textContent = list.length > 1 ? `${list.length} documents` : "1 document";
    btn.onclick = () => openDocs(list, it.title);
  }
  async function deriveKey(pass) {
    const k = docsIndex.kdf;
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: k.hash, iterations: k.iterations, salt: b64(k.salt) },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  }
  async function decrypt(key, buf) {
    const u = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12));
  }
  async function unlock() {
    if (docsKey) return true;
    if (!window.crypto?.subtle) { toast("Ouvrez l'appli en HTTPS pour voir les documents"); return false; }
    let pass = null;
    try { pass = localStorage.getItem(LS_DOCPASS); } catch {}
    for (let tries = 0; tries < 3; tries++) {
      if (!pass) pass = prompt("Ton code Ma Voiture :");
      if (!pass) return false;
      pass = pass.trim();
      try {
        const key = await deriveKey(pass);
        const txt = new TextDecoder().decode(await decrypt(key, b64(docsIndex.check)));
        if (txt === "ma-voiture-ok") {
          docsKey = key;
          try { localStorage.setItem(LS_DOCPASS, pass); } catch {}
          synchroniser();
          return true;
        }
      } catch {}
      toast("Code incorrect");
      pass = null;
    }
    return false;
  }
  async function docUrl(d) {
    if (docUrls.has(d.id)) return docUrls.get(d.id);
    const r = await fetch("docs/" + d.file);
    const plain = await decrypt(docsKey, await r.arrayBuffer());
    const u = URL.createObjectURL(new Blob([plain], { type: "image/jpeg" }));
    docUrls.set(d.id, u);
    return u;
  }
  function fmtShort(s) { return parseDate(s).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }); }

  async function openDocs(list, title) {
    await loadDocsIndex();
    if (!docsIndex.docs.length) return toast("Aucun document");
    if (!(await unlock())) return;
    const all = !list;
    list = list || docsIndex.docs;
    $("#docsTitle").textContent = title || "Documents";
    const body = $("#docsBody");
    body.innerHTML = "";
    const groups = all ? docsIndex.categories : [["", ""]];
    for (const [cat, label] of groups) {
      const docs = list.filter((d) => !all || d.category === cat).sort((a, b) => b.date.localeCompare(a.date));
      if (!docs.length) continue;
      const sec = document.createElement("section");
      sec.className = "docs-group";
      sec.innerHTML = (label ? `<h3>${esc(label)} <span>${docs.length}</span></h3>` : "") + `<div class="docs-grid"></div>`;
      const grid = sec.querySelector(".docs-grid");
      for (const d of docs) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "doc";
        b.innerHTML = `<span class="doc-img"><span class="doc-spin"></span></span><span class="doc-title">${esc(d.title)}</span><span class="doc-date">${fmtShort(d.date)}</span>`;
        grid.appendChild(b);
        docUrl(d).then((u) => {
          b.querySelector(".doc-img").innerHTML = `<img src="${u}" alt="">`;
          b.onclick = () => { $("#viewerImg").src = u; $("#viewerCaption").textContent = `${d.title} · ${fmtShort(d.date)}`; $("#dlgPhoto").showModal(); };
        }).catch(() => { b.querySelector(".doc-img").textContent = "⚠"; });
      }
      body.appendChild(sec);
    }
    $("#dlgDocs").showModal();
  }
  $("#btnDocs").onclick = () => openDocs(null, "Documents");

  // ---------------------------------------------------------------- start
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  $("#partageForm").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button"), code = e.target.code.value.trim();
    if (!code) return;
    b.disabled = true;
    if (enCours) await enCours;
    localStorage.setItem(LS_DOCPASS, code);
    docsKey = null;
    await synchroniser();
    b.disabled = false;
    if (etatPartage === "code") { localStorage.removeItem(LS_DOCPASS); return e.target.code.select(); }
    e.target.reset();
    if (etatPartage === "ok") { toast("Appareil relié ✓"); checkNotifications(); }
    else toast("Pas de réseau : réessai automatique");
  };
  $("#btnCode").onclick = () => {
    const z = $("#codeVu");
    z.hidden = !z.hidden;
    z.textContent = z.hidden ? "" : codeActuel();
    $("#btnCode").textContent = z.hidden ? "Voir mon code" : "Masquer mon code";
  };
  dlgS.addEventListener("close", () => { if (!$("#codeVu").hidden) $("#btnCode").click(); });
  render();
  Promise.all([loadDocsIndex(), synchroniser()]).then(() => { render(); checkNotifications(); });
  setInterval(() => { render(); checkNotifications(); }, 60 * 60 * 1000);
  setInterval(() => { if (!document.hidden) synchroniser(); }, 60 * 1000);
  window.addEventListener("online", synchroniser);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { render(); synchroniser().then(checkNotifications); } });
})();
