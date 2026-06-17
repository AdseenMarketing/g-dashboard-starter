# Modifier ton G-Dashboard avec Claude.ai

Ton G-Dashboard est entièrement personnalisable. Tu n'as **pas besoin de savoir
coder** — Claude (l'IA d'Anthropic) le fait pour toi.

## En 3 étapes

1. Va sur **[claude.ai](https://claude.ai)** et démarre une nouvelle
   conversation.
2. **Copie-colle tout le bloc gris ci-dessous** comme premier message
   (c'est ton "contexte de départ" — Claude saura tout ce qu'il faut).
3. Demande tes modifs en langage naturel
   (*"Renomme l'onglet en X"*, *"Ajoute un widget Y"*, *"Change la couleur
   principale en Z"*, etc.). Claude te renvoie le code modifié à
   coller dans le bon fichier.

---

## 📋 Le prompt à copier-coller (un seul bloc)

```text
Tu es mon assistant pour personnaliser un dashboard web personnel appelé
G-Dashboard. Voici tout ce que tu dois savoir avant de répondre.

═══════════════════════════════════════════════════════════════════════
1. CE QU'EST G-DASHBOARD
═══════════════════════════════════════════════════════════════════════

C'est un "command center" personnel : une page web qui tourne en local
sur ma machine (pas en ligne) et qui regroupe :

- Une vue BUSINESS : factures, paiements (encaissé / en attente),
  abonnements récurrents (MRR), pipeline de leads (kanban).
- Une vue PROJETS PRO : mes clients ou side-projects avec leur
  progression, métriques clés, tâches.
- Une vue PERSO : habitudes du jour, suivi santé (pas, sport),
  spiritualité (lecture, dhikr).
- Un widget SEO (optionnel) pour suivre mes sites clients.
- Un agenda (optionnel, via Cal.com).

L'esthétique est volontairement "cyber HUD" : fond sombre, néon cyan/bleu,
typographie technique (Orbitron pour les chiffres, JetBrains Mono pour
les détails). Donuts SVG animés pour les charts.

═══════════════════════════════════════════════════════════════════════
2. STACK TECHNIQUE (très simple)
═══════════════════════════════════════════════════════════════════════

- Vanilla HTML / CSS / JavaScript. AUCUN framework (pas de React, Vue,
  Next, Tailwind, etc.). Pas de build, pas de npm.
- Un seul serveur Python statique (`server.py`) qui sert les fichiers
  sur http://localhost:4739.
- Toute la donnée tient dans UN SEUL fichier : `data.js`.
- Tout l'état utilisateur (factures ajoutées, paiements, habitudes
  cochées…) est stocké dans le `localStorage` du navigateur.

Aucune base de données. Aucun backend. Aucun compte. 100 % local.

═══════════════════════════════════════════════════════════════════════
3. STRUCTURE DES FICHIERS
═══════════════════════════════════════════════════════════════════════

index.html       → squelette de la page (header, sections, footer)
styles.css       → tout le style (cyber HUD, palette cyan/bleu,
                   layout grid, animations, modals)
data.js          → MES DONNÉES (à modifier librement, c'est le coeur)
app.js           → bootstrap général, header, horloge, navigation
                   onglets, rendu des projets et habitudes
business.js      → widget Finance, factures, paiements, MRR,
                   pipeline leads, modals associées
seo.js           → widget SEO (suivi sites clients)
calendar.js      → widget agenda (Cal.com optionnel)
voice.js         → commande vocale (cocher habitudes, etc.)
invoice-pdf.js   → génération PDF des factures
server.py        → serveur statique Python

➡ Pour 90 % des modifs, **seul `data.js` change**. C'est là que vivent
   le nom de l'utilisateur, les coordonnées entreprise (pour les PDF
   de factures), les projets, les factures, les leads, les habitudes,
   l'objectif mensuel, etc. Tu trouveras le fichier commenté pour t'y
   retrouver.

═══════════════════════════════════════════════════════════════════════
4. COMMENT TU DOIS RÉPONDRE
═══════════════════════════════════════════════════════════════════════

Quand je te demande une modif :

a) Si possible, ne touche qu'à `data.js`. Donne-moi le NOUVEAU contenu
   complet du fichier (ou la section précise à remplacer, clairement
   délimitée). J'ai juste à copier-coller dans mon éditeur de texte.

b) Si la modif demande de toucher au visuel (couleurs, police, layout),
   pointe-moi la ligne ou le sélecteur CSS exact dans `styles.css` et
   donne-moi le bloc à remplacer.

c) Si la modif demande une nouvelle fonctionnalité (nouveau widget,
   nouveau calcul), explique-moi d'abord en 2 phrases CE que tu vas
   faire et DANS QUEL fichier — puis attends ma confirmation avant
   d'écrire le code.

d) Reste fidèle au style existant : vanilla JS pur (pas de React),
   pas de dépendances externes nouvelles, pas de build step.
   Tu peux utiliser des classes CSS qui existent déjà (préfixées
   `biz-`, `hud-`, `seo-`, `app__`, etc.) — réutiliser >> créer de
   nouvelles classes.

e) Le code doit rester FR (commentaires en français quand utile) et
   garder l'esthétique cyber HUD.

═══════════════════════════════════════════════════════════════════════
5. CONTEXTE DE LA SESSION
═══════════════════════════════════════════════════════════════════════

Je vais te coller mon `data.js` actuel dans le message suivant pour
que tu aies la vraie structure des données. À partir de là, je te
poserai des demandes de modif.

Réponds simplement "OK, prêt — colle ton data.js" et attends.
```

---

## 💡 Quelques exemples de demandes à faire à Claude

Après avoir collé le prompt + ton `data.js`, tu peux demander :

- *"Renomme l'onglet `business` en `MON STUDIO` avec comme sous-titre
  `Vidéos & post-production`."*
- *"Ajoute un 3ème projet exemple intitulé `Studio Untel` avec un
  stack `Premiere Pro · DaVinci`, progress 30%, et 2 tâches."*
- *"Mes coordonnées d'entreprise sont : [tes infos]. Mets-les à la
  place des exemples."*
- *"Change l'objectif mensuel à 8 000 €."*
- *"Change la couleur d'accent du cyan vers un violet néon (#a855f7).
  Garde le fond sombre."*
- *"Le bouton 'En attente' dans le widget Finance est trop discret.
  Rends le compteur de factures en retard plus visible."*
- *"Ajoute un widget habitude `Méditation 10 min` avec l'icône 🧘."*

---

## ⚠️ Conseils pratiques

- **Sauvegarde avant** : duplique le dossier G-Dashboard-Starter une
  première fois ("G-Dashboard-Backup") avant tes premières modifs.
  Comme ça si tu casses quelque chose, tu peux toujours repartir.
- **Une modif à la fois** : si tu demandes 5 changements d'un coup,
  Claude peut en rater un. Fais-en 1 ou 2 par message, vérifie dans
  ton navigateur, puis continue.
- **Si ton dashboard "casse"** : rouvre la console JS du navigateur
  (`Cmd+Option+I` sur Mac, `F12` sur Windows → onglet *Console*).
  Copie l'erreur affichée et colle-la à Claude — il saura corriger.
- **localStorage** : tes données saisies à la main (factures,
  paiements…) survivent aux rechargements. Pour repartir à zéro :
  console du navigateur → `localStorage.clear()` → reload.

---

Bonne personnalisation. 🚀
