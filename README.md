# G-Dashboard — Starter

Un **command center personnel** pour ton activité freelance / agence :
factures, paiements, abonnements (MRR), pipeline leads, projets clients,
habitudes du jour.

100 % local, 100 % offline, 100 % à toi.
Aucun compte, aucune base de données, aucune dépendance cloud.

> **Bonus :** ce starter est livré avec un prompt prêt à coller dans
> [claude.ai](https://claude.ai) pour modifier le dashboard sans savoir
> coder. Voir [`CLAUDE_PROMPT.md`](CLAUDE_PROMPT.md).

---

## Démarrage (macOS / Linux)

```bash
# 1. Décompresse le ZIP, ouvre un terminal dans le dossier
cd G-Dashboard-Starter

# 2. Lance le serveur
python3 server.py

# 3. Ouvre http://localhost:4739 dans ton navigateur
```

Ou plus simple sur Mac : double-clique sur **`start.command`**.
(Première fois → clic droit > Ouvrir, pour autoriser le script.)

## Démarrage (Windows)

```powershell
cd G-Dashboard-Starter
python server.py
# puis ouvre http://localhost:4739
```

> Tu n'as pas Python ? Installe-le depuis [python.org](https://python.org/downloads/)
> (la version 3.x — par défaut sur Mac et Linux).

---

## Ce que tu vois au premier lancement

Le dashboard charge **3 exemples** dans chaque widget pour que tu
visualises tout de suite à quoi ça sert :

| Widget | Exemples livrés |
|---|---|
| Finance — Encaissé | 1 facture payée (2 400 €) |
| Finance — En attente | 1 facture en attente (1 800 €) |
| Finance — Abonnements | 1 abonnement mensuel (800 €) |
| Pipeline | 3 leads à 3 étapes différentes |
| Projets | 2 projets exemples |
| Habitudes | 3 habitudes types |

Remplace les exemples par tes propres données dans **`data.js`**, ou
demande à Claude de le faire pour toi (voir `CLAUDE_PROMPT.md`).

---

## Bonus : appli « Ma Voiture »

Le dossier [`voiture/`](voiture/README.md) contient une petite appli mobile pour suivre
assurance, contrôle technique, révision… avec rappels dans l'agenda du téléphone.
En local : http://localhost:4739/voiture/

---

## Comment ça stocke mes données ?

- Les exemples sont dans **`data.js`** (un seul fichier, commenté en
  français).
- Les données que tu saisis à la main dans l'UI (factures,
  paiements, habitudes cochées du jour) sont stockées dans le
  **`localStorage`** de ton navigateur.

Pour exporter / partager le dashboard sur une autre machine : copie
le dossier entier. Pour repartir à zéro : ouvre la console du navigateur
(`F12`) et tape `localStorage.clear()`.

---

## Personnaliser sans savoir coder

Ouvre [`CLAUDE_PROMPT.md`](CLAUDE_PROMPT.md), copie le bloc gris dans
[claude.ai](https://claude.ai), et demande tes modifs en langage
naturel. Claude te renvoie le code à coller.

Exemples de demandes :
- *"Renomme l'onglet `business` en `Mon Atelier`."*
- *"Change la couleur d'accent du cyan vers un violet."*
- *"Ajoute un widget `Méditation` dans les habitudes."*

---

## Stack & dépendances

- Vanilla HTML / CSS / JS (zero framework, zero build)
- Python 3 (serveur local — déjà installé sur Mac et Linux)
- Polices : Orbitron, Space Grotesk, JetBrains Mono (Google Fonts)
- Optionnel : intégration [Cal.com](https://cal.com) pour ton agenda
  (clé API à mettre dans `secrets.json`, voir `secrets.json.example`)

---

## Licence

MIT — fais-en ce que tu veux, y compris en projet commercial.
Si ça t'a servi, un retour à [adseendigital@gmail.com](mailto:adseendigital@gmail.com)
me ferait plaisir.

---

Made with care by [Adseen](https://adseen.io).
