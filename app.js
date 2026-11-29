/* ==================================================================
   G-Dashboard — logique d'application
   ==================================================================
   Architecture rapide :
     • DATA (data.js) = état de référence (édité à la main)
     • localStorage   = état dynamique (cases cochées, pas du jour, etc.)
     • Render*()      = fonctions qui peignent le DOM à partir des deux

   Clés localStorage utilisées :
     gd:task:<taskId>         "1" si tâche cochée
     gd:habit:<date>:<id>     "1" si habitude tenue ce jour-là
     gd:steps:<date>          nombre de pas
     gd:quran:pages           override de pagesRead
     gd:fast:<date>           "1" si jeûné ce jour-là
   ================================================================== */

// ---------------- utilitaires ----------------
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const LS = {
  get(key)        { return localStorage.getItem(key); },
  set(key, val)   { localStorage.setItem(key, val); },
  del(key)        { localStorage.removeItem(key); },
  has(key)        { return localStorage.getItem(key) !== null; },
  keys(prefix)    { return Object.keys(localStorage).filter(k => k.startsWith(prefix)); }
};

const pad2 = n => String(n).padStart(2, "0");
const fmtDateISO = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const today    = () => fmtDateISO(new Date());
const dateFR   = (iso) => {
  const [y, m, day] = iso.split("-").map(Number);
  const d = new Date(y, m - 1, day);
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
};
const daysAgoISO = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return fmtDateISO(d); };

// Renvoie -1 si due < aujourd'hui, 0 si =, +1 si à venir, null si pas de date
const dueState = (due) => {
  if (!due) return null;
  const t = today();
  if (due < t) return -1;
  if (due === t) return 0;
  return 1;
};

const statusLabel = (s) => ({ ok: "OK", watch: "À surveiller", blocked: "Bloqué" }[s] || s);

