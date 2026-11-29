/* ==================================================================
   G-Dashboard — Intégration Cal.com
   --------------------------------------------------------------------
   Affiche les RDV à venir dans les colonnes "Aujourd'hui" / "À venir"
   du bloc "À faire aujourd'hui". Encart spécial avec icône 📅 +
   horaire + nom invité + lien vidéo (si fourni).

   La clé API ne quitte JAMAIS le serveur Python : ce module appelle
   uniquement /api/cal/bookings qui est servi par server.py.
   ================================================================== */

(function () {
  let cachedBookings = null;
  let lastFetch = 0;
  let isConfigured = null;
  const FETCH_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

  // ------------------------------------------------------------------
  //   API helpers
  // ------------------------------------------------------------------
  async function checkConfigured() {
    if (isConfigured !== null) return isConfigured;
    try {
      const r = await fetch("/api/cal/status");
      const j = await r.json();
      isConfigured = !!j.configured;
    } catch {
      isConfigured = false;
    }
    return isConfigured;
  }

  async function fetchBookings(force = false) {
    const now = Date.now();
    if (!force && cachedBookings && (now - lastFetch) < FETCH_INTERVAL_MS) {
      return cachedBookings;
    }
    try {
      const r = await fetch("/api/cal/bookings?status=upcoming");
      const data = await r.json();
      if (data.error) {
        console.warn("[Cal.com]", data.error);
        return [];
      }
      cachedBookings = Array.isArray(data.data) ? data.data : [];
      lastFetch = now;
      return cachedBookings;
    } catch (e) {
      console.warn("[Cal.com] fetch failed", e);
      return [];
    }
  }

  // ------------------------------------------------------------------
  //   Format helpers
  // ------------------------------------------------------------------
  function fmtTime(iso) {
    const d = new Date(iso);
    return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  }
  function fmtDuration(start, end) {
    const dur = Math.max(0, Math.round((new Date(end) - new Date(start)) / 60000));
    if (dur < 60) return `${dur} min`;
    const h = Math.floor(dur / 60), m = dur % 60;
    return m === 0 ? `${h} h` : `${h} h ${m}`;
  }
  function dateISO(d) {
    return new Date(d).toISOString().slice(0, 10);
  }
  function shortDay(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  }

  // Extrait l'URL vidéo si présente (Zoom, Meet, Whereby, Daily, etc.)
  function getVideoLink(b) {
    // Cal.com v2 expose souvent meetingUrl directement
    if (b.meetingUrl) return b.meetingUrl;
    // Sinon location peut contenir l'URL
    if (b.location && typeof b.location === "string") {
      if (/^https?:\/\//.test(b.location)) return b.location;
      // Cas "integrations:daily" ou "integrations:zoom" : pas d'URL directe
    }
    // Cherche dans references (intégrations daily.co etc.)
    if (Array.isArray(b.references)) {
      const ref = b.references.find(r => r && r.meetingUrl);
      if (ref) return ref.meetingUrl;
    }
    // Ou dans metadata
    if (b.metadata && typeof b.metadata === "object") {
      if (b.metadata.videoCallUrl) return b.metadata.videoCallUrl;
    }
    return null;
  }

  function getAttendeeName(b) {
    if (Array.isArray(b.attendees) && b.attendees.length) {
      const a = b.attendees[0];
      return a.name || a.email || "Invité";
    }
    return b.title || "Rendez-vous";
  }

  function getEventTitle(b) {
    if (b.eventType && b.eventType.title) return b.eventType.title;
    if (b.title) return b.title;
    return "Rendez-vous";
  }

  // ------------------------------------------------------------------
  //   Rendu
  // ------------------------------------------------------------------
  function escapeHTML(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function renderBooking(b, showDate = false) {
    const start = b.startTime || b.start;
    const end = b.endTime || b.end;
    const link = getVideoLink(b);
    const attendee = getAttendeeName(b);
    const evTitle = getEventTitle(b);
    return `
      <div class="cal-event">
        <div class="cal-event__time">
          <div class="cal-event__hours">${fmtTime(start)}</div>
          <div class="cal-event__dur">${fmtDuration(start, end)}</div>
          ${showDate ? `<div class="cal-event__date">${shortDay(start)}</div>` : ""}
        </div>
        <div class="cal-event__body">
          <div class="cal-event__attendee">${escapeHTML(attendee)}</div>
          <div class="cal-event__type">${escapeHTML(evTitle)}</div>
        </div>
        ${link ? `<a href="${escapeHTML(link)}" target="_blank" rel="noreferrer" class="cal-event__link" title="Rejoindre le call">↗</a>` : `<span class="cal-event__link cal-event__link--disabled" title="Pas de lien vidéo">—</span>`}
      </div>`;
  }

  function injectInto(host, bookings, showDate) {
    if (!host || !bookings.length) return;
    const html = `<div class="cal-section">
      <div class="cal-section__head">📅 Cal.com · ${bookings.length} RDV</div>
      ${bookings.map(b => renderBooking(b, showDate)).join("")}
    </div>`;
    host.insertAdjacentHTML("afterbegin", html);
  }

  function renderCalendarEvents() {
    if (!cachedBookings) return; // pas encore fetché
    const todayList = document.getElementById("due-today-list");
    const upcomingList = document.getElementById("upcoming-list");
    if (!todayList || !upcomingList) return;

    // Nettoie les anciennes sections cal (au cas où renderToday a re-rendu)
    todayList.querySelectorAll(".cal-section").forEach(s => s.remove());
    upcomingList.querySelectorAll(".cal-section").forEach(s => s.remove());

    const now = new Date();
    const todayISO = dateISO(now);
    const todayBookings = [];
    const upcomingBookings = [];

    cachedBookings.forEach(b => {
      const startStr = b.startTime || b.start;
      if (!startStr) return;
      const start = new Date(startStr);
      if (start < now) return; // ignore le passé
      if (dateISO(start) === todayISO) todayBookings.push(b);
      else upcomingBookings.push(b);
    });

    todayBookings.sort((a, b) => new Date(a.startTime || a.start) - new Date(b.startTime || b.start));
    upcomingBookings.sort((a, b) => new Date(a.startTime || a.start) - new Date(b.startTime || b.start));

    injectInto(todayList, todayBookings, false);
    injectInto(upcomingList, upcomingBookings, true);
  }

  // ------------------------------------------------------------------
  //   Intégration avec renderToday() existant
  // ------------------------------------------------------------------
  // On wrap renderToday pour ré-injecter les events après chaque re-render
  function hookRenderToday() {
    if (typeof window.renderToday !== "function") return;
    if (window.renderToday._calHooked) return;
    const orig = window.renderToday;
    window.renderToday = function () {
      const r = orig.apply(this, arguments);
      // Re-render cal events après que les colonnes soient repeintes
      renderCalendarEvents();
      return r;
    };
    window.renderToday._calHooked = true;
  }

  // ------------------------------------------------------------------
  //   Init
  // ------------------------------------------------------------------
  async function init() {
    // Vérifie la config
    const ok = await checkConfigured();
    if (!ok) {
      console.info("[Cal.com] Clé API non configurée — l'intégration est désactivée. Édite secrets.json pour activer.");
      return;
    }

    hookRenderToday();
    await fetchBookings(true);
    renderCalendarEvents();

    // Refresh toutes les 5 minutes — uniquement quand la page est visible.
    // En arrière-plan (onglet masqué, écran verrouillé) : aucun réseau,
    // puis rattrapage immédiat au retour si les données sont périmées.
    let timer = null;
    const refresh = async () => {
      await fetchBookings(true);
      renderCalendarEvents();
    };
    const start = () => {
      clearInterval(timer);
      timer = setInterval(refresh, FETCH_INTERVAL_MS);
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        clearInterval(timer);
        timer = null;
      } else {
        if (Date.now() - lastFetch >= FETCH_INTERVAL_MS) refresh();
        start();
      }
    });
    if (!document.hidden) start();
  }

  document.addEventListener("DOMContentLoaded", init);

  window.CalCom = {
    fetchBookings,
    renderCalendarEvents,
    invalidate: () => { cachedBookings = null; lastFetch = 0; },
  };
})();
