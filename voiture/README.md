# 🚗 Ma Voiture — échéances & rappels

Petite appli (pensée pour le téléphone) qui liste tout ce qu'il faut faire pour la voiture :
assurance, contrôle technique, révision, vidange, pneus, crédit/LOA, papiers…

- **Liste triée** par date, avec couleur : vert (OK), orange (< 30 jours), rouge (en retard).
- **Photos** : joignez la photo de l'attestation d'assurance, du PV de contrôle technique, de la facture du garage…
- **Récurrence** : « ✓ Fait » repousse automatiquement à la prochaine date (assurance +1 an, CT +2 ans…).
- **Contrôle technique calculé tout seul** à partir de la date de 1ʳᵉ mise en circulation (1er CT à 4 ans, puis tous les 2 ans).
- **Kilométrage** : « ou à 60 000 km » avec le compteur restant.
- 100 % local, hors ligne, aucune donnée envoyée sur Internet. Sauvegarde/restauration en JSON (photos incluses).

## Les rappels sur le téléphone

| Bouton | Ce qu'il fait |
|---|---|
| **📅 Calendrier** / **📅 Tout au calendrier** | Télécharge un fichier `.ics` avec les rappels intégrés (ex. 2 mois, 1 mois, 1 semaine avant, à 9 h). **iPhone** : il s'ouvre directement dans Calendrier → « Tout ajouter ». Les notifications arrivent même appli fermée. |
| **Google Agenda** | Ouvre l'événement pré-rempli dans Google Agenda (Android). Les rappels utilisés sont ceux par défaut de votre agenda Google — réglez-les dans l'événement si besoin. |
| **🔔 Notifications de l'appli** (⚙︎) | Bonus : notification quand vous ouvrez l'appli et qu'une échéance approche. |

> Quand une échéance change (après « ✓ Fait »), ré-exportez-la vers le calendrier.

## Installer sur le téléphone

L'appli est un simple site statique (dossier `voiture/`). Il faut la mettre en ligne en HTTPS, par exemple :

1. **GitHub Pages** : Settings → Pages → Branch `main`, dossier `/ (root)` → l'appli sera sur
   `https://<compte>.github.io/g-dashboard-starter/voiture/`.
   *(Sur un dépôt privé, GitHub Pages demande un abonnement payant ; sinon Netlify Drop ou Vercel font l'affaire : glissez-déposez le dossier `voiture/`.)*
2. Ouvrez l'adresse sur le téléphone puis **Partager → Sur l'écran d'accueil** (iPhone, Safari) ou **⋮ → Installer l'application** (Android, Chrome).

En local, sur l'ordinateur : `python3 server.py` puis http://localhost:4739/voiture/

## Pré-remplir les échéances

`seed.json` est chargé au tout premier lancement (si la liste est vide) :

```json
{
  "car": { "name": "Peugeot 208", "plate": "AB-123-CD", "km": 48200, "firstReg": "2021-03-15" },
  "items": [
    { "type": "assurance", "title": "Assurance", "date": "2026-12-10", "every": 12, "reminders": [30, 7] }
  ]
}
```

Types : `assurance`, `ct`, `revision`, `vidange`, `pneus`, `freins`, `batterie`, `financement`, `papiers`, `autre`.