// ============================================================
//   DATES — Conversion FR <-> ISO (JJ/MM/AAAA <-> AAAA-MM-JJ)
// ------------------------------------------------------------
//   Les dates sont STOCKÉES en ISO (AAAA-MM-JJ) mais AFFICHÉES
//   dans les formulaires en français (JJ/MM/AAAA).
//   Fonctions globales utilisées par app.js ET business.js.
// ============================================================
function frToISO(s) {
  if (s == null) return null;
  s = String(s).trim();
  if (!s) return null;
  // Déjà ISO ?
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2,"0")}-${m[3].padStart(2,"0")}`;
  // FR : JJ/MM/AAAA ou JJ-MM-AAAA (année 2 ou 4 chiffres)
  m = s.match(/^(\d{1,2})[\/\-\. ](\d{1,2})[\/\-\. ](\d{2,4})$/);
  if (!m) return null;
  let [, d, mo, y] = m;
  if (y.length === 2) y = "20" + y;
  return `${y}-${mo.padStart(2,"0")}-${d.padStart(2,"0")}`;
}
function isoToFR(s) {
  if (!s) return "";
  const m = String(s).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return s;
  return `${m[3].padStart(2,"0")}/${m[2].padStart(2,"0")}/${m[1]}`;
}

// ============================================================
//   PROJECTS — CRUD storage layer
// ------------------------------------------------------------
//   gd:proj:<universe>:user       Array de projets ajoutés
//   gd:proj:<universe>:deleted    IDs de projets data.js masqués
//   gd:proj:<universe>:edits      {id: patchObject}
//   gd:proj:<universe>:order      Array d'IDs (ordre custom)
//   Les data.js originaux ne sont JAMAIS modifiés.
// ============================================================

const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const LSjson = {
  get(key, def) { try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? def; } catch { return def; } },
  set(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
};

function getProjects(universe) {
  const refs = (DATA.universes[universe]?.projects || []);
  const user    = LSjson.get(`gd:proj:${universe}:user`, []);
  const deleted = new Set(LSjson.get(`gd:proj:${universe}:deleted`, []));
  const edits   = LSjson.get(`gd:proj:${universe}:edits`, {});
  const order   = LSjson.get(`gd:proj:${universe}:order`, []);

  let all = [...refs.filter(p => !deleted.has(p.id)), ...user]
    .map(p => edits[p.id] ? { ...p, ...edits[p.id] } : p);

  if (order.length) {
    const idxMap = new Map(order.map((id, i) => [id, i]));
    all = all.sort((a, b) => {
      const ai = idxMap.has(a.id) ? idxMap.get(a.id) : 9999;
      const bi = idxMap.has(b.id) ? idxMap.get(b.id) : 9999;
      return ai - bi;
    });
  }
  return all;
}

function isReferenceProject(universe, id) {
  return (DATA.universes[universe]?.projects || []).some(p => p.id === id);
}

function saveProject(universe, project, isNew) {
  if (isNew) {
    if (!project.id) project.id = uid("proj");
    const user = LSjson.get(`gd:proj:${universe}:user`, []);
    user.push(project);
    LSjson.set(`gd:proj:${universe}:user`, user);
  } else {
    if (isReferenceProject(universe, project.id)) {
      const edits = LSjson.get(`gd:proj:${universe}:edits`, {});
      edits[project.id] = project;
      LSjson.set(`gd:proj:${universe}:edits`, edits);
    } else {
      const user = LSjson.get(`gd:proj:${universe}:user`, []);
      const idx = user.findIndex(p => p.id === project.id);
      if (idx >= 0) user[idx] = project; else user.push(project);
      LSjson.set(`gd:proj:${universe}:user`, user);
    }
  }
}

function deleteProject(universe, id) {
  if (isReferenceProject(universe, id)) {
    const del = LSjson.get(`gd:proj:${universe}:deleted`, []);
    if (!del.includes(id)) del.push(id);
    LSjson.set(`gd:proj:${universe}:deleted`, del);
  } else {
    const user = LSjson.get(`gd:proj:${universe}:user`, []);
    LSjson.set(`gd:proj:${universe}:user`, user.filter(p => p.id !== id));
  }
  const edits = LSjson.get(`gd:proj:${universe}:edits`, {});
  delete edits[id];
  LSjson.set(`gd:proj:${universe}:edits`, edits);
}

function reorderProjects(universe, orderArr) {
  LSjson.set(`gd:proj:${universe}:order`, orderArr);
}

// Tasks helpers (les tâches sont nichées dans project.tasks)
function addTaskToProject(universe, projectId, taskPatch) {
  const project = getProjects(universe).find(p => p.id === projectId);
  if (!project) return null;
  const newTask = { id: uid("task"), ...taskPatch };
  const updated = { ...project, tasks: [...(project.tasks || []), newTask] };
  saveProject(universe, updated, false);
  return newTask;
}
function updateTaskInProject(universe, projectId, taskId, patch) {
  const project = getProjects(universe).find(p => p.id === projectId);
  if (!project) return;
  const tasks = (project.tasks || []).map(t => t.id === taskId ? { ...t, ...patch } : t);
  saveProject(universe, { ...project, tasks }, false);
}
function deleteTaskFromProject(universe, projectId, taskId) {
  const project = getProjects(universe).find(p => p.id === projectId);
  if (!project) return;
  const tasks = (project.tasks || []).filter(t => t.id !== taskId);
  saveProject(universe, { ...project, tasks }, false);
}

// ============================================================
//   COURSES — Formations / cours suivis (univers Personnel)
// ------------------------------------------------------------
//   gd:courses:list   Array de cours (objets complets)
//   Chaque cours : { id, name, category, icon, totalLessons,
//                    completedLessons, url, notes }
// ============================================================
function getCourses() {
  return LSjson.get("gd:courses:list", []);
}
function saveCourse(course, isNew) {
  const list = getCourses();
  if (isNew) {
    if (!course.id) course.id = uid("course");
    list.push(course);
  } else {
    const idx = list.findIndex(c => c.id === course.id);
    if (idx >= 0) list[idx] = course; else list.push(course);
  }
  LSjson.set("gd:courses:list", list);
}
function deleteCourse(id) {
  const list = getCourses().filter(c => c.id !== id);
  LSjson.set("gd:courses:list", list);
}
function incrementCourseProgress(id, delta = 1) {
  const list = getCourses();
  const c = list.find(x => x.id === id);
  if (!c) return;
  c.completedLessons = Math.max(0, Math.min(c.totalLessons || 0, (c.completedLessons || 0) + delta));
  LSjson.set("gd:courses:list", list);
}

// ============================================================
//   HABITS — CRUD storage layer
// ------------------------------------------------------------
//   gd:habits:user       Array d'habitudes ajoutées
//   gd:habits:deleted    IDs d'habitudes data.js masquées
//   gd:habits:edits      {id: patchObject}
// ============================================================
function getHabits() {
  const refs = (DATA.personal?.habits || []);
  const user = LSjson.get("gd:habits:user", []);
  const deleted = new Set(LSjson.get("gd:habits:deleted", []));
  const edits = LSjson.get("gd:habits:edits", {});
  return [...refs.filter(h => !deleted.has(h.id)), ...user]
    .map(h => edits[h.id] ? { ...h, ...edits[h.id] } : h);
}
function isReferenceHabit(id) {
  return (DATA.personal?.habits || []).some(h => h.id === id);
}
function saveHabit(habit, isNew) {
  if (isNew) {
    if (!habit.id) habit.id = uid("habit");
    const list = LSjson.get("gd:habits:user", []);
    list.push(habit);
    LSjson.set("gd:habits:user", list);
  } else {
    if (isReferenceHabit(habit.id)) {
      const edits = LSjson.get("gd:habits:edits", {});
      edits[habit.id] = habit;
      LSjson.set("gd:habits:edits", edits);
    } else {
      const list = LSjson.get("gd:habits:user", []);
      const idx = list.findIndex(h => h.id === habit.id);
      if (idx >= 0) list[idx] = habit; else list.push(habit);
      LSjson.set("gd:habits:user", list);
    }
  }
}
function deleteHabit(id) {
  if (isReferenceHabit(id)) {
    const del = LSjson.get("gd:habits:deleted", []);
    if (!del.includes(id)) del.push(id);
    LSjson.set("gd:habits:deleted", del);
  } else {
    const list = LSjson.get("gd:habits:user", []);
    LSjson.set("gd:habits:user", list.filter(h => h.id !== id));
  }
  const edits = LSjson.get("gd:habits:edits", {});
  delete edits[id];
  LSjson.set("gd:habits:edits", edits);
}


// ---------------- état dérivé ----------------
function allProjects() {
  return ["adseen", "hindi"].flatMap(univ =>
    getProjects(univ).map(p => ({ ...p, _universe: univ }))
  );
}
function isTaskDone(taskId) { return LS.get(`gd:task:${taskId}`) != null; }
// On stocke la DATE de complétion (ISO) au lieu d'un simple "1"
// → permet d'afficher "Fait aujourd'hui" et de garder une trace temporelle.
function setTaskDone(taskId, done) {
  if (done) LS.set(`gd:task:${taskId}`, today());
  else LS.del(`gd:task:${taskId}`);
  // Met à jour la carte hero "Aujourd'hui" (compteur de tâches faites)
  if (window.BIZ?.refreshAll) window.BIZ.refreshAll();
}
function getTaskDoneDate(taskId) {
  const v = LS.get(`gd:task:${taskId}`);
  if (!v || v === "1") return null;        // "1" = ancien format (date inconnue)
  return v;                                 // sinon : AAAA-MM-JJ
}

function isHabitDone(habitId, date = today()) { return LS.get(`gd:habit:${date}:${habitId}`) === "1"; }
function setHabitDone(habitId, done, date = today()) {
  done ? LS.set(`gd:habit:${date}:${habitId}`, "1") : LS.del(`gd:habit:${date}:${habitId}`);
}

function isFasted(date) { return LS.get(`gd:fast:${date}`) === "1"; }
function setFasted(date, done) { done ? LS.set(`gd:fast:${date}`, "1") : LS.del(`gd:fast:${date}`); }

function getSteps(date) {
  const v = LS.get(`gd:steps:${date}`);
  if (v != null) return Number(v);
  // fallback : historique data.js
  const h = (DATA.personal.health.stepsHistory || []).find(x => x.date === date);
  return h ? h.steps : 0;
}
function setSteps(date, n) { LS.set(`gd:steps:${date}`, String(n)); }

function getQuranPages() {
  const v = LS.get("gd:quran:pages");
  return v != null ? Number(v) : DATA.personal.quran.pagesRead;
}
function setQuranPages(n) { LS.set("gd:quran:pages", String(n)); }

// Calcule la série en cours pour une habitude : nombre de jours consécutifs
// (en remontant depuis aujourd'hui ou hier) où l'habitude a été tenue.
function streakCurrent(habitId) {
  let n = 0;
  let d = new Date();
  // si pas tenue aujourd'hui, on commence à compter depuis hier (la journée n'est pas finie)
  if (!isHabitDone(habitId, fmtDateISO(d))) d.setDate(d.getDate() - 1);
  while (isHabitDone(habitId, fmtDateISO(d))) {
    n++;
    d.setDate(d.getDate() - 1);
    if (n > 9999) break; // safety
  }
  return n;
}

// Record toutes périodes : balaye toutes les clés gd:habit:*:habitId
function streakRecord(habitId) {
  const dates = LS.keys(`gd:habit:`)
    .filter(k => k.endsWith(`:${habitId}`))
    .map(k => k.split(":")[2])
    .sort();
  if (!dates.length) return 0;
  let best = 0, run = 0, prev = null;
  for (const ds of dates) {
    if (prev) {
      const a = new Date(prev), b = new Date(ds);
      const gap = Math.round((b - a) / 86400000);
      if (gap === 1) run++; else run = 1;
    } else run = 1;
    if (run > best) best = run;
    prev = ds;
  }
  return best;
}

// ---------------- rendu : header / clock ----------------
let _lastClockKey = "";
function renderClock() {
  const d = new Date();
  const hh = pad2(d.getHours()), mm = pad2(d.getMinutes());
  // L'horloge n'affiche que HH:MM : on ne touche au DOM que si la minute change
  // (évite un re-layout + repaint chaque seconde — gros consommateur de batterie).
  const key = `${hh}:${mm}`;
  if (key === _lastClockKey) return;
  _lastClockKey = key;
  $("#clock-time").innerHTML = `${hh}<span class="sep">:</span>${mm}`;
  const dateStr = d.toLocaleDateString("fr-FR", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  });
  $("#clock-date").textContent = dateStr;
}
function renderGreeting() {
  const h = new Date().getHours();
  const phrase = h < 5 ? "Bonne nuit" : h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir";
  $("#greeting").textContent = `${phrase}, ${DATA.user.name}`;
  $("#intention").textContent = DATA.user.intention || "";
}

// ---------------- rendu : Today block ----------------
function renderToday() {
  const tasks = allProjects().flatMap(p =>
    (p.tasks || []).map(t => ({ ...t, _project: p }))
  ).filter(t => !isTaskDone(t.id) && t.due);

  const overdue  = tasks.filter(t => dueState(t.due) === -1).sort((a,b) => a.due.localeCompare(b.due));
  const todayArr = tasks.filter(t => dueState(t.due) === 0);
  const upcoming = tasks.filter(t => dueState(t.due) === 1).sort((a,b) => a.due.localeCompare(b.due));

  renderTaskList($("#overdue-list"),   overdue,  "overdue");
  renderTaskList($("#due-today-list"), todayArr, "today");
  renderTaskList($("#upcoming-list"),  upcoming, "upcoming");

  $("#overdue-count").textContent   = overdue.length;
  $("#due-today-count").textContent = todayArr.length;
  $("#upcoming-count").textContent  = upcoming.length;
  $("#today-count").textContent     = `${overdue.length + todayArr.length + upcoming.length} tâches`;

  // Section discrète : ce qui a été fait aujourd'hui
  renderTodayDone();
}

// Rendu de "Fait aujourd'hui" — apparaît seulement s'il y a ≥1 tâche cochée
// aujourd'hui. Clic sur une ligne = rétablir la tâche (un-check).
function renderTodayDone() {
  const host = $("#today-done");
  if (!host) return;
  const t = today();

  // Toutes les tâches de tous les projets dont la date de complétion = today
  const allTasksWithProj = allProjects().flatMap(p =>
    (p.tasks || []).map(task => ({ ...task, _project: p }))
  );
  const doneToday = allTasksWithProj.filter(task => getTaskDoneDate(task.id) === t);

  if (doneToday.length === 0) {
    host.innerHTML = "";
    return;
  }

  host.innerHTML = `
    <div class="today-done__head">
      <span class="today-done__check">✓</span>
      <span>Fait aujourd'hui</span>
      <span class="today-done__count">${doneToday.length}</span>
      <span class="today-done__hint">— clic pour rétablir</span>
    </div>
    <div class="today-done__list">
      ${doneToday.map(t => `
        <div class="today-done__item" data-task-id="${t.id}" data-universe="${t._project._universe}" title="Cliquer pour rétablir la tâche">
          <span class="today-done__label">${escapeHTML(t.label)}</span>
          <span class="today-done__proj">${escapeHTML(t._project.name)}</span>
          <span class="today-done__undo">↻</span>
        </div>`).join("")}
    </div>
  `;

  host.querySelectorAll(".today-done__item").forEach(el => {
    el.addEventListener("click", () => {
      const id = el.dataset.taskId;
      const universe = el.dataset.universe;
      setTaskDone(id, false);
      renderToday();
      renderUniverse(universe);
      renderStats();
    });
  });
}

// ---------- Historique des tâches faites (modal) ----------
function openTaskHistoryModal() {
  const seoModal = document.getElementById("seo-modal-backdrop");
  const body = document.querySelector("#seo-modal .seo-modal__body");
  if (!seoModal || !body) return;

  const t = today();
  const allTasks = allProjects().flatMap(p =>
    (p.tasks || []).map(task => ({ ...task, _project: p }))
  );

  // Toutes les tâches terminées dans le passé (date < aujourd'hui)
  const done = allTasks
    .map(task => ({ ...task, _doneDate: getTaskDoneDate(task.id) }))
    .filter(task => task._doneDate && task._doneDate < t)
    .sort((a, b) => b._doneDate.localeCompare(a._doneDate));

  // Groupage par période relative
  const yesterday = daysAgoISO(1);
  const weekStart = daysAgoISO(7);
  const monthStart = `${new Date().getFullYear()}-${pad2(new Date().getMonth()+1)}-01`;

  const groups = { "Hier": [], "Cette semaine": [], "Ce mois-ci": [], "Plus ancien": [] };
  done.forEach(task => {
    if (task._doneDate === yesterday) groups["Hier"].push(task);
    else if (task._doneDate >= weekStart && task._doneDate !== yesterday) groups["Cette semaine"].push(task);
    else if (task._doneDate >= monthStart) groups["Ce mois-ci"].push(task);
    else groups["Plus ancien"].push(task);
  });

  body.innerHTML = `
    <div class="seo-modal__head">
      <div class="seo-modal__title">📜 Historique des tâches faites</div>
      <div class="seo-modal__subtitle">${done.length} tâche${done.length > 1 ? "s" : ""} terminée${done.length > 1 ? "s" : ""} dans le passé</div>
    </div>
    ${done.length === 0 ? `
      <div class="modal__section">
        <div class="today__empty">Aucune tâche terminée dans le passé. Les tâches du jour sont juste en dessous du bloc "À faire aujourd'hui".</div>
      </div>
    ` : Object.entries(groups).filter(([_, tasks]) => tasks.length).map(([groupName, tasks]) => `
      <div class="modal__section">
        <div class="modal__section-title">${escapeHTML(groupName)} <span class="count">${tasks.length}</span></div>
        <div class="history-list">
          ${tasks.map(t => `
            <div class="history-item">
              <span class="history-item__date">${fmtRelDate(t._doneDate)}</span>
              <div class="history-item__body">
                <div class="history-item__label">${escapeHTML(t.label)}</div>
                <div class="history-item__proj">${escapeHTML(t._project.name)}</div>
              </div>
              <button class="biz-action-btn" data-restore-task="${t.id}" data-universe="${t._project._universe}" title="Rétablir cette tâche dans la liste">↻</button>
            </div>`).join("")}
        </div>
      </div>`).join("")}
  `;
  seoModal.classList.add("is-open");

  // Bind restore actions
  body.querySelectorAll("[data-restore-task]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.dataset.restoreTask;
      const universe = btn.dataset.universe;
      setTaskDone(id, false);
      renderToday();
      renderUniverse(universe);
      renderStats();
      openTaskHistoryModal();  // re-render le modal pour refléter
    });
  });
}

// Formate une date ISO en libellé relatif court
function fmtRelDate(iso) {
  const yesterday = daysAgoISO(1);
  if (iso === yesterday) return "Hier";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
}

// TDA-friendly : max 5 tâches visibles par colonne, "+ X autres" pour étendre
const MAX_TASKS_VISIBLE = 5;

function renderTaskList(host, tasks, kind) {
  if (!tasks.length) {
    host.innerHTML = `<div class="today__empty">— rien —</div>`;
    return;
  }
  host.innerHTML = "";
  const dueClass = kind === "overdue" ? "due-overdue" : kind === "today" ? "due-today" : "";

  const appendTask = (t) => {
    const el = document.createElement("div");
    el.className = "task";
    el.innerHTML = `
      <div class="task__check"></div>
      <div class="task__body">
        <div class="task__label">${escapeHTML(t.label)}</div>
        <div class="task__meta">
          <span class="proj">${escapeHTML(t._project.name)}</span>
          ${t.due ? ` · <span class="${dueClass}">${shortDue(t.due)}</span>` : ""}
        </div>
      </div>
      <div class="task__actions">
        <button class="biz-action-btn" data-edit-today title="Éditer la tâche">✎</button>
        <button class="biz-action-btn biz-action-btn--del" data-del-today title="Supprimer la tâche">×</button>
      </div>`;

    // Click body → marquer terminée (ignore si clic sur action)
    el.addEventListener("click", (e) => {
      if (e.target.closest('[data-edit-today]') || e.target.closest('[data-del-today]')) return;
      setTaskDone(t.id, true);
      renderToday(); renderStats(); renderUniverse(t._project._universe);
    });

    // Éditer la tâche depuis le today block
    el.querySelector('[data-edit-today]').addEventListener('click', (e) => {
      e.stopPropagation();
      openQuickTaskForm(t);
    });

    // Supprimer la tâche (2 clics)
    el.querySelector('[data-del-today]').addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      if (btn.dataset.confirm === '1') {
        deleteTaskFromProject(t._project._universe, t._project.id, t.id);
        renderToday(); renderStats(); renderUniverse(t._project._universe);
      } else {
        btn.dataset.confirm = '1';
        btn.textContent = '?';
        btn.classList.add('is-confirm');
        setTimeout(() => {
          if (btn.isConnected) { btn.dataset.confirm = '0'; btn.textContent = '×'; btn.classList.remove('is-confirm'); }
        }, 3000);
      }
    });

    host.appendChild(el);
  };

  const visible = tasks.slice(0, MAX_TASKS_VISIBLE);
  const hidden = tasks.length - visible.length;
  visible.forEach(appendTask);

  if (hidden > 0) {
    const more = document.createElement("button");
    more.className = "today__more";
    more.textContent = `+ ${hidden} autre${hidden > 1 ? "s" : ""}`;
    more.addEventListener("click", () => {
      more.remove();
      tasks.slice(MAX_TASKS_VISIBLE).forEach(appendTask);
    });
    host.appendChild(more);
  }
}

function shortDue(due) {
  const t = today();
  if (due === t) return "Aujourd'hui";
  const d = new Date(due);
  const td = new Date(t);
  const diff = Math.round((d - td) / 86400000);
  if (diff === -1) return "Hier";
  if (diff === 1)  return "Demain";
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

// ---------------- rendu : Stats bar (legacy, l'élément #stats n'existe plus) ----------------
function renderStats() {
  const host = $("#stats");
  if (!host) return; // barre de stats retirée — no-op
  const projects = allProjects();
  const openTasks = projects.flatMap(p => p.tasks || []).filter(t => !isTaskDone(t.id));
  const overdue = openTasks.filter(t => dueState(t.due) === -1).length;
  const active = projects.length;
  const watching = projects.filter(p => p.status === "watch").length;
  const blocked = projects.filter(p => p.status === "blocked").length;
  const avg = projects.length
    ? Math.round(projects.reduce((s, p) => s + (p.progress || 0), 0) / projects.length)
    : 0;
  const habitsToday = getHabits();
  const habDone = habitsToday.filter(h => isHabitDone(h.id)).length;

  const stats = [
    {
      label: "Tâches ouvertes",
      value: openTasks.length,
      sub: overdue
        ? `<span class="danger">● ${overdue} en retard</span>`
        : `<span class="ok">● à jour</span>`
    },
    {
      label: "Projets actifs",
      value: active,
      sub: `<span class="warn">● ${watching} à surveiller</span>${blocked ? ` · <span class="danger">● ${blocked} bloqué</span>` : ""}`
    },
    {
      label: "Avancement moyen",
      value: `${avg}%`,
      sub: avg >= 70 ? `<span class="ok">● bonne dynamique</span>` : avg >= 40 ? `<span class="warn">● à pousser</span>` : `<span class="danger">● à relancer</span>`
    },
    {
      label: "Discipline du jour",
      value: `${habDone}/${habitsToday.length}`,
      sub: habDone >= habitsToday.length * 0.7 ? `<span class="ok">● solide</span>` : habDone >= habitsToday.length * 0.4 ? `<span class="warn">● en cours</span>` : `<span class="danger">● à reprendre</span>`
    },
    {
      label: "Série Quran",
      value: streakCurrent("quran-read"),
      sub: `<span class="ok">● jours consécutifs</span>`
    }
  ];

  host.innerHTML = stats.map(s => `
    <div class="stat">
      <div class="stat__label">${s.label}</div>
      <div class="stat__value">${s.value}</div>
      <div class="stat__sub">${s.sub}</div>
    </div>`).join("");
}

// ---------------- rendu : Projects ----------------
function renderUniverse(key) {
  const u = DATA.universes[key];
  if (!u) return;
  const projects = getProjects(key);
  const root = document.querySelector(`.universe[data-universe="${key}"]`);
  root.querySelector(`[data-field="label"]`).textContent = u.label;
  root.querySelector(`[data-field="subtitle"]`).textContent = u.subtitle || "";

  // Bouton "+ Nouveau projet" dans l'en-tête de l'univers (ajouté 1×)
  const head = root.querySelector('.universe__head');
  if (head && !head.querySelector('.proj-add-btn')) {
    const addBtn = document.createElement('button');
    addBtn.className = 'btn proj-add-btn';
    addBtn.textContent = '+ Nouveau projet';
    addBtn.addEventListener('click', () => openProjectForm(key));
    head.appendChild(addBtn);
  }

  const host = root.querySelector(`[data-projects]`);
  host.innerHTML = "";

  for (const p of projects) {
    const openTasks = (p.tasks || []).filter(t => !isTaskDone(t.id)).length;
    const card = document.createElement("article");
    card.className = "project";
    card.draggable = true;
    card.dataset.projectId = p.id;
    card.dataset.universe = key;
    card.innerHTML = `
      <div class="project__actions">
        <button class="biz-action-btn" data-edit-proj title="Éditer ce projet">✎</button>
        <button class="biz-action-btn biz-action-btn--del" data-del-proj title="Supprimer ce projet">×</button>
      </div>
      <div class="project__head">
        <span class="project__dot project__dot--${p.status}" title="${statusLabel(p.status)}"></span>
        <div class="project__name">${escapeHTML(p.name)}</div>
        <div class="project__tasks">${openTasks} TÂCHE${openTasks > 1 ? "S" : ""}</div>
      </div>
      <div class="project__stack">${escapeHTML(p.stack || "")}</div>
      <div class="project__desc">${escapeHTML(p.description || "")}</div>
      <div class="project__metrics">
        ${(p.metrics || []).slice(0,3).map(m => `
          <div class="metric">
            <div class="metric__value">${escapeHTML(String(m.value))}</div>
            <div class="metric__label">${escapeHTML(m.label)}</div>
          </div>`).join("")}
      </div>
      <div class="progress">
        <div class="progress__head">
          <span>Avancement</span>
          <span class="progress__value">${p.progress || 0}%</span>
        </div>
        <div class="progress__bar"><div class="progress__fill" data-progress="${p.progress || 0}"></div></div>
      </div>
      ${p.nextAction ? `
      <div class="project__next">
        <span class="label">PROCHAINE ACTION</span>${escapeHTML(p.nextAction)}
      </div>` : ""}
    `;

    // Click body → ouvre modal projet ; mais évite si on cliquait un bouton d'action
    card.addEventListener("click", (e) => {
      if (e.target.closest('[data-edit-proj]') || e.target.closest('[data-del-proj]')) return;
      openModal(p, key);
    });

    // Bouton éditer
    card.querySelector('[data-edit-proj]').addEventListener('click', (e) => {
      e.stopPropagation();
      openProjectForm(key, p);
    });

    // Bouton supprimer (avec confirmation 2-clics)
    card.querySelector('[data-del-proj]').addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      if (btn.dataset.confirm === '1') {
        deleteProject(key, p.id);
        renderUniverse(key); renderToday(); renderStats();
      } else {
        btn.dataset.confirm = '1';
        btn.textContent = '?';
        btn.classList.add('is-confirm');
        setTimeout(() => {
          if (btn.isConnected) { btn.dataset.confirm = '0'; btn.textContent = '×'; btn.classList.remove('is-confirm'); }
        }, 3000);
      }
    });

    // Drag-and-drop
    card.addEventListener('dragstart', (e) => {
      card.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', p.id);
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('is-dragging');
      const ids = [...host.querySelectorAll('.project')].map(c => c.dataset.projectId);
      reorderProjects(key, ids);
    });

    host.appendChild(card);
  }

  // Container : gère le dragover pour insérer aux bonnes positions
  host.ondragover = (e) => {
    e.preventDefault();
    const dragging = host.querySelector('.project.is-dragging');
    if (!dragging) return;
    const target = e.target.closest('.project');
    if (!target || target === dragging) return;
    const box = target.getBoundingClientRect();
    const midX = box.left + box.width / 2;
    if (e.clientX < midX) target.before(dragging);
    else target.after(dragging);
  };

  // anim des barres de progression
  requestAnimationFrame(() => {
    host.querySelectorAll(".progress__fill").forEach(b => {
      b.style.width = `${b.dataset.progress}%`;
    });
  });
}

// ---------------- Modal ----------------
function openModal(p, universeKey) {
  // Toujours récupérer la version la plus à jour du projet (post-CRUD)
  const fresh = getProjects(universeKey).find(x => x.id === p.id) || p;
  p = fresh;

  $("#modal-dot").className = `project__dot project__dot--${p.status}`;
  $("#modal-name").textContent = p.name;
  $("#modal-stack").textContent = p.stack || "";
  $("#modal-desc").textContent  = p.description || "";

  // Links
  const linksHost = $("#modal-links");
  linksHost.innerHTML = "";
  if (p.links && p.links.length) {
    $("#modal-links-section").style.display = "";
    for (const l of p.links) {
      const a = document.createElement("a");
      a.className = "modal__link";
      a.href = l.href; a.target = "_blank"; a.rel = "noreferrer";
      a.textContent = `↗ ${l.label}`;
      linksHost.appendChild(a);
    }
  } else {
    $("#modal-links-section").style.display = "none";
  }

  // Metrics
  $("#modal-metrics").innerHTML = (p.metrics || []).map(m => `
    <div class="metric">
      <div class="metric__value">${escapeHTML(String(m.value))}</div>
      <div class="metric__label">${escapeHTML(m.label)}</div>
    </div>`).join("");

  // En-tête de la section Tâches : ajoute "+ Nouvelle tâche"
  const tasksSection = $("#modal-tasks").closest('.modal__section');
  let tasksHead = tasksSection.querySelector('.modal__section-title');
  if (tasksHead) {
    tasksHead.innerHTML = `Tâches <button class="btn biz-btn-add" id="modal-add-task">+ Nouvelle tâche</button>`;
    tasksHead.querySelector('#modal-add-task').addEventListener('click', (e) => {
      e.stopPropagation();
      openTaskForm(universeKey, p.id);
    });
  }

  // Tasks
  const tasksHost = $("#modal-tasks");
  tasksHost.innerHTML = "";
  if (!(p.tasks || []).length) tasksHost.innerHTML = `<div class="today__empty">Aucune tâche.</div>`;
  for (const t of (p.tasks || [])) {
    const done = isTaskDone(t.id);
    const dState = dueState(t.due);
    const dueCls = dState === -1 ? "due-overdue" : dState === 0 ? "due-today" : "";
    const row = document.createElement("div");
    row.className = `task ${done ? "is-done" : ""}`;
    row.innerHTML = `
      <div class="task__check"></div>
      <div class="task__body">
        <div class="task__label">${escapeHTML(t.label)}</div>
        ${t.due ? `<div class="task__meta"><span class="${dueCls}">échéance ${shortDue(t.due)}</span></div>` : ""}
      </div>
      <div class="task__actions">
        <button class="biz-action-btn" data-edit-task="${t.id}" title="Éditer">✎</button>
        <button class="biz-action-btn biz-action-btn--del" data-del-task="${t.id}" title="Supprimer">×</button>
      </div>`;

    // Click sur le body → toggle done. Ignore si on a cliqué une action.
    row.addEventListener("click", (e) => {
      if (e.target.closest('[data-edit-task]') || e.target.closest('[data-del-task]')) return;
      setTaskDone(t.id, !isTaskDone(t.id));
      openModal(p, universeKey); renderUniverse(universeKey); renderToday(); renderStats();
    });

    row.querySelector('[data-edit-task]').addEventListener('click', (e) => {
      e.stopPropagation();
      openTaskForm(universeKey, p.id, t);
    });
    row.querySelector('[data-del-task]').addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      if (btn.dataset.confirm === '1') {
        deleteTaskFromProject(universeKey, p.id, t.id);
        openModal(p, universeKey); renderUniverse(universeKey); renderToday(); renderStats();
      } else {
        btn.dataset.confirm = '1'; btn.textContent = '?'; btn.classList.add('is-confirm');
        setTimeout(() => {
          if (btn.isConnected) { btn.dataset.confirm = '0'; btn.textContent = '×'; btn.classList.remove('is-confirm'); }
        }, 3000);
      }
    });
    tasksHost.appendChild(row);
  }

  // Progress
  $("#modal-progress-value").textContent = `${p.progress || 0}%`;
  const fill = $("#modal-progress-fill");
  fill.style.width = "0%";
  requestAnimationFrame(() => fill.style.width = `${p.progress || 0}%`);

  $("#modal-backdrop").classList.add("is-open");
}

function closeModal() { $("#modal-backdrop").classList.remove("is-open"); }

// ---------------- Tabs ----------------
function switchTab(key) {
  $$(".tab").forEach(t => t.classList.toggle("is-active", t.dataset.tab === key));
  $$(".universe").forEach(u => u.classList.toggle("is-active", u.dataset.universe === key));
  if (key === "personal") renderPersonal();
}

// ============================================================
//                  UNIVERS PERSONNEL
// ============================================================

function renderPersonal() {
  renderHabits();
  renderStreaks();
  renderQuran();
  renderFasting();
  renderSteps();
  renderWeekPlan();
  renderCourses();
  renderHabitGrid();
}

// ---------- Habit form (CRUD habitudes) ----------
function openHabitForm(existing) {
  const isNew = !existing;
  _appShowForm({
    title: isNew ? "Nouvelle habitude" : "Éditer l'habitude",
    subtitle: isNew ? "Quelque chose que tu veux faire quotidiennement" : `ID : ${existing.id}`,
    fields: [
      { key: "label",     label: "Nom de l'habitude",  type: "text", required: true, placeholder: "ex: Lecture 30 min" },
      { key: "icon",      label: "Icône (emoji)",      type: "text", placeholder: "📖 (ou 🧘 💧 🌅)" },
      { key: "category",  label: "Catégorie",          type: "select", required: true,
        options: [
          { value: "spirit", label: "Spirituel" },
          { value: "health", label: "Santé" },
          { value: "fast",   label: "Jeûne" },
          { value: "other",  label: "Autres" }
        ] },
      { key: "keyStreak", label: "Mettre en avant dans \"Séries actives\"", type: "text",
        placeholder: "Tape \"oui\" pour activer (sinon laisse vide)" }
    ],
    values: existing ? { ...existing, keyStreak: existing.keyStreak ? "oui" : "" } : { category: "other" },
    onSave: (data) => {
      const habit = {
        ...(existing || {}),
        label: data.label,
        icon: data.icon || "•",
        category: data.category || "other",
        keyStreak: String(data.keyStreak || "").toLowerCase().startsWith("o")
      };
      if (isNew) habit.id = uid("habit");
      saveHabit(habit, isNew);
      renderPersonal(); renderStats();
    }
  });
}

// ---------- Courses (formations) ----------
function renderCourses() {
  const host = $("#courses");
  if (!host) return;
  const courses = getCourses();
  $("#courses-count").textContent = `${courses.length} cours`;

  if (courses.length === 0) {
    host.innerHTML = `<div class="courses__empty">
      Aucune formation en cours. Clique sur <b>+ Nouveau cours</b> pour en ajouter une
      (cours d'arabe, fiqh, ADHD/TDA, etc.).
    </div>`;
    return;
  }

  host.innerHTML = courses.map(c => {
    const total = c.totalLessons || 0;
    const done  = Math.min(c.completedLessons || 0, total);
    const pct   = total ? Math.round((done / total) * 100) : 0;
    const isComplete = total && done >= total;
    return `
      <div class="course ${isComplete ? "is-complete" : ""}" data-course="${c.id}">
        <div class="course__head">
          <span class="course__icon">${escapeHTML(c.icon || "📚")}</span>
          <div class="course__title">
            <div class="course__name">${escapeHTML(c.name)}</div>
            ${c.category ? `<div class="course__cat">${escapeHTML(c.category)}</div>` : ""}
          </div>
          <div class="course__actions">
            <button class="biz-action-btn" data-edit-course title="Éditer">✎</button>
            <button class="biz-action-btn biz-action-btn--del" data-del-course title="Supprimer">×</button>
          </div>
        </div>
        <div class="course__progress-line">
          <span class="course__counts">${done} / ${total} leçons</span>
          <span class="course__pct">${pct}%</span>
        </div>
        <div class="progress__bar"><div class="progress__fill" style="width:${pct}%"></div></div>
        <div class="course__foot">
          <button class="btn course__plus" data-inc-course="1" ${isComplete ? "disabled" : ""}>+ 1 leçon</button>
          <button class="btn course__minus" data-inc-course="-1" ${done === 0 ? "disabled" : ""}>− 1</button>
          ${c.url ? `<a href="${escapeHTML(c.url)}" target="_blank" rel="noreferrer" class="course__link">↗ Ouvrir</a>` : ""}
          ${isComplete ? `<span class="course__badge-done">✓ Terminé</span>` : ""}
        </div>
        ${c.notes ? `<div class="course__notes">${escapeHTML(c.notes)}</div>` : ""}
      </div>`;
  }).join("");

  // Bind actions
  host.querySelectorAll(".course").forEach(card => {
    const id = card.dataset.course;
    card.querySelector("[data-edit-course]").addEventListener("click", (e) => {
      e.stopPropagation();
      const c = getCourses().find(x => x.id === id);
      if (c) openCourseForm(c);
    });
    card.querySelector("[data-del-course]").addEventListener("click", (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      if (btn.dataset.confirm === "1") {
        deleteCourse(id); renderCourses();
      } else {
        btn.dataset.confirm = "1"; btn.textContent = "?"; btn.classList.add("is-confirm");
        setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = "0"; btn.textContent = "×"; btn.classList.remove("is-confirm"); } }, 3000);
      }
    });
    card.querySelectorAll("[data-inc-course]").forEach(b => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        incrementCourseProgress(id, Number(b.dataset.incCourse));
        renderCourses();
      });
    });
  });
}

function openCourseForm(existing) {
  const isNew = !existing;
  _appShowForm({
    title: isNew ? "Nouvelle formation" : "Éditer la formation",
    subtitle: isNew ? "Cours, vidéos, podcasts, livres audio… tout ce qui se mesure en \"leçons\"" : `ID : ${existing.id}`,
    fields: [
      { key: "name",             label: "Nom de la formation",  type: "text",   required: true, placeholder: "ex: Cours d'arabe — niveau intermédiaire" },
      { key: "category",         label: "Catégorie",             type: "text",   placeholder: "ex: Spirituel · Langue · TDA · Business" },
      { key: "icon",             label: "Icône (emoji)",         type: "text",   placeholder: "📚 (ou 🕌 🎙️ 🎓 🧠)" },
      { key: "totalLessons",     label: "Nombre total de leçons", type: "number", required: true, min: 1, step: "1", placeholder: "ex: 30" },
      { key: "completedLessons", label: "Leçons déjà faites",    type: "number", min: 0, step: "1", placeholder: "0" },
      { key: "url",              label: "URL (optionnel)",       type: "text",   placeholder: "https://..." },
      { key: "notes",            label: "Notes",                 type: "textarea", placeholder: "Contexte, objectif, prof…" }
    ],
    values: existing,
    onSave: (data) => {
      const course = { ...(existing || {}), ...data };
      course.totalLessons     = Number(course.totalLessons) || 0;
      course.completedLessons = Math.max(0, Math.min(course.totalLessons, Number(course.completedLessons) || 0));
      if (!course.icon) course.icon = "📚";
      if (isNew) course.id = uid("course");
      saveCourse(course, isNew);
      renderCourses();
    }
  });
}

// ---------- Habits ----------
function renderHabits() {
  const groups = {
    spirit: { title: "Spirituel", items: [] },
    health: { title: "Santé",     items: [] },
    fast:   { title: "Jeûne",     items: [] },
    other:  { title: "Autres",    items: [] }
  };
  const habits = getHabits();
  for (const h of habits) (groups[h.category] || groups.other).items.push(h);

  $("#habits").innerHTML = Object.entries(groups)
    .filter(([, g]) => g.items.length > 0)
    .map(([key, g]) => `
      <div class="habit-cat">
        <div class="habit-cat__title">${g.title}</div>
        ${g.items.map(h => habitRow(h)).join("")}
      </div>`).join("");

  $$("#habits .habit").forEach(row => {
    const id = row.dataset.habit;
    // Click sur le corps → toggle done (sauf si clic sur action)
    row.addEventListener("click", (e) => {
      if (e.target.closest('[data-edit-habit]') || e.target.closest('[data-del-habit]')) return;
      const newState = !isHabitDone(id);
      setHabitDone(id, newState);
      if (id === "fast") setFasted(today(), newState);
      renderPersonal(); renderStats();
    });
    // Bouton éditer
    row.querySelector('[data-edit-habit]')?.addEventListener("click", (e) => {
      e.stopPropagation();
      const h = getHabits().find(x => x.id === id);
      if (h) openHabitForm(h);
    });
    // Bouton supprimer (2 clics)
    row.querySelector('[data-del-habit]')?.addEventListener("click", (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      if (btn.dataset.confirm === "1") {
        deleteHabit(id); renderPersonal(); renderStats();
      } else {
        btn.dataset.confirm = "1"; btn.textContent = "?"; btn.classList.add("is-confirm");
        setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = "0"; btn.textContent = "×"; btn.classList.remove("is-confirm"); } }, 3000);
      }
    });
  });

  const total = habits.length;
  const done  = habits.filter(h => isHabitDone(h.id)).length;
  $("#habits-count").textContent = `${done} / ${total}`;
}
function habitRow(h) {
  const done = isHabitDone(h.id);
  return `<div class="habit ${done ? "is-done" : ""}" data-habit="${h.id}">
    <span class="habit__icon">${h.icon || "•"}</span>
    <span class="habit__label">${escapeHTML(h.label)}</span>
    <span class="habit__actions">
      <button class="biz-action-btn" data-edit-habit title="Éditer">✎</button>
      <button class="biz-action-btn biz-action-btn--del" data-del-habit title="Supprimer">×</button>
    </span>
    <span class="habit__check"></span>
  </div>`;
}

// ---------- Streaks ----------
function renderStreaks() {
  const keyHabits = getHabits().filter(h => h.keyStreak);
  $("#streaks").innerHTML = keyHabits.map(h => {
    const cur = streakCurrent(h.id);
    const rec = streakRecord(h.id);
    return `
      <div class="streak ${cur > 0 ? "is-active" : ""}">
        <span class="streak__icon">${h.icon || "🔥"}</span>
        <div class="streak__body">
          <div class="streak__label">${escapeHTML(h.label)}</div>
          <div class="streak__record">Record : ${rec} j</div>
        </div>
        <div style="text-align:right">
          <div class="streak__value">${cur}</div>
          <div class="streak__unit">jours</div>
        </div>
      </div>`;
  }).join("");
}

// ---------- Quran ----------
function renderQuran() {
  const q = DATA.personal.quran;
  const pages = getQuranPages();
  const total = q.totalPages || 604;
  const pct = Math.min(100, Math.round((pages / total) * 100));

  $("#quran-target").textContent = q.currentTarget || "—";
  $("#quran-surah").textContent  = q.currentSurah ? `sourate ${q.currentSurah}` : "";
  $("#quran-pages").textContent  = pages;
  $("#quran-total").textContent  = ` / ${total} pages`;
  $("#quran-percent").textContent = `${pct}%`;
  const fill = $("#quran-fill");
  fill.style.width = "0%";
  requestAnimationFrame(() => fill.style.width = `${pct}%`);

  // historique 7 derniers jours (cliquable pour modifier rétroactivement)
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(daysAgoISO(i));
  const historyHost = $("#quran-history");
  historyHost.innerHTML = days.map(d => {
    const done = isHabitDone("quran-read", d);
    const dt = new Date(d);
    const lbl = dt.toLocaleDateString("fr-FR", { weekday: "short" }).slice(0,3).toUpperCase();
    return `<div class="quran__day ${done ? "is-done" : ""}" data-quran-date="${d}" title="Clic pour modifier ce jour (${d})">${lbl}</div>`;
  }).join("");

  // Clic sur une case → toggle la lecture du Quran pour ce jour
  historyHost.querySelectorAll("[data-quran-date]").forEach(el => {
    el.addEventListener("click", () => {
      const date = el.dataset.quranDate;
      const newState = !isHabitDone("quran-read", date);
      setHabitDone("quran-read", newState, date);
      renderPersonal(); renderStats();
    });
  });

  $("#quran-input").value = pages;
}

// ---------- Fasting ----------
function renderFasting() {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  const first = new Date(y, m, 1);
  const last  = new Date(y, m + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7; // 0 = Lundi
  const recommended = new Set(DATA.personal.fasting.recommendedDates || []);

  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(`<div class="fast-cal__day" style="visibility:hidden"></div>`);
  let fastedCount = 0;
  for (let d = 1; d <= last; d++) {
    const iso = `${y}-${pad2(m + 1)}-${pad2(d)}`;
    const isFast = isFasted(iso);
    if (isFast) fastedCount++;
    const isReco = recommended.has(iso);
    const isToday = iso === today();
    const cls = [
      "fast-cal__day",
      isReco ? "is-recommended" : "",
      isFast ? "is-fasted" : "",
      isToday ? "is-today" : ""
    ].filter(Boolean).join(" ");
    cells.push(`<div class="${cls}" data-date="${iso}"><span class="num">${d}</span></div>`);
  }
  $("#fast-cal").innerHTML = cells.join("");
  $("#fast-count").textContent = fastedCount;

  $$("#fast-cal .fast-cal__day[data-date]").forEach(cell => {
    cell.addEventListener("click", () => {
      const iso = cell.dataset.date;
      const newState = !isFasted(iso);
      setFasted(iso, newState);
      // sync avec habitude fast pour aujourd'hui
      if (iso === today()) setHabitDone("fast", newState);
      renderPersonal(); renderStats();
    });
  });
}

// ---------- Steps ----------
function renderSteps() {
  const goal = DATA.personal.health.stepsGoal || 8000;
  const current = getSteps(today());
  const pct = Math.min(100, Math.round((current / goal) * 100));

  $("#steps-current").textContent = current.toLocaleString("fr-FR");
  $("#steps-goal").textContent = `/ ${goal.toLocaleString("fr-FR")} pas`;
  $("#steps-percent").textContent = `${pct}%`;
  const fill = $("#steps-fill");
  fill.style.width = "0%";
  requestAnimationFrame(() => fill.style.width = `${pct}%`);

  // 7 derniers jours, barres
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(daysAgoISO(i));
  const max = Math.max(goal, ...days.map(getSteps)) || goal;
  $("#steps-bars").innerHTML = days.map(d => {
    const v = getSteps(d);
    const h = Math.max(6, Math.round((v / max) * 100));
    const dt = new Date(d);
    const lbl = dt.toLocaleDateString("fr-FR", { weekday: "short" }).slice(0,3);
    const todayCls = d === today() ? "is-today" : "";
    return `<div class="steps__bar ${todayCls}" style="height:${h}%" data-day="${lbl}" title="${d} : ${v.toLocaleString("fr-FR")} pas"></div>`;
  }).join("");

  $("#steps-input").value = current || "";
}

// ---------- Weekly plan ----------
function renderWeekPlan() {
  const plan = DATA.personal.health.weeklyPlan || [];
  const day = new Date().getDay(); // 0=Dim
  const todayIdx = (day + 6) % 7;  // 0=Lundi
  // Compte les séances "complètes" cette semaine via habit "sport"
  const monday = new Date();
  monday.setDate(monday.getDate() - todayIdx);
  let done = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday); d.setDate(monday.getDate() + i);
    if (isHabitDone("sport", fmtDateISO(d))) done++;
  }
  $("#sport-week").textContent = `${done} / ${DATA.personal.health.sportSessionsGoalWeekly || 0}`;

  $("#weekplan").innerHTML = plan.map((row, i) => `
    <div class="weekplan__row ${i === todayIdx ? "is-today" : ""}">
      <div class="weekplan__day">${escapeHTML(row.day)}</div>
      <div class="weekplan__session">${escapeHTML(row.session)}</div>
    </div>`).join("");
}

// ---------- Habit week grid ----------
function renderHabitGrid() {
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(daysAgoISO(i));
  const headers = days.map(d => {
    const dt = new Date(d);
    const lbl = dt.toLocaleDateString("fr-FR", { weekday: "short" }).slice(0,3);
    const cls = d === today() ? "is-today" : "";
    return `<div class="habgrid__head ${cls}">${lbl}</div>`;
  }).join("");

  const rows = getHabits().map(h => {
    const cells = days.map(d => {
      const done = isHabitDone(h.id, d);
      const cls  = [
        "habgrid__cell",
        done ? "is-done" : "",
        d === today() ? "is-today" : ""
      ].filter(Boolean).join(" ");
      return `<div class="${cls}" data-habit="${h.id}" data-date="${d}" title="${h.label} — ${d}"></div>`;
    }).join("");
    return `<div class="habgrid__label">${h.icon} ${escapeHTML(h.label)}</div>${cells}`;
  }).join("");

  $("#habgrid").innerHTML = `<div class="habgrid__label" style="opacity:.6">Habitude</div>${headers}${rows}`;

  $$("#habgrid .habgrid__cell[data-habit]").forEach(c => {
    c.addEventListener("click", () => {
      const id = c.dataset.habit, d = c.dataset.date;
      const newState = !isHabitDone(id, d);
      setHabitDone(id, newState, d);
      if (id === "fast") setFasted(d, newState);
      renderPersonal(); renderStats();
    });
  });
}

// ============================================================
//                 EXPORT data.js
// ============================================================
function exportDataJs() {
  // Clone profond de DATA, puis on injecte l'état du localStorage
  const out = JSON.parse(JSON.stringify(DATA));

  // Quran : pages lues actuelles
  out.personal.quran.pagesRead = getQuranPages();

  // Steps : on remplace l'historique data.js par les valeurs locales (7 derniers jours)
  const stepsHist = [];
  for (let i = 6; i >= 0; i--) {
    const d = daysAgoISO(i);
    stepsHist.push({ date: d, steps: getSteps(d) });
  }
  out.personal.health.stepsHistory = stepsHist;

  // Tâches : ajoute un champ `done` quand vrai
  for (const univKey of Object.keys(out.universes)) {
    for (const p of out.universes[univKey].projects) {
      for (const t of (p.tasks || [])) {
        if (isTaskDone(t.id)) t.done = true;
      }
    }
  }

  // Snapshot historique d'habitudes + jeûnes (utile pour Phase 2)
  const habitsHistory = {};
  LS.keys("gd:habit:").forEach(k => {
    const [, , date, id] = k.split(":");
    habitsHistory[date] ??= [];
    habitsHistory[date].push(id);
  });
  out._snapshot = {
    exportedAt: new Date().toISOString(),
    habitsHistory,
    fastedDates: LS.keys("gd:fast:").map(k => k.split(":")[2]).sort()
  };

  const header =
    "// G-Dashboard — export automatique\n" +
    `// Date d'export : ${new Date().toISOString()}\n` +
    "// Les comment d'origine ne sont PAS conservés (réinjecter à la main si besoin).\n" +
    "// L'objet `_snapshot` en fin de fichier contient l'historique localStorage.\n\n";
  const content = header + "const DATA = " + JSON.stringify(out, null, 2) + ";\n";

  const blob = new Blob([content], { type: "text/javascript" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `data.${today()}.js`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ============================================================
//                    HELPERS
// ============================================================
function escapeHTML(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));
}

// ============================================================
//   FORMULAIRES CRUD — réutilise #seo-modal pour les forms
// ============================================================
function _appShowForm({ title, subtitle, fields, values, onSave, onCancel }) {
  const seoModal = document.getElementById("seo-modal-backdrop");
  const body = document.querySelector("#seo-modal .seo-modal__body");
  if (!seoModal || !body) return;

  // Renderer minimal pour les champs (subset de business.js's renderField)
  const renderField = (f, v) => {
    v = v ?? "";
    const id = `appf-${f.key}`;
    if (f.type === "textarea") {
      return `<label class="biz-field biz-field--full">
        <span class="biz-field__lbl">${escapeHTML(f.label)}${f.required ? " *" : ""}</span>
        <textarea id="${id}" name="${f.key}" rows="3" ${f.required ? "required" : ""} placeholder="${escapeHTML(f.placeholder || "")}">${escapeHTML(v)}</textarea>
      </label>`;
    }
    if (f.type === "select") {
      return `<label class="biz-field">
        <span class="biz-field__lbl">${escapeHTML(f.label)}${f.required ? " *" : ""}</span>
        <select id="${id}" name="${f.key}" ${f.required ? "required" : ""}>
          ${f.options.map(o => `<option value="${escapeHTML(o.value)}" ${o.value === v ? "selected" : ""}>${escapeHTML(o.label)}</option>`).join("")}
        </select>
      </label>`;
    }
    // Champ DATE : texte format JJ/MM/AAAA (pas le picker natif US)
    if (f.type === "date") {
      return `<label class="biz-field">
        <span class="biz-field__lbl">${escapeHTML(f.label)}${f.required ? " *" : ""}</span>
        <input id="${id}" name="${f.key}" type="text" ${f.required ? "required" : ""}
               value="${escapeHTML(isoToFR(v))}"
               placeholder="JJ/MM/AAAA  (ex: 25/05/2026)"
               inputmode="numeric"
               pattern="\\d{1,2}[\\/\\-\\.\\s]\\d{1,2}[\\/\\-\\.\\s]\\d{2,4}"
               data-date-fr="1">
      </label>`;
    }
    return `<label class="biz-field">
      <span class="biz-field__lbl">${escapeHTML(f.label)}${f.required ? " *" : ""}</span>
      <input id="${id}" name="${f.key}" type="${f.type || "text"}" ${f.required ? "required" : ""}
             value="${escapeHTML(v)}" ${f.step ? `step="${f.step}"` : ""} ${f.min != null ? `min="${f.min}"` : ""} ${f.max != null ? `max="${f.max}"` : ""}
             placeholder="${escapeHTML(f.placeholder || "")}">
    </label>`;
  };

  body.innerHTML = `
    <div class="seo-modal__head">
      <div class="seo-modal__title">${escapeHTML(title)}</div>
      ${subtitle ? `<div class="seo-modal__subtitle">${escapeHTML(subtitle)}</div>` : ""}
    </div>
    <form class="biz-form" id="appf-form">
      ${fields.map(f => renderField(f, values?.[f.key])).join("")}
      <div class="biz-form__actions">
        <button type="submit" class="btn biz-btn-primary">Enregistrer</button>
        <button type="button" class="btn" id="appf-cancel">Annuler</button>
      </div>
    </form>
  `;
  seoModal.classList.add("is-open");

  document.getElementById("appf-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const out = {};
    let dateError = null;
    fields.forEach(f => {
      let v = fd.get(f.key);
      if (v === "") v = null;
      if (f.type === "number" && v != null) v = Number(v);
      if (f.type === "date" && v != null) {
        const iso = frToISO(v);
        if (!iso) { dateError = f.label; return; }
        v = iso;
      }
      out[f.key] = v;
    });
    if (dateError) {
      alert(`Format de date invalide pour "${dateError}". Utilise JJ/MM/AAAA.`);
      return;
    }
    seoModal.classList.remove("is-open");
    onSave(out);
  });
  document.getElementById("appf-cancel").addEventListener("click", () => {
    seoModal.classList.remove("is-open");
    if (onCancel) onCancel();
  });
}

