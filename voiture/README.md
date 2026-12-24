# 🚗 Ma Voiture — échéances & rappels

Petite appli (pensée pour le téléphone) qui liste tout ce qu'il faut faire pour la voiture :
assurance, contrôle technique, révision, vidange, pneus, crédit/LOA, papiers…

- **Liste triée** par date, avec couleur : vert (OK), orange (< 30 jours), rouge (en retard).
- **Photos** : joignez la photo de l'attestation d'assurance, du PV de contrôle technique, de la facture du garage…
- **Récurrence** : « ✓ Fait » repousse automatiquement à la prochaine date (assurance +1 an, CT +2 ans…).
- **Contrôle technique calculé tout seul** à partir de la date de 1ʳᵉ mise en circulation (1er CT à 4 ans, puis tous les 2 ans).
- **Kilométrage** : « ou à 60 000 km » avec le compteur restant.
- **Partagé entre les appareils** derrière le code des documents : `api/donnees.js` fusionne les changements dans un stockage Vercel Blob privé (`ma-voiture`), avec une copie par jour. Fonctionne aussi hors ligne.
- `seed.json` n'est plus publié sur le site. Quand il change dans le dépôt, seuls les champs modifiés sont repris sur tous les appareils.
- Sauvegarde/restauration en JSON (photos incluses).

## Les rappels sur le téléphone

| Bouton | Ce qu'il fait |
|---|---|
| **📅 Calendrier** / **📅 Tout au calendrier** | Télécharge un fichier `.ics` avec les rappels intégrés (ex. 2 mois, 1 mois, 1 semaine avant, à 9 h). **iPhone** : il s'ouvre directement dans Calendrier → « Tout ajouter ». Les notifications arrivent même appli fermée. |
| **Google Agenda** | Ouvre l'événement pré-rempli dans Google Agenda (Android). Les rappels utilisés sont ceux par défaut de votre agenda Google — réglez-les dans l'événement si besoin. |
| **🔔 Notifications de l'appli** (⚙︎) | Bonus : notification quand vous ouvrez l'appli et qu'une échéance approche. |

> Quand une échéance change (après « ✓ Fait »), ré-exportez-la vers le calendrier.

## Installer sur le téléphone

L'appli est un simple site statique. Il faut la servir en **HTTPS** (obligatoire pour l'installer et recevoir les notifications).

### Sur ton VPS (recommandé)

**En une commande**, connecté en SSH sur le VPS (Debian / Ubuntu) :

```bash
curl -fsSL https://raw.githubusercontent.com/AdseenMarketing/g-dashboard-starter/claude/quirky-fermi-qtruto/voiture/deploy/install-vps.sh | sudo bash -s -- voiture.ton-domaine.com
```

Le script récupère l'appli, l'installe dans `/var/www/ma-voiture` et active le HTTPS (Caddy, ou nginx + certbot si nginx est déjà installé). Sans nom de domaine, il la sert sur `http://IP-du-VPS:8080`. Relancer la commande met l'appli à jour.

**Ou à la main :**

1. Crée un sous-domaine (ex. `voiture.ton-domaine.com`) qui pointe vers l'IP du VPS (enregistrement DNS de type A).
2. Depuis ton ordinateur : `./voiture/deploy/deploy.sh utilisateur@ip-du-vps` (copie les fichiers dans `/var/www/ma-voiture`).
3. Sur le VPS, active le HTTPS :
   - avec **Caddy** (le plus simple) : `sudo apt install caddy`, puis ajoute le bloc de `deploy/Caddyfile` dans `/etc/caddy/Caddyfile` et lance `sudo systemctl reload caddy` ;
   - ou avec **nginx** + certbot : voir `deploy/nginx.conf`.
4. Ouvre `https://voiture.ton-domaine.com` sur le téléphone, puis **Partager → Sur l'écran d'accueil** (iPhone) ou **⋮ → Installer l'application** (Android).

> Tes données (échéances, photos) restent **dans le téléphone**. Le serveur ne sert que l'appli et `seed.json` (véhicule et échéances de départ, sans nom ni numéro de document). Pour la protéger par mot de passe, décommente `basicauth` dans le Caddyfile.

### Sans serveur

Netlify Drop ou Vercel : glisse-dépose le dossier `voiture/`.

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

Types : `assurance`, `ct`, `revision`, `vidange`, `pneus`, `freins`, `batterie`, `financement`, `vignette`, `papiers`, `autre`.
`car.country` : `FR` (CT à 4 ans puis tous les 2 ans) ou `MA` (visite à 5 ans puis tous les ans). `car.currency` : `EUR` ou `MAD`.
