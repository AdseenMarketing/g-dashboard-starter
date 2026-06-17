// G-Dashboard — STARTER DATA
// =================================================================
// Données d'exemple minimales pour montrer comment fonctionne
// chaque widget. Remplace librement les valeurs par les tiennes,
// ou demande à Claude.ai de les modifier (voir CLAUDE_PROMPT.md).
// =================================================================

const DATA = {
  _starter: true,

  user: {
    name: "Ton prénom",
    defaultTab: "business",
    intention: "Une phrase qui te motive en haut du dashboard.",

    // Coordonnées affichées sur les PDF de factures
    company: {
      name: "Mon Agence",
      legalLine: "Mon Agence — SIRET 000 000 000 00000",
      address: [
        "1 rue de l'Exemple",
        "75000 Paris",
        "France"
      ],
      phone: "+33 1 23 45 67 89",
      website: "monagence.fr",
      logoPath: "",
      logoWhitePath: "",
      defaultCurrency: "EUR",
      bank: {
        beneficiary: "MON AGENCE",
        iban: "FR00 0000 0000 0000 0000 0000 000",
        bic: "AAAAFRPP",
        institution: "Ma Banque",
        institutionAddress: "Paris, France"
      },
      legalNote: "Paiement à 14 jours date de facture."
    }
  },

  // ===============================================================
  //                    UNIVERS PRO
  // ===============================================================
  // Chaque "univers" est un onglet dans le dashboard.
  // Pour ajouter un 2ème univers (ex: side-project), copie tout le
  // bloc `adseen` ci-dessous et renomme la clé (ex: `sideproject`).
  // Pense à ajouter le tab correspondant dans index.html.
  universes: {

    // ⚠ La clé "adseen" est utilisée comme identifiant technique dans
    // le HTML (data-tab, data-universe). Tu peux changer le `label`
    // affiché ci-dessous, mais garde la clé "adseen" telle quelle —
    // ou alors renomme partout dans index.html.
    adseen: {
      label: "MON BUSINESS",
      subtitle: "Clients & projets en cours",
      projects: [
        {
          id: "ex-client-1",
          name: "Client Exemple A",
          stack: "WordPress • SEO",
          status: "ok",
          description: "Description courte du projet : ce qu'on fait pour ce client, où on en est.",
          progress: 65,
          metrics: [
            { label: "Trafic /mois", value: "12K" },
            { label: "Conversions", value: "2.4%" }
          ],
          links: [{ label: "Site", href: "https://example.com" }],
          nextAction: "Prochaine action concrète",
          tasks: [
            { id: "ex-1-t1", label: "Tâche à faire cette semaine", due: "2026-06-25" },
            { id: "ex-1-t2", label: "Autre tâche sans date butoir" }
          ]
        },
        {
          id: "ex-client-2",
          name: "Client Exemple B",
          stack: "Shopify • Content",
          status: "watch",
          description: "Un autre projet, statut \"watch\" — ce qu'il faut surveiller.",
          progress: 40,
          metrics: [
            { label: "Pages",  value: "32" },
            { label: "Top 10", value: "8" }
          ],
          links: [],
          nextAction: "Audit du tunnel de conversion",
          tasks: []
        }
      ]
    }
  },

  // ===============================================================
  //                   PERSONNEL — Habitudes
  // ===============================================================
  personal: {
    habits: [
      { id: "h-1", label: "Lecture 30 min", icon: "📖", category: "spirit", keyStreak: true },
      { id: "h-2", label: "Marche 10 000 pas", icon: "👟", category: "health", keyStreak: true },
      { id: "h-3", label: "Hydratation (2L)", icon: "💧", category: "health" }
    ],
    health: {
      stepsGoal: 10000,
      sportSessionsGoalWeekly: 3,
      stepsHistory: [],
      weeklyPlan: [
        { day: "Lundi",    session: "Course 5 km" },
        { day: "Mardi",    session: "Musculation" },
        { day: "Mercredi", session: "Marche longue" },
        { day: "Jeudi",    session: "Musculation" },
        { day: "Vendredi", session: "Repos" },
        { day: "Samedi",   session: "Sortie vélo" },
        { day: "Dimanche", session: "Étirements" }
      ]
    }
  },

  // ===============================================================
  //              BUSINESS — Finance & Pipeline
  // ===============================================================
  adseen_business: {
    monthlyTarget: 10000,

    invoices: [
      // 1 facture déjà payée ce mois (alimente le widget "Encaissé")
      { id: "ex-inv-001", client: "Client Exemple A", amount: 2400, currency: "EUR",
        issueDate: "2026-06-01", dueDate: "2026-06-30", paidDate: "2026-06-05",
        description: "Prestation SEO juin" },

      // 1 facture en attente (alimente le widget "En attente")
      { id: "ex-inv-002", client: "Client Exemple B", amount: 1800, currency: "EUR",
        issueDate: "2026-06-08", dueDate: "2026-07-08",
        description: "Audit + recommandations", paidDate: null },

      // 1 abonnement récurrent (alimente le widget "Abonnements / MRR")
      { id: "ex-sub-001", client: "Client Exemple A", amount: 800, currency: "EUR",
        issueDate: "2026-06-01", dueDate: "2026-06-15", paidDate: "2026-06-04",
        description: "Maintenance mensuelle", recurring: "monthly" }
    ],

    leads: [
      // 1 lead à chaque étape du pipeline (montre la kanban)
      { id: "ex-l-001", name: "Prospect Frais", contact: "Premier contact",
        source: "Recommandation", value: 3000, stage: "lead",
        createdAt: "2026-06-10", lastContact: "2026-06-10",
        nextAction: "Premier call de découverte", nextDueDate: "2026-06-22" },

      { id: "ex-l-002", name: "Prospect Qualifié", contact: "Décideur identifié",
        source: "Cold email", value: 5000, stage: "qualified",
        createdAt: "2026-06-05", lastContact: "2026-06-15",
        nextAction: "Envoyer proposition" },

      { id: "ex-l-003", name: "Prospect Proposal", contact: "Devis envoyé",
        source: "LinkedIn", value: 4200, stage: "proposal",
        createdAt: "2026-05-28", lastContact: "2026-06-12",
        nextAction: "Relance signature", nextDueDate: "2026-06-23" }
    ]
  },

  // ===============================================================
  //              SEO — Opérations (optionnel)
  // ===============================================================
  // Vide par défaut. Si tu fais du SEO en agence, ajoute tes sites ici.
  adseen_seo: {
    sites: []
  }
};