// ----- Formulaire PROJET -----
function openProjectForm(universe, existing) {
  const isNew = !existing;
  _appShowForm({
    title: isNew ? "Nouveau projet" : "Éditer le projet",
    subtitle: isNew ? `Univers : ${escapeHTML(DATA.universes[universe]?.label || universe)}` : `ID : ${existing.id}`,
    fields: [
      { key: "name",        label: "Nom du projet",          type: "text",     required: true,  placeholder: "ex: Sol Secur" },
      { key: "stack",       label: "Stack / catégorie",       type: "text",                       placeholder: "ex: WordPress • SEO local" },
      { key: "status",      label: "Statut",                  type: "select",   required: true,
        options: [
          { value: "ok",      label: "OK (vert)" },
          { value: "watch",   label: "À surveiller (ambre)" },
          { value: "blocked", label: "Bloqué (rouge)" }
        ] },
      { key: "progress",    label: "Avancement (0-100 %)",   type: "number",   min: 0, max: 100, step: "1", placeholder: "ex: 40" },
      { key: "description", label: "Description",             type: "textarea", placeholder: "Ce qu'est le projet, contexte client..." },
      { key: "nextAction",  label: "Prochaine action",        type: "text",     placeholder: "ex: Sortir le rapport mensuel" }
    ],
    values: existing,
    onSave: (data) => {
      // Préserver les tâches, métriques, liens existants quand on édite
      const base = existing || {};
      const project = {
        ...base,
        ...data,
        progress: data.progress != null ? Math.max(0, Math.min(100, data.progress)) : 0,
        tasks:   base.tasks   || [],
        metrics: base.metrics || [],
        links:   base.links   || []
      };
      if (isNew) project.id = uid("proj");
      saveProject(universe, project, isNew);
      renderUniverse(universe); renderToday(); renderStats();
    }
  });
}

