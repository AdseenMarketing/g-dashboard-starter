/* ==================================================================
   G-Dashboard — Commande vocale (100% local, regex-based)
   --------------------------------------------------------------------
   Architecture :
     1. SpeechRecognition (webkit) → transcription du micro en texte
     2. Parser regex → identifie l'intention + extrait paramètres
     3. Exécute via les fonctions globales déjà existantes (saveTask,
        setHabitDone, getInvoices, etc.)
     4. SpeechSynthesis → réponse vocale (voix française macOS)

   Pas d'API externe, pas d'internet. Limite : ne fait que les
   commandes définies dans INTENTS ci-dessous.
   ================================================================== */

(function () {
  // ==================================================================
  //   État
  // ==================================================================
  let recognition = null;
  let isListening = false;
  let synth = window.speechSynthesis;
  let frenchVoice = null;

  // Sélectionne la meilleure voix française disponible
  function pickFrenchVoice() {
    const voices = synth.getVoices();
    // Priorité : Thomas (premium) > Amélie > Audrey > Marie > toute fr
    const preferred = ["Thomas", "Amélie", "Audrey", "Marie", "Aurelie"];
    for (const name of preferred) {
      const v = voices.find(x => x.name.includes(name) && x.lang.startsWith("fr"));
      if (v) return v;
    }
    return voices.find(v => v.lang.startsWith("fr")) || null;
  }

  // ==================================================================
  //   TTS — Synthèse vocale
  // ==================================================================
  function speak(text, opts = {}) {
    if (!synth) return;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "fr-FR";
    utter.rate = opts.rate || 1.05;
    utter.pitch = opts.pitch || 1;
    utter.volume = opts.volume || 1;
    if (!frenchVoice) frenchVoice = pickFrenchVoice();
    if (frenchVoice) utter.voice = frenchVoice;
    synth.speak(utter);
  }

  // ==================================================================
  //   Parsing de date relative ("demain", "lundi prochain", etc.)
  // ==================================================================
  function parseRelativeDate(s) {
    if (!s) return null;
    s = s.toLowerCase().trim();

    const today = new Date();
    const p2 = n => String(n).padStart(2, "0");
    const iso = d => `${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`;

    if (/\b(aujourd'?hui|maintenant|today)\b/.test(s)) return iso(today);
    if (/\bdemain\b/.test(s)) { const d = new Date(today); d.setDate(d.getDate()+1); return iso(d); }
    if (/\bapr[èe]s[\s-]?demain\b/.test(s)) { const d = new Date(today); d.setDate(d.getDate()+2); return iso(d); }
    if (/\bhier\b/.test(s)) { const d = new Date(today); d.setDate(d.getDate()-1); return iso(d); }

    // "dans X jours"
    const inDays = s.match(/\bdans\s+(\d+)\s+jours?\b/);
    if (inDays) { const d = new Date(today); d.setDate(d.getDate()+parseInt(inDays[1],10)); return iso(d); }

    // Jours de la semaine ("lundi", "lundi prochain")
    const weekdays = { dimanche:0, lundi:1, mardi:2, mercredi:3, jeudi:4, vendredi:5, samedi:6 };
    const wdMatch = s.match(/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(\s+prochain)?\b/);
    if (wdMatch) {
      const target = weekdays[wdMatch[1]];
      const d = new Date(today);
      let delta = (target - d.getDay() + 7) % 7;
      if (delta === 0) delta = 7;          // "lundi" un lundi = lundi prochain
      d.setDate(d.getDate() + delta);
      return iso(d);
    }

    // "le 5 juin" ou "5 juin"
    const months = { janvier:0, février:1, fevrier:1, mars:2, avril:3, mai:4, juin:5,
                     juillet:6, août:7, aout:7, septembre:8, octobre:9, novembre:10, décembre:11, decembre:11 };
    const monthMatch = s.match(/\b(?:le\s+)?(\d{1,2})\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\b/);
    if (monthMatch) {
      const day = parseInt(monthMatch[1], 10);
      const mo = months[monthMatch[2].replace(/[éè]/g,"e").replace(/û/g,"u")];
      let y = today.getFullYear();
      const candidate = new Date(y, mo, day);
      if (candidate < today) candidate.setFullYear(y+1); // mois passé → année prochaine
      return iso(candidate);
    }

    // "JJ/MM" ou "JJ/MM/AAAA"
    const slashMatch = s.match(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?\b/);
    if (slashMatch) {
      let [, d, mo, y] = slashMatch;
      y = y || String(today.getFullYear());
      if (y.length === 2) y = "20" + y;
      return `${y}-${p2(mo)}-${p2(d)}`;
    }

    return null;
  }

  // ==================================================================
  //   Matchers utilitaires
  // ==================================================================
  // Normalise une chaîne pour comparaison loose (accents/casse/espaces)
  function norm(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  }

  // Trouve la meilleure correspondance dans une liste par contains
  function findBest(target, list, getKey = (x) => x) {
    const n = norm(target);
    if (!n) return null;
    // 1. Match exact
    let m = list.find(x => norm(getKey(x)) === n);
    if (m) return m;
    // 2. Contient le terme
    m = list.find(x => norm(getKey(x)).includes(n));
    if (m) return m;
    // 3. Au moins un mot en commun
    const words = n.split(/\s+/).filter(w => w.length >= 3);
    if (words.length) {
      m = list.find(x => words.some(w => norm(getKey(x)).includes(w)));
      if (m) return m;
    }
    return null;
  }

  // ==================================================================
  //   INTENTS — Patterns + handlers
  // ==================================================================
  // Chaque intent : { name, patterns: [regex...], handler(match, originalText) }
  // Le premier qui matche gagne.
  // Les handlers retournent { reply: string } (texte à dire à l'utilisateur)
  // ==================================================================

  const INTENTS = [
    // ---------- LECTURE : Chiffre d'affaires ----------
    {
      name: "ca_du_mois",
      patterns: [
        /\b(quel|combien).*\b(c\.?a\.?|chiffre d'affaires?|revenus?)\b.*\b(ce mois|du mois|maintenant)\b/i,
        /\b(c\.?a\.?|chiffre d'affaires?|revenus?)\b.*\b(ce mois|du mois)\b/i,
        /^(c\.?a\.?|chiffre d'affaires?|revenus?)( du mois)?\.?$/i
      ],
      handler() {
        const ca = window.BIZ ? null : null; // BIZ pas exposé en lecture directe
        // Recalcule via les invoices
        const invoices = getEffectiveInvoices();
        const now = new Date();
        const ym = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`;
        const total = invoices.filter(i => i.paidDate && i.paidDate.startsWith(ym))
                              .reduce((s,i) => s + (i.amount||0), 0);
        return { reply: `Ton chiffre d'affaires ce mois est de ${total.toLocaleString("fr-FR")} euros.` };
      }
    },

    // ---------- LECTURE : Créances ----------
    {
      name: "creances",
      patterns: [
        /\b(combien|qui).*(me doit|nous doit|paye|payer|en attente)\b/i,
        /\b(cr[ée]ances?|impay[ée]s?|en attente de paiement)\b/i
      ],
      handler() {
        const invoices = getEffectiveInvoices();
        const unpaid = invoices.filter(i => !i.paidDate);
        const total = unpaid.reduce((s,i) => s + (i.amount||0), 0);
        const byClient = {};
        unpaid.forEach(i => { byClient[i.client] = (byClient[i.client] || 0) + i.amount; });
        const sorted = Object.entries(byClient).sort((a,b)=>b[1]-a[1]);
        const top = sorted.slice(0,3).map(([c,a]) => `${c} pour ${a.toLocaleString("fr-FR")} euros`).join(", ");
        if (unpaid.length === 0) return { reply: "Aucune créance en cours. Tout est encaissé !" };
        return { reply: `Tu as ${total.toLocaleString("fr-FR")} euros de créances en cours, ${unpaid.length} factures. Les principaux : ${top}.` };
      }
    },

    // ---------- LECTURE : Leads à relancer ----------
    {
      name: "leads",
      patterns: [
        /\b(leads?|prospects?|pipeline)\b/i,
        /\b(qui|quoi).*(relancer|relance|contacter)\b/i
      ],
      handler() {
        const leads = getEffectiveLeads();
        const active = leads.filter(l => ["lead","qualified","proposal"].includes(l.stage));
        const today = new Date().toISOString().slice(0,10);
        const toFollow = active.filter(l => l.nextDueDate && l.nextDueDate <= today);
        if (toFollow.length === 0) {
          const pipeValue = active.reduce((s,l) => s + (l.value||0), 0);
          return { reply: `Aucun lead à relancer aujourd'hui. Tu as ${active.length} leads actifs pour un pipe de ${pipeValue.toLocaleString("fr-FR")} euros.` };
        }
        const names = toFollow.slice(0,3).map(l => l.name).join(", ");
        return { reply: `Tu as ${toFollow.length} leads à relancer en priorité : ${names}.` };
      }
    },

    // ---------- LECTURE : Tâches du jour ----------
    {
      name: "taches_aujourdhui",
      patterns: [
        /\b(t[âa]ches?|todo).*\b(aujourd'?hui|jour|maintenant)\b/i,
        /\b(qu['eè] ?est-ce que|qu['eè] ?ai[\s-]je|qu['eè] ?dois[\s-]je).*\b(faire|aujourd'?hui)\b/i,
        /^(t[âa]ches|aujourd'?hui)\.?$/i
      ],
      handler() {
        const tasks = typeof allProjects === "function"
          ? allProjects().flatMap(p => (p.tasks||[]).map(t => ({...t, _project:p})))
                          .filter(t => !isTaskDone(t.id) && t.due)
          : [];
        const today = new Date().toISOString().slice(0,10);
        const overdue = tasks.filter(t => t.due < today).length;
        const todayTasks = tasks.filter(t => t.due === today);
        const labels = todayTasks.slice(0,3).map(t => t.label).join(", ");
        if (overdue + todayTasks.length === 0) return { reply: "Aucune tâche à faire aujourd'hui." };
        let reply = "";
        if (todayTasks.length) reply += `Tu as ${todayTasks.length} tâches aujourd'hui : ${labels}. `;
        if (overdue) reply += `Et ${overdue} en retard.`;
        return { reply: reply.trim() };
      }
    },

    // ---------- LECTURE : Pas du jour ----------
    {
      name: "pas",
      patterns: [
        /\bcombien.*\bpas\b/i,
        /\b(mes? )?(pas|marche).*(aujourd'?hui|du jour)\b/i
      ],
      handler() {
        const today = new Date().toISOString().slice(0,10);
        const steps = typeof getSteps === "function" ? getSteps(today) : 0;
        const goal = (DATA.personal?.health?.stepsGoal) || 8000;
        return { reply: `Tu as fait ${steps.toLocaleString("fr-FR")} pas aujourd'hui sur un objectif de ${goal.toLocaleString("fr-FR")}.` };
      }
    },

    // ---------- ACTION : Cocher / décocher habitude ----------
    {
      name: "habitude_done",
      patterns: [
        // "J'ai jeûné" / "j'ai prié" — verbe seul à la fin (sans complément)
        // Note : [uû] pour couvrir les accents circonflexes
        /\b(j'?ai|jai)\s+(je[uû]n[ée]|pri[ée]|m[ée]dit[ée]|bu|courru?|nag[ée]|march[ée]|sport|entrain[ée])(?=\s|$|[.!?])/i,
        // "J'ai fait/lu/fini X" — verbe + complément
        /\b(j'?ai|jai)\s+(fait|lu|fini|pri[ée]|je[uû]n[ée]|mang[ée]|bu)\s+(.+)/i,
        // "Coche/Valide/Marque X comme fait/fini"
        /\b(coche|valide|marque)\s+(.+?)\s+(comme|en|en tant que)\s+(fait|fini|cocher)(?=\s|$|[.!?])/i,
        // "X c'est fait" / "X est fait"
        /\b(.+?)\s+(c'?est|est|done|fait)(?=\s|$|[.!?])/i
      ],
      handler(match, text) {
        // Trouve l'habitude correspondante dans la liste
        if (typeof getHabits !== "function") return { reply: "Impossible de marquer cette habitude, fonction indisponible." };
        const habits = getHabits();
        // Heuristiques de matching
        const lowered = text.toLowerCase();
        let habit = null;
        // Quran / Coran
        if (/\b(quran|coran)\b/i.test(text)) habit = habits.find(h => /quran|coran/i.test(h.label));
        // Prière
        else if (/\b(pri[èe]re|fajr|dhuhr|asr|maghrib|isha|5 pri[èe]res)\b/i.test(text)) habit = habits.find(h => /pri[èe]re/i.test(h.label));
        // Sport / marche
        else if (/\b(sport|gym|salle|musculation|musculaire|workout|s[ée]ance)\b/i.test(text)) habit = habits.find(h => /sport|s[ée]ance/i.test(h.label));
        else if (/\b(marche|marcher|pas|10000|8000)\b/i.test(text)) habit = habits.find(h => /marche/i.test(h.label));
        // Jeûne
        else if (/\bje[uû]n[ée]\b/i.test(text)) habit = habits.find(h => /je[uû]n/i.test(h.label));
        // Hydratation
        else if (/\b(bu|hydratation|eau|hydrat)\b/i.test(text)) habit = habits.find(h => /hydrat/i.test(h.label));
        // Dhikr
        else if (/\bdhikr\s*(matin|du matin)?\b/i.test(text)) habit = habits.find(h => /dhikr.*matin/i.test(h.label)) || habits.find(h => /dhikr/i.test(h.label));
        else if (/\bdhikr\s*(soir|du soir)\b/i.test(text)) habit = habits.find(h => /dhikr.*soir/i.test(h.label));
        // Mémo / mémorisation
        else if (/\b(m[ée]morisation|m[ée]moris[ée]|appris)\b/i.test(text)) habit = habits.find(h => /m[ée]moris/i.test(h.label));
        // Étirements
        else if (/\b([ée]tirements?|stretch)\b/i.test(text)) habit = habits.find(h => /[ée]tirements?/i.test(h.label));
        // Coucher
        else if (/\b(couch[ée]|dormir|au lit)\b/i.test(text)) habit = habits.find(h => /coucher|sommeil/i.test(h.label));
        // Fuzzy: extrait le dernier groupe et matche
        else {
          const lastGroup = match[match.length - 1] || match[3] || match[1];
          if (lastGroup) habit = findBest(lastGroup, habits, h => h.label);
        }

        if (!habit) return { reply: "Je n'ai pas trouvé d'habitude correspondante. Tu peux dire par exemple : j'ai fait ma prière, j'ai lu le Quran, j'ai jeûné." };

        // Marque comme fait
        setHabitDone(habit.id, true);
        if (habit.id === "fast" || /je[uû]n/i.test(habit.label)) {
          setFasted(today(), true);
        }
        if (typeof renderPersonal === "function") renderPersonal();
        if (typeof renderStats === "function") renderStats();
        return { reply: `OK, ${habit.label} marqué comme fait pour aujourd'hui.` };
      }
    },

    // ---------- ACTION : Marquer une facture comme payée ----------
    {
      name: "invoice_paid",
      patterns: [
        // "Marque/Note Sol Secur comme payé" — le client est en group 1 grâce au non-capturing group
        /\b(?:marque|note|valide|enregistre)\s+(.+?)\s+(?:comme\s+)?(?:pay[ée]|r[ée]gl[ée])(?=\s|$|[.!?])/i,
        // "Sol Secur a payé" / "Sol Secur m'a payé" — client en group 1
        /^(.+?)\s+(?:a\s+pay[ée]|m'?a\s+pay[ée]|a\s+r[ée]gl[ée]|m'?a\s+r[ée]gl[ée])(?=\s|$|[.!?])/i
      ],
      handler(match, text) {
        // Avec les non-capturing groups, le client est toujours en match[1]
        const clientHint = (match[1] || "").trim();
        const invoices = getEffectiveInvoices();
        // Trouve la facture impayée du client mentionné, la plus ancienne
        const candidates = invoices.filter(i => !i.paidDate)
          .filter(i => norm(i.client).includes(norm(clientHint)) || norm(clientHint).includes(norm(i.client)));
        if (candidates.length === 0) return { reply: `Aucune facture impayée trouvée pour ${clientHint}.` };
        candidates.sort((a,b) => (a.issueDate||"").localeCompare(b.issueDate||""));
        const inv = candidates[0];
        const todayISO = new Date().toISOString().slice(0,10);
        // Marque comme payée via le système CRUD business
        markInvoicePaid(inv.id, todayISO);
        if (window.BIZ && BIZ.refreshAll) BIZ.refreshAll();
        return { reply: `OK, facture de ${inv.client} (${inv.amount} euros) marquée comme payée aujourd'hui.` };
      }
    },

    // ---------- ACTION : Ajouter une tâche ----------
    {
      name: "add_task",
      patterns: [
        /\b(ajoute|ajouter|cr[ée]e?|nouvelle)\s+(?:une?\s+)?t[âa]che\s*[:.]?\s*(.+)/i,
        /\b(rappelle[\s-]?moi|note|noter)\b\s+(?:de\s+|que\s+)?(.+)/i,
        /\bt[âa]che\s*[:.]?\s*(.+)/i
      ],
      handler(match) {
        let text = (match[2] || match[1] || "").trim();
        // Extraire la date si présente
        const dueISO = parseRelativeDate(text);
        // Nettoyer le label : retirer la portion date
        let label = text;
        if (dueISO) {
          label = label
            .replace(/\b(pour\s+|le\s+|d['eè]ici\s+)?(aujourd'?hui|demain|apr[èe]s[\s-]?demain|hier|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(\s+prochain)?\b/gi, "")
            .replace(/\bdans\s+\d+\s+jours?\b/gi, "")
            .replace(/\ble\s+\d{1,2}\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\b/gi, "")
            .replace(/\b\d{1,2}\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\b/gi, "")
            .replace(/\b\d{1,2}[\/-]\d{1,2}(?:[\/-]\d{2,4})?\b/g, "")
            .replace(/\s+/g, " ").trim();
        }
        // Capitalise première lettre
        label = label.charAt(0).toUpperCase() + label.slice(1);

        // À quel projet associer ? Cherche un projet mentionné dans le texte
        const projects = (["adseen","hindi"]).flatMap(u => (typeof getProjects === "function" ? getProjects(u) : []).map(p => ({...p, _universe: u})));
        let targetProject = findBest(text, projects, p => p.name);
        // Sinon : premier projet ADSEEN (fallback)
        if (!targetProject) targetProject = projects[0];
        if (!targetProject) return { reply: "Aucun projet disponible pour ajouter la tâche. Crée d'abord un projet." };

        addTaskToProject(targetProject._universe, targetProject.id, { label, due: dueISO || undefined });
        if (typeof renderToday === "function") renderToday();
        if (typeof renderUniverse === "function") renderUniverse(targetProject._universe);
        const dueWord = dueISO === today() ? "aujourd'hui" : dueISO ? `pour le ${dueISO.split("-").reverse().join("/")}` : "sans date";
        return { reply: `OK, tâche "${label}" ajoutée au projet ${targetProject.name}, ${dueWord}.` };
      }
    },

    // ---------- FALLBACK : commande inconnue ----------
    {
      name: "unknown",
      patterns: [/.*/],
      handler() {
        return { reply: "Je n'ai pas compris. Tu peux essayer : ajoute une tâche, quel est mon chiffre d'affaires, j'ai fait ma prière, ou marque Sol Secur comme payé." };
      }
    }
  ];

  // ==================================================================
  //   Helpers pour récupérer les données (depuis app.js / business.js)
  // ==================================================================
  function getEffectiveInvoices() {
    // Réplique la logique business.js getInvoices() qui est dans IIFE
    const refs = DATA.adseen_business?.invoices || [];
    const user = JSON.parse(localStorage.getItem("gd:biz:invoices:user") || "[]");
    const deleted = new Set(JSON.parse(localStorage.getItem("gd:biz:invoices:deleted") || "[]"));
    const edits = JSON.parse(localStorage.getItem("gd:biz:invoices:edits") || "{}");
    return [...refs.filter(i => !deleted.has(i.id)), ...user]
      .map(inv => edits[inv.id] ? { ...inv, ...edits[inv.id] } : inv);
  }
  function getEffectiveLeads() {
    const refs = DATA.adseen_business?.leads || [];
    const user = JSON.parse(localStorage.getItem("gd:biz:leads:user") || "[]");
    const deleted = new Set(JSON.parse(localStorage.getItem("gd:biz:leads:deleted") || "[]"));
    const edits = JSON.parse(localStorage.getItem("gd:biz:leads:edits") || "{}");
    const result = [...refs.filter(l => !deleted.has(l.id)), ...user]
      .map(l => edits[l.id] ? { ...l, ...edits[l.id] } : l);
    result.forEach(l => {
      const s = localStorage.getItem(`gd:lead-stage:${l.id}`);
      if (s) l.stage = s;
    });
    return result;
  }
  function markInvoicePaid(invoiceId, paidDate) {
    const refs = DATA.adseen_business?.invoices || [];
    const user = JSON.parse(localStorage.getItem("gd:biz:invoices:user") || "[]");
    const edits = JSON.parse(localStorage.getItem("gd:biz:invoices:edits") || "{}");
    // Cherche l'invoice
    const isRef = refs.some(i => i.id === invoiceId);
    if (isRef) {
      const ref = refs.find(i => i.id === invoiceId);
      edits[invoiceId] = { ...ref, ...(edits[invoiceId] || {}), paidDate };
      localStorage.setItem("gd:biz:invoices:edits", JSON.stringify(edits));
    } else {
      const idx = user.findIndex(i => i.id === invoiceId);
      if (idx >= 0) {
        user[idx] = { ...user[idx], paidDate };
        localStorage.setItem("gd:biz:invoices:user", JSON.stringify(user));
      }
    }
  }

  // ==================================================================
  //   Dispatcher
  // ==================================================================
  function processCommand(text) {
    if (!text || !text.trim()) return { reply: "" };
    console.log("[Voice] Commande :", text);
    for (const intent of INTENTS) {
      for (const re of intent.patterns) {
        const m = text.match(re);
        if (m) {
          console.log(`[Voice] Intent : ${intent.name}`);
          try {
            return intent.handler(m, text);
          } catch (e) {
            console.error("[Voice] Erreur handler :", e);
            return { reply: "Désolé, j'ai eu un problème en exécutant la commande." };
          }
        }
      }
    }
    return { reply: "Je n'ai pas compris ce que tu as dit." };
  }

  // ==================================================================
  //   Reconnaissance vocale
  // ==================================================================
  function getRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    if (recognition) return recognition;
    recognition = new SR();
    recognition.lang = "fr-FR";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    return recognition;
  }

  function startListening() {
    const rec = getRecognition();
    if (!rec) {
      speak("La reconnaissance vocale n'est pas disponible sur ce navigateur.");
      updateUI("error", "Reconnaissance vocale non disponible");
      return;
    }
    if (isListening) { rec.stop(); return; }
    updateUI("listening", "Écoute…");

    let finalTranscript = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalTranscript += r[0].transcript;
        else interim += r[0].transcript;
      }
      updateUI("listening", finalTranscript || interim);
    };
    rec.onerror = (e) => {
      console.warn("[Voice] error", e);
      isListening = false;
      updateUI("error", e.error === "no-speech" ? "Je n'ai rien entendu" : "Erreur micro : " + e.error);
      setTimeout(() => updateUI("idle"), 2500);
    };
    rec.onend = () => {
      isListening = false;
      if (finalTranscript.trim()) {
        updateUI("processing", finalTranscript);
        const result = processCommand(finalTranscript);
        if (result.reply) {
          updateUI("replying", result.reply);
          speak(result.reply);
          setTimeout(() => updateUI("idle"), Math.max(2000, result.reply.length * 60));
        } else {
          updateUI("idle");
        }
      } else {
        updateUI("idle");
      }
    };

    try {
      rec.start();
      isListening = true;
    } catch (e) {
      console.error("[Voice] start failed", e);
      updateUI("error", "Impossible de démarrer le micro");
      setTimeout(() => updateUI("idle"), 2500);
    }
  }

  function stopListening() {
    if (recognition && isListening) recognition.stop();
  }

  // ==================================================================
  //   UI : Bouton flottant + bulle de transcript
  // ==================================================================
  function updateUI(state, message) {
    const btn = document.getElementById("voice-btn");
    const bubble = document.getElementById("voice-bubble");
    if (!btn || !bubble) return;
    btn.dataset.state = state;
    if (state === "idle") {
      bubble.classList.remove("is-visible");
      bubble.textContent = "";
    } else {
      bubble.classList.add("is-visible");
      bubble.dataset.state = state;
      bubble.textContent = message || "";
    }
  }

  function injectUI() {
    if (document.getElementById("voice-btn")) return;
    const btn = document.createElement("button");
    btn.id = "voice-btn";
    btn.className = "voice-btn";
    btn.dataset.state = "idle";
    btn.setAttribute("aria-label", "Activer la commande vocale");
    btn.innerHTML = `
      <span class="voice-btn__icon">🎙</span>
      <span class="voice-btn__rings">
        <span class="voice-btn__ring"></span>
        <span class="voice-btn__ring"></span>
        <span class="voice-btn__ring"></span>
      </span>
    `;
    btn.addEventListener("click", startListening);
    document.body.appendChild(btn);

    const bubble = document.createElement("div");
    bubble.id = "voice-bubble";
    bubble.className = "voice-bubble";
    document.body.appendChild(bubble);

    // Raccourci clavier : espace + cmd
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.code === "Space") {
        e.preventDefault();
        startListening();
      }
    });
  }

  // ==================================================================
  //   Init
  // ==================================================================
  function init() {
    injectUI();
    // Charge les voix (asynchrone sur Safari)
    if (synth.onvoiceschanged !== undefined) {
      synth.onvoiceschanged = () => { frenchVoice = pickFrenchVoice(); };
    }
    setTimeout(() => { frenchVoice = pickFrenchVoice(); }, 200);
  }

  window.Voice = { startListening, stopListening, processCommand, speak };
  document.addEventListener("DOMContentLoaded", init);
})();
