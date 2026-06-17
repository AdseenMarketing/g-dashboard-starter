/* ==================================================================
   G-Dashboard — Section "Opérations SEO" (intégrée dans l'onglet Adseen)
   --------------------------------------------------------------------
   Rendu :
     • Résumé toujours visible dans .seo__content au-dessus des projets
       (HealthDonut + KPIs + table wp-autopilot + cartes geo-full)
     • Clic sur une site row → modal détail
         · service_type "wp-autopilot" : 4 workflows + 4 modules
         · service_type "geo-full"     : score GEO + 3 listes de tâches
     • Clic sur "Inbox" → modal inbox avec filtre par site
   Données : DATA.adseen_seo.sites (mockées). Wiring n8n réel = plus tard.
   ================================================================== */

(function () {
  // -------- utilitaires DOM légers --------
  const host   = () => document.querySelector('.universe[data-universe="adseen"] .seo__content');
  const modal  = () => document.getElementById("seo-modal-backdrop");
  const modalBody = () => document.querySelector("#seo-modal .seo-modal__body");
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  const fmtDateTime = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return d.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  };
  const fmtMonth = (ym) => {
    if (!ym) return "—";
    const [y, m] = ym.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
  };
  const sites = () => (DATA.adseen_seo?.sites || []);
  const findSite = (slug) => sites().find((s) => s.slug === slug);

  // ==================================================================
  //  SVG / Composants visuels (inchangés depuis v1)
  // ==================================================================

  function svgHealthDonut(counts, size = 132) {
    const total = (counts.ok || 0) + (counts.warn || 0) + (counts.err || 0) + (counts.off || 0);
    const r = size / 2 - 8;
    const cx = size / 2, cy = size / 2;
    const C = 2 * Math.PI * r;
    const palette = { ok: "var(--green)", warn: "var(--amber)", err: "var(--red)", off: "var(--ink-faint)" };
    if (total === 0) {
      return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--line)" stroke-width="10"/>
      </svg>`;
    }
    let offset = 0;
    const segs = ["ok", "warn", "err", "off"].map((k) => {
      const v = counts[k] || 0;
      if (v === 0) return "";
      const len = (v / total) * C;
      const dash = `${len} ${C - len}`;
      const s = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
                   stroke="${palette[k]}" stroke-width="10"
                   stroke-dasharray="${dash}"
                   stroke-dashoffset="${-offset}"
                   transform="rotate(-90 ${cx} ${cy})" />`;
      offset += len;
      return s;
    }).join("");
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-donut">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--line)" stroke-width="10"/>
      ${segs}
      <text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central"
            font-family="var(--font-display)" font-size="22" fill="var(--ink)"
            style="letter-spacing:0.04em">${total}</text>
      <text x="${cx}" y="${cy + 18}" text-anchor="middle"
            font-family="var(--font-mono)" font-size="9" fill="var(--ink-soft)"
            style="letter-spacing:0.18em">WORKFLOWS</text>
    </svg>`;
  }

  function svgSparkline(executions) {
    const palette = { success: "var(--green)", error: "var(--red)", other: "var(--ink-faint)" };
    return `<div class="seo-spark">${
      executions.map((s) => `<span class="seo-spark__cell" style="background:${palette[s] || palette.other}"></span>`).join("")
    }</div>`;
  }

  function svgActivityBars(executions) {
    const heights = { success: 100, error: 60, other: 30 };
    const colors  = { success: "var(--green)", error: "var(--red)", other: "var(--ink-faint)" };
    return `<div class="seo-bars">${
      executions.map((s) => `
        <div class="seo-bars__col">
          <div class="seo-bars__bar" style="height:${heights[s] || 30}%;background:${colors[s] || colors.other}"></div>
        </div>`).join("")
    }</div>`;
  }

  function svgTrendCurve(history, width = 280, height = 80) {
    if (!history || history.length < 2) {
      return `<div class="seo-trend-empty">Pas assez de données.</div>`;
    }
    const vals = history.map(h => h.brandCitationsPct);
    const maxV = Math.max(...vals, 1);
    const minV = 0;
    const range = Math.max(1, maxV - minV);
    const pts = history.map((h, i) => {
      const x = (i / (history.length - 1)) * (width - 16) + 8;
      const y = height - 12 - ((h.brandCitationsPct - minV) / range) * (height - 24);
      return [x, y];
    });
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const cx = (x0 + x1) / 2;
      d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
    }
    const fillD = d + ` L ${pts[pts.length - 1][0]} ${height} L ${pts[0][0]} ${height} Z`;
    const labels = history.map((h, i) => {
      const x = (i / (history.length - 1)) * (width - 16) + 8;
      return `<text x="${x}" y="${height - 1}" text-anchor="middle"
              font-family="var(--font-mono)" font-size="8" fill="var(--ink-faint)"
              style="letter-spacing:0.08em">${fmtMonth(h.month).toUpperCase()}</text>`;
    }).join("");
    const dots = pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.5" fill="var(--cyan)"/>`).join("");
    return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" class="seo-trend">
      <defs>
        <linearGradient id="seoTrendFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stop-color="var(--cyan)" stop-opacity="0.4"/>
          <stop offset="100%" stop-color="var(--cyan)" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <path d="${fillD}" fill="url(#seoTrendFill)"/>
      <path d="${d}" fill="none" stroke="var(--cyan)" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round"
            style="filter: drop-shadow(0 0 4px var(--glow));"/>
      ${dots}
      ${labels}
    </svg>`;
  }

  function svgGeoDonut(score, target, size = 180) {
    const r = size / 2 - 14;
    const cx = size / 2, cy = size / 2;
    const C = 2 * Math.PI * r;
    const pct = Math.max(0, Math.min(100, (score / target) * 100));
    const len = (pct / 100) * C;
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="hud-donut">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--line)" stroke-width="12"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
              stroke="var(--cyan)" stroke-width="12"
              stroke-dasharray="${len} ${C - len}"
              stroke-dashoffset="0"
              transform="rotate(-90 ${cx} ${cy})"
              style="filter: drop-shadow(0 0 6px var(--glow));"/>
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" dominant-baseline="central"
            font-family="var(--font-display)" font-size="44" fill="var(--ink)"
            style="letter-spacing:0.02em">${score}</text>
      <text x="${cx}" y="${cy + 24}" text-anchor="middle"
            font-family="var(--font-mono)" font-size="10" fill="var(--ink-soft)"
            style="letter-spacing:0.18em">SCORE GEO</text>
    </svg>`;
  }

  function statusPill(status, label) {
    const lbl = label || ({ ok: "OK", warn: "À surveiller", err: "Erreur", off: "Inactif" }[status] || status);
    return `<span class="seo-pill seo-pill--${status}"><span class="seo-pill__dot"></span>${esc(lbl)}</span>`;
  }

  function workflowIcon(kind) {
    const icons = {
      file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
      chart:'<line x1="3" y1="20" x2="21" y2="20"/><polyline points="5 17 9 12 13 14 19 6"/>',
      sparkles:'<path d="M12 3l1.8 4.7L18 9l-4.2 1.3L12 15l-1.8-4.7L6 9l4.2-1.3z"/><path d="M19 14l.9 2.3L22 17l-2.1.7L19 20l-.9-2.3L16 17l2.1-.7z" opacity="0.6"/>',
      link: '<path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 1 0-7.07-7.07l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/>'
    };
    return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
      class="seo-wficon">${icons[kind] || icons.file}</svg>`;
  }

  function impactPill(impact) {
    const labels = { high: "Impact fort", medium: "Impact moyen", low: "Impact faible" };
    return `<span class="seo-impact seo-impact--${impact}">${labels[impact] || impact}</span>`;
  }

  // ==================================================================
  //  Agrégations
  // ==================================================================

  function aggregateHealth() {
    const counts = { ok: 0, warn: 0, err: 0, off: 0 };
    sites().forEach((s) => (s.workflows || []).forEach((w) => { counts[w.status] = (counts[w.status] || 0) + 1; }));
    return counts;
  }

  function aggregateKpis() {
    const ss = sites();
    let humanTasks = 0;
    ss.forEach((s) => {
      if (s.service_type === "wp-autopilot") {
        humanTasks += (s.wp_summary?.draftsAwaitingReview || 0);
        humanTasks += (s.wp_summary?.blockedQa || 0);
        humanTasks += (s.perf_summary?.refreshQueue?.length || 0);
      } else if (s.service_type === "geo-full") {
        Object.values(s.geo_pilot?.tiers || {}).forEach(t => {
          humanTasks += (t.tasks || []).filter(x => !x.done).length;
        });
      }
    });
    const totalWfs = ss.reduce((a, s) => a + (s.workflows?.length || 0), 0);
    const healthy = aggregateHealth().ok;
    const healthPct = totalWfs ? Math.round((healthy / totalWfs) * 100) : 0;
    return { clients: ss.length, automations: totalWfs, healthPct, humanTasks };
  }

  // ==================================================================
  //  VUE — Résumé "Opérations SEO" (toujours visible dans l'onglet Adseen)
  // ==================================================================

  function renderSummary() {
    if (!DATA.adseen_seo || !host()) return;

    const wpSites  = sites().filter((s) => s.service_type === "wp-autopilot");
    const geoSites = sites().filter((s) => s.service_type === "geo-full");

    host().innerHTML = `
      ${wpSites.length ? `
        <div class="panel">
          <div class="panel__title">WP Autopilot
            <span class="count">${wpSites.length} site${wpSites.length > 1 ? "s" : ""}</span>
          </div>
          <div class="seo-wp-table">
            <div class="seo-wp-row seo-wp-row--head">
              <div>Site</div><div>Workflows</div><div>Drafts</div><div>Refresh</div><div>AI %</div><div>Activité 7j</div>
            </div>
            ${wpSites.map(s => `
              <button class="seo-wp-row" data-seo-site="${s.slug}">
                <div class="seo-wp-row__name">${esc(s.display_name)}</div>
                <div>${s.workflows.map(w => `<span class="seo-mini-dot seo-mini-dot--${w.status}" title="${esc(w.name)}"></span>`).join("")}</div>
                <div><b>${s.wp_summary.draftsAwaitingReview}</b><span class="seo-row-sub">${s.wp_summary.blockedQa ? ` · ${s.wp_summary.blockedQa} QA` : ""}</span></div>
                <div><b>${s.perf_summary.refreshQueue.length}</b><span class="seo-row-sub"> articles</span></div>
                <div><b>${s.ai_citations.currentMonth.brandCitationsPct}%</b>${s.ai_citations.previousMonth ? `<span class="seo-row-delta ${s.ai_citations.currentMonth.brandCitationsPct >= s.ai_citations.previousMonth.brandCitationsPct ? "up" : "down"}">${s.ai_citations.currentMonth.brandCitationsPct - s.ai_citations.previousMonth.brandCitationsPct >= 0 ? "+" : ""}${s.ai_citations.currentMonth.brandCitationsPct - s.ai_citations.previousMonth.brandCitationsPct}</span>` : ""}</div>
                <div>${svgSparkline(s.workflows[0]?.executions7d || [])}</div>
              </button>
            `).join("")}
          </div>
        </div>
      ` : ""}

      ${geoSites.length ? `
        <div class="panel">
          <div class="panel__title">GEO — Pilote
            <span class="count">${geoSites.length} site${geoSites.length > 1 ? "s" : ""}</span>
          </div>
          <div class="seo-geo-grid">
            ${geoSites.map(s => {
              const sc = s.geo_pilot.score;
              const pendingW1 = (s.geo_pilot.tiers.week1?.tasks || []).filter(t => !t.done).length;
              return `
                <button class="seo-geo-card" data-seo-site="${s.slug}">
                  <div class="seo-geo-card__head">
                    <div class="seo-geo-card__name">${esc(s.display_name)}</div>
                    <div class="seo-geo-card__score">${sc.current}<span class="seo-geo-card__target">/${sc.target}</span></div>
                  </div>
                  <div class="progress">
                    <div class="progress__bar"><div class="progress__fill" style="width:${(sc.current / sc.target) * 100}%"></div></div>
                  </div>
                  <div class="seo-geo-card__foot">
                    <span class="seo-row-sub">Semaine 1 :</span> <b>${pendingW1}</b> en attente
                  </div>
                </button>`;
            }).join("")}
          </div>
        </div>
      ` : ""}
    `;

    bindSummaryHandlers();
  }

  function bindSummaryHandlers() {
    host().querySelectorAll("[data-seo-site]").forEach(el => {
      el.addEventListener("click", () => openSiteModal(el.dataset.seoSite));
    });
    const inboxBtn = document.getElementById("seo-open-inbox");
    if (inboxBtn) inboxBtn.addEventListener("click", () => openInboxModal());
    const inboxLink = document.getElementById("seo-open-inbox-link");
    if (inboxLink) inboxLink.addEventListener("click", (e) => { e.preventDefault(); openInboxModal(); });
  }

  // ==================================================================
  //  MODAL — Inbox / Site detail
  // ==================================================================

  function openModal(html) {
    modalBody().innerHTML = html;
    modal().classList.add("is-open");
  }
  function closeModal() {
    modal().classList.remove("is-open");
  }

  function openInboxModal(slugFilter = null) {
    const items = collectInboxItems();
    const ss = sites();

    const kindMeta = {
      draft:   { label: "BROUILLON",  color: "var(--cyan)" },
      qa:      { label: "QA",         color: "var(--red)" },
      refresh: { label: "REFRESH",    color: "var(--amber)" },
      "ai-gap":{ label: "IA",         color: "var(--azure)" },
      geo:     { label: "GEO",        color: "var(--cyan)" }
    };
    const filtered = slugFilter ? items.filter(i => i.site.slug === slugFilter) : items;

    const html = `
      <div class="seo-modal__head">
        <div class="seo-modal__title">Inbox</div>
        <div class="seo-modal__subtitle">Toutes les actions humaines en attente</div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">Filtrer par site</div>
        <div class="seo-chips">
          <button class="seo-chip ${!slugFilter ? "is-active" : ""}" data-filter="">Tous (${items.length})</button>
          ${ss.map(s => `<button class="seo-chip ${slugFilter === s.slug ? "is-active" : ""}" data-filter="${s.slug}">${esc(s.display_name)} (${items.filter(i => i.site.slug === s.slug).length})</button>`).join("")}
        </div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">À traiter (${filtered.length})</div>
        ${filtered.length === 0 ? `<div class="today__empty">Aucune action en attente.</div>` : `
          <div class="seo-inbox-list">
            ${filtered.map(i => `
              <div class="seo-inbox-item">
                <span class="seo-inbox-kind" style="--c:${kindMeta[i.kind].color}">${kindMeta[i.kind].label}</span>
                <div class="seo-inbox-body">
                  <div class="seo-inbox-label">${i.link ? `<a href="${esc(i.link)}" target="_blank" rel="noreferrer">${esc(i.label)}</a>` : esc(i.label)}</div>
                  <div class="seo-inbox-sub">${esc(i.site.display_name)} · ${esc(i.sub)}</div>
                </div>
              </div>`).join("")}
          </div>`}
      </div>
    `;
    openModal(html);

    // Bind chip filters (re-open modal with filter)
    modalBody().querySelectorAll("[data-filter]").forEach(c => {
      c.addEventListener("click", () => openInboxModal(c.dataset.filter || null));
    });
  }

  function collectInboxItems() {
    const items = [];
    sites().forEach((s) => {
      if (s.service_type === "wp-autopilot") {
        (s.wp_summary.recentDrafts || []).forEach(d => items.push({
          kind: "draft", site: s, label: d.title,
          sub: `Brouillon · modifié ${fmtDateTime(d.modifiedAt)}`,
          link: d.editUrl
        }));
        if (s.wp_summary.blockedQa > 0) {
          items.push({ kind: "qa", site: s,
            label: `${s.wp_summary.blockedQa} article${s.wp_summary.blockedQa > 1 ? "s" : ""} bloqué${s.wp_summary.blockedQa > 1 ? "s" : ""} en QA`,
            sub: "Erreurs de validation à corriger" });
        }
        (s.perf_summary.refreshQueue || []).slice(0, 5).forEach(r => items.push({
          kind: "refresh", site: s, label: r.title,
          sub: `Position ${r.currentPosition} · ${r.reason}`
        }));
        (s.ai_citations.topMissedQuestions || []).slice(0, 3).forEach(q => items.push({
          kind: "ai-gap", site: s, label: q.question,
          sub: `Manqué par : ${q.engines.join(", ")}`
        }));
      } else if (s.service_type === "geo-full") {
        Object.entries(s.geo_pilot.tiers).forEach(([tierKey, tier]) => {
          (tier.tasks || []).filter(t => !t.done).slice(0, 5).forEach(t => items.push({
            kind: "geo", site: s, label: t.title,
            sub: `${tier.label} · effort ${t.effort}`,
            taskId: t.id, tierKey
          }));
        });
      }
    });
    return items;
  }

  function openSiteModal(slug) {
    const s = findSite(slug);
    if (!s) return;
    const html = s.service_type === "wp-autopilot" ? renderWpDetail(s) : renderGeoDetail(s);
    openModal(html);
    bindModalHandlers(s);
  }

  function bindModalHandlers(s) {
    modalBody().querySelectorAll(".seo-task").forEach(row => {
      row.addEventListener("click", () => {
        const tierKey = row.dataset.tier, taskId = row.dataset.task;
        const task = s.geo_pilot.tiers[tierKey].tasks.find(t => t.id === taskId);
        if (!task) return;
        task.done = !task.done;
        if (task.done) task.completedAt = (new Date()).toISOString().slice(0, 10);
        else delete task.completedAt;
        const key = `gd:seo-task:${taskId}`;
        if (task.done) localStorage.setItem(key, task.completedAt);
        else localStorage.removeItem(key);
        // Re-render the modal content + refresh summary KPIs
        openSiteModal(s.slug);
        renderSummary();
      });
    });
  }

  // ==================================================================
  //  Vues détail (rendues dans le modal)
  // ==================================================================

  function renderWpDetail(s) {
    return `
      <div class="seo-modal__head">
        <div class="seo-modal__title">${esc(s.display_name)}</div>
        <div class="seo-modal__subtitle">WP Autopilot · <a href="${esc(s.site_url)}" target="_blank" rel="noreferrer" class="seo-link">${esc(s.site_url)}</a></div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">Workflows n8n (${s.workflows.length})</div>
        <div class="seo-wf-grid">
          ${s.workflows.map(w => `
            <div class="seo-wf">
              <div class="seo-wf__head">
                ${workflowIcon(w.icon)}
                <div class="seo-wf__name">${esc(w.name)}</div>
                ${statusPill(w.status)}
              </div>
              <div class="seo-wf__activity">${svgActivityBars(w.executions7d)}</div>
              <div class="seo-wf__stats">
                <div><b>${w.successCount}</b> ✓</div>
                <div><b>${w.errorCount}</b> ✗</div>
                <div class="seo-wf__last">${w.lastRunAt ? "Dernier : " + fmtDateTime(w.lastRunAt) : "Jamais lancé"}</div>
              </div>
            </div>`).join("")}
        </div>
      </div>

      <div class="seo-modules-grid">
        ${moduleProduction(s.wp_summary)}
        ${modulePerformance(s.perf_summary)}
      </div>

      <div class="seo-modules-grid">
        ${moduleAIVisibility(s.ai_citations)}
        ${moduleActionQueue(s)}
      </div>
    `;
  }

  function moduleProduction(wp) {
    const delta = wp.publishedThisMonth - wp.publishedLastMonth;
    return `
      <div class="panel">
        <div class="panel__title">Production
          <span class="count">${wp.publishedThisMonth} ce mois</span>
        </div>
        <div class="seo-prod__kpi">
          <div class="seo-prod__big">${wp.publishedThisMonth}<span class="seo-prod__delta ${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "+" : ""}${delta}</span></div>
          <div class="seo-row-sub">articles publiés (mois dernier : ${wp.publishedLastMonth})</div>
        </div>
        <div class="seo-prod__lines">
          <div class="seo-prod__line"><span>Brouillons à valider</span><b>${wp.draftsAwaitingReview}</b></div>
          <div class="seo-prod__line"><span>Bloqués en QA</span><b style="${wp.blockedQa > 0 ? "color:var(--red)" : ""}">${wp.blockedQa}</b></div>
        </div>
        ${wp.recentDrafts && wp.recentDrafts.length ? `
          <div class="seo-modules-sublabel">Derniers brouillons</div>
          <div class="seo-prod__drafts">
            ${wp.recentDrafts.map(d => `
              <a href="${esc(d.editUrl)}" target="_blank" rel="noreferrer" class="seo-draft">
                <div class="seo-draft__title">${esc(d.title)}</div>
                <div class="seo-draft__meta">${fmtDateTime(d.modifiedAt)}</div>
              </a>`).join("")}
          </div>` : ""}
      </div>`;
  }

  function modulePerformance(perf) {
    const j14 = perf.avgPositionJ14, j28 = perf.avgPositionJ28;
    const trend = (j14 != null && j28 != null) ? j14 - j28 : null;
    return `
      <div class="panel">
        <div class="panel__title">Performance
          <span class="count">${perf.trackedArticles} articles suivis</span>
        </div>
        <div class="seo-perf__row">
          <div><div class="seo-prod__big">${j28 != null ? j28.toFixed(1) : "—"}</div><div class="seo-row-sub">Position moy. J28</div></div>
          <div><div class="seo-prod__big">${j14 != null ? j14.toFixed(1) : "—"}<span class="seo-prod__delta ${trend != null && trend < 0 ? "up" : "down"}">${trend != null ? (trend >= 0 ? "+" : "") + trend.toFixed(1) : ""}</span></div><div class="seo-row-sub">Position moy. J14</div></div>
        </div>
        <div class="seo-prod__lines">
          <div class="seo-prod__line"><span>À rafraîchir</span><b>${perf.needsRefresh}</b></div>
        </div>
        ${perf.topKeywords && perf.topKeywords.length ? `
          <div class="seo-modules-sublabel">Top 5 mots-clés</div>
          <div class="seo-kw">
            ${perf.topKeywords.map(k => `
              <div class="seo-kw__row">
                <div class="seo-kw__pos">#${k.position}</div>
                <div class="seo-kw__kw">${esc(k.keyword)}</div>
                <div class="seo-kw__clicks">${k.clicks}<span class="seo-row-sub">clics</span></div>
              </div>`).join("")}
          </div>` : ""}
      </div>`;
  }

  function moduleAIVisibility(ai) {
    const cur = ai.currentMonth, prev = ai.previousMonth;
    const delta = prev ? cur.brandCitationsPct - prev.brandCitationsPct : 0;
    return `
      <div class="panel">
        <div class="panel__title">Visibilité IA
          <span class="count">${cur.runs} requêtes / mois</span>
        </div>
        <div class="seo-prod__kpi">
          <div class="seo-prod__big">${cur.brandCitationsPct}%${prev ? `<span class="seo-prod__delta ${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "+" : ""}${delta}</span>` : ""}</div>
          <div class="seo-row-sub">Citations marque · ${fmtMonth(cur.month)}</div>
        </div>
        ${svgTrendCurve(ai.history)}
        <div class="seo-modules-sublabel">Par moteur</div>
        <div class="seo-engines">
          ${ai.perEngine.map(e => `
            <div class="seo-engine">
              <div class="seo-engine__head"><span>${esc(e.engine)}</span><b>${e.pct}%</b></div>
              <div class="progress__bar"><div class="progress__fill" style="width:${e.pct}%"></div></div>
            </div>`).join("")}
        </div>
        ${ai.topMissedQuestions && ai.topMissedQuestions.length ? `
          <div class="seo-modules-sublabel">Questions non citées</div>
          <ul class="seo-missed">
            ${ai.topMissedQuestions.map(q => `<li>${esc(q.question)} <span class="seo-row-sub">— ${esc(q.engines.join(", "))}</span></li>`).join("")}
          </ul>` : ""}
      </div>`;
  }

  function moduleActionQueue(s) {
    const drafts = s.wp_summary.draftsAwaitingReview;
    const qa     = s.wp_summary.blockedQa;
    const refresh= s.perf_summary.refreshQueue.length;
    const aiGaps = s.ai_citations.topMissedQuestions.length;
    return `
      <div class="panel">
        <div class="panel__title">File d'actions
          <span class="count">${drafts + qa + refresh + aiGaps} en attente</span>
        </div>
        <div class="seo-queue">
          <div class="seo-queue__box"><div class="seo-queue__num">${drafts}</div><div class="seo-queue__lbl">brouillons à valider</div></div>
          <div class="seo-queue__box"><div class="seo-queue__num ${qa > 0 ? "danger" : ""}">${qa}</div><div class="seo-queue__lbl">QA bloqués</div></div>
          <div class="seo-queue__box"><div class="seo-queue__num">${refresh}</div><div class="seo-queue__lbl">refresh queue</div></div>
          <div class="seo-queue__box"><div class="seo-queue__num">${aiGaps}</div><div class="seo-queue__lbl">opportunités IA</div></div>
        </div>
      </div>`;
  }

  function renderGeoDetail(s) {
    const sc = s.geo_pilot.score;
    return `
      <div class="seo-modal__head">
        <div class="seo-modal__title">${esc(s.display_name)}</div>
        <div class="seo-modal__subtitle">Pilote GEO · <a href="${esc(s.site_url)}" target="_blank" rel="noreferrer" class="seo-link">${esc(s.site_url)}</a></div>
      </div>

      <div class="modal__section">
        <div class="modal__section-title">Progression GEO (${sc.current} / ${sc.target})</div>
        <div class="seo-geo-panel">
          <div>${svgGeoDonut(sc.current, sc.target)}</div>
          <div class="seo-geo-stats">
            <div class="seo-geo-stat"><div class="seo-geo-stat__num">${sc.start}</div><div class="seo-geo-stat__lbl">Départ</div></div>
            <div class="seo-geo-stat seo-geo-stat--cur"><div class="seo-geo-stat__num">${sc.current}</div><div class="seo-geo-stat__lbl">Actuel</div></div>
            <div class="seo-geo-stat"><div class="seo-geo-stat__num">${sc.projected}</div><div class="seo-geo-stat__lbl">Projeté</div></div>
            <div class="seo-geo-stat"><div class="seo-geo-stat__num">${sc.target}</div><div class="seo-geo-stat__lbl">Objectif</div></div>
          </div>
        </div>
      </div>

      ${Object.entries(s.geo_pilot.tiers).map(([tierKey, tier]) => {
        const done = tier.tasks.filter(t => t.done).length;
        return `
          <div class="modal__section">
            <div class="modal__section-title">${esc(tier.label)} (${done} / ${tier.tasks.length})</div>
            <div class="seo-tasks">
              ${tier.tasks.map(t => `
                <div class="seo-task ${t.done ? "is-done" : ""}" data-tier="${tierKey}" data-task="${t.id}">
                  <div class="seo-task__check"></div>
                  <div class="seo-task__body">
                    <div class="seo-task__title">${esc(t.title)}</div>
                    <div class="seo-task__meta">
                      ${impactPill(t.impact)}
                      <span class="seo-effort">effort ${t.effort}</span>
                      ${(t.categories || []).map(c => `<span class="seo-cat">${esc(c)}</span>`).join("")}
                      ${t.done && t.completedAt ? `<span class="seo-row-sub">terminé ${t.completedAt}</span>` : ""}
                    </div>
                  </div>
                </div>`).join("")}
            </div>
          </div>`;
      }).join("")}
    `;
  }

  // ==================================================================
  //  Re-hydratation localStorage (au boot)
  // ==================================================================

  function hydrateFromLocalStorage() {
    sites().forEach(s => {
      if (s.service_type !== "geo-full") return;
      Object.values(s.geo_pilot.tiers).forEach(tier => {
        (tier.tasks || []).forEach(t => {
          const v = localStorage.getItem(`gd:seo-task:${t.id}`);
          if (v) { t.done = true; t.completedAt = v; }
        });
      });
    });
  }

  // ==================================================================
  //  Init
  // ==================================================================

  function init() {
    if (!DATA.adseen_seo) return;
    hydrateFromLocalStorage();
    renderSummary();

    // Fermeture modal : clic backdrop + bouton + Escape
    const close = document.getElementById("seo-modal-close");
    if (close) close.addEventListener("click", closeModal);
    if (modal()) {
      modal().addEventListener("click", (e) => {
        if (e.target === e.currentTarget) closeModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal().classList.contains("is-open")) closeModal();
    });
  }

  window.SEO = { renderSummary, openSiteModal, openInboxModal };

  document.addEventListener("DOMContentLoaded", init);
})();