// ----- Formulaire TÂCHE RAPIDE (depuis le bloc "À faire aujourd'hui") -----
// Avec un select pour choisir/changer le projet de destination.
function openQuickTaskForm(existing) {
  const isNew = !existing;

  // Liste tous les projets Adseen + Hindi pour le select
  const projectOptions = [];
  ["adseen", "hindi"].forEach(univ => {
    const label = DATA.universes[univ]?.label || univ;
    getProjects(univ).forEach(p => {
      projectOptions.push({ value: `${univ}::${p.id}`, label: `${label} — ${p.name}` });
    });
  });

  const initialValues = existing ? {
    label: existing.label,
    due: existing.due || "",
    project: existing._project ? `${existing._project._universe}::${existing._project.id}` : ""
  } : { due: today() };

  _appShowForm({
    title: isNew ? "Nouvelle tâche" : "Éditer la tâche",
    subtitle: isNew ? "À ajouter à un projet" : (existing._project ? `Projet actuel : ${existing._project.name}` : ""),
    fields: [
      { key: "project", label: "Projet", type: "select", required: true, options: projectOptions },
      { key: "label",   label: "Libellé de la tâche", type: "text", required: true, placeholder: "ex: Rapport GSC mensuel" },
      { key: "due",     label: "Échéance",            type: "date" }
    ],
    values: initialValues,
    onSave: (data) => {
      if (!data.project || data.project.indexOf("::") < 0) return;
      const [universe, projectId] = data.project.split("::");
      if (isNew) {
        addTaskToProject(universe, projectId, { label: data.label, due: data.due });
      } else {
        const oldU = existing._project._universe, oldP = existing._project.id;
        if (oldU === universe && oldP === projectId) {
          updateTaskInProject(universe, projectId, existing.id, { label: data.label, due: data.due });
        } else {
          // Déplacement vers un autre projet : supprime de l'ancien, ajoute au nouveau
          deleteTaskFromProject(oldU, oldP, existing.id);
          addTaskToProject(universe, projectId, { label: data.label, due: data.due });
        }
      }
      renderToday(); renderStats();
      renderUniverse("adseen"); renderUniverse("hindi");
    }
  });
}

// ----- Formulaire TÂCHE (depuis le modal projet) -----
function openTaskForm(universe, projectId, existing) {
  const isNew = !existing;
  const project = getProjects(universe).find(p => p.id === projectId);
  _appShowForm({
    title: isNew ? "Nouvelle tâche" : "Éditer la tâche",
    subtitle: project ? `Projet : ${escapeHTML(project.name)}` : "",
    fields: [
      { key: "label", label: "Libellé de la tâche", type: "text", required: true, placeholder: "ex: Rapport GSC mensuel" },
      { key: "due",   label: "Échéance (vide = sans date)", type: "date" }
    ],
    values: existing,
    onSave: (data) => {
      if (isNew) {
        addTaskToProject(universe, projectId, data);
      } else {
        updateTaskInProject(universe, projectId, existing.id, data);
      }
      // Re-render le modal projet + la grille + le today block
      const updatedProject = getProjects(universe).find(p => p.id === projectId);
      if (updatedProject) openModal(updatedProject, universe);
      renderUniverse(universe); renderToday(); renderStats();
    }
  });
}

// Horloge économe en batterie : un seul réveil par minute (aligné sur la
// minute pile), et aucun timer tant que la page est masquée / écran éteint.
let _clockTimer = null;
function _scheduleClockTick() {
  clearTimeout(_clockTimer);
  if (document.hidden) return;
  const now = new Date();
  const msToNextMinute = 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50;
  _clockTimer = setTimeout(() => { renderClock(); renderGreeting(); _scheduleClockTick(); }, msToNextMinute);
}
function startClock() {
  renderClock();
  _scheduleClockTick();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { clearTimeout(_clockTimer); _clockTimer = null; }
    else { renderClock(); renderGreeting(); _scheduleClockTick(); }
  });
}

// ============================================================
//                    INIT
// ============================================================
function init() {
  renderGreeting();
  startClock();

  renderToday();
  renderStats();
  renderUniverse("adseen");
  renderUniverse("hindi");
  renderPersonal();

  // tabs
  $$(".tab").forEach(t => t.addEventListener("click", () => switchTab(t.dataset.tab)));
  switchTab(DATA.user.defaultTab || "personal");

  // modal
  $("#modal-close").addEventListener("click", closeModal);
  $("#modal-backdrop").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

  // Quran + Steps inputs
  $("#quran-save").addEventListener("click", () => {
    const v = parseInt($("#quran-input").value, 10);
    if (!Number.isNaN(v) && v >= 0) { setQuranPages(v); renderQuran(); renderStats(); }
  });
  $("#steps-save").addEventListener("click", () => {
    const v = parseInt($("#steps-input").value, 10);
    if (!Number.isNaN(v) && v >= 0) { setSteps(today(), v); renderSteps(); renderStats(); }
  });
  // Enter dans les inputs
  $("#quran-input").addEventListener("keydown", e => { if (e.key === "Enter") $("#quran-save").click(); });
  $("#steps-input").addEventListener("keydown", e => { if (e.key === "Enter") $("#steps-save").click(); });

  // export
  $("#export-btn").addEventListener("click", exportDataJs);

  // Bouton "+ Nouvelle tâche" du bloc "À faire aujourd'hui"
  $("#today-add-btn")?.addEventListener("click", () => openQuickTaskForm());

  // Bouton "📜 Historique" — tâches faites dans le passé
  $("#today-history-btn")?.addEventListener("click", () => openTaskHistoryModal());

  // Bouton "+ Nouveau cours" dans Personnel
  $("#courses-add-btn")?.addEventListener("click", () => openCourseForm());

  // Bouton "+ Habitude" dans le panneau Rituel du jour
  $("#habits-add-btn")?.addEventListener("click", () => openHabitForm());
}

document.addEventListener("DOMContentLoaded", init);
