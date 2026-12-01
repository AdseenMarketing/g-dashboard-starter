#!/usr/bin/env bash
# ------------------------------------------------------------------
# Ma Voiture — installation / mise à jour sur un VPS (Debian / Ubuntu)
#
# À lancer SUR le VPS :
#   curl -fsSL https://raw.githubusercontent.com/AdseenMarketing/g-dashboard-starter/claude/quirky-fermi-qtruto/voiture/deploy/install-vps.sh | sudo bash -s -- voiture.ton-domaine.com
#
# - Avec un nom de domaine (qui pointe déjà vers l'IP du VPS) : HTTPS automatique.
# - Sans argument : servie en HTTP sur l'IP du VPS, port 8080 (pratique pour tester,
#   mais l'installation sur l'écran d'accueil et les notifications demandent le HTTPS).
# - Relancer la même commande met l'appli à jour.
# ------------------------------------------------------------------
set -euo pipefail

DOMAIN="${1:-}"
BRANCH="${BRANCH:-claude/quirky-fermi-qtruto}"
REPO="https://github.com/AdseenMarketing/g-dashboard-starter.git"
SRC=/opt/ma-voiture
WEB=/var/www/ma-voiture

[ "$(id -u)" -eq 0 ] || { echo "Lance ce script avec sudo."; exit 1; }
command -v apt-get >/dev/null || { echo "Ce script est prévu pour Debian / Ubuntu."; exit 1; }

echo "==> Récupération de l'appli ($BRANCH)"
command -v git >/dev/null || { apt-get update -qq; apt-get install -y -qq git; }
if [ -d "$SRC/.git" ]; then
  git -C "$SRC" fetch -q origin "$BRANCH"
  git -C "$SRC" checkout -q -B "$BRANCH" FETCH_HEAD
else
  git clone -q --depth 1 --branch "$BRANCH" "$REPO" "$SRC"
fi
mkdir -p "$WEB"
cp -a "$SRC/voiture/." "$WEB/"
rm -rf "$WEB/deploy" "$WEB/google-sheet" "$WEB/README.md"

if [ -n "$DOMAIN" ]; then SITE="$DOMAIN"; else SITE=":8080"; fi

if systemctl is-active --quiet nginx 2>/dev/null; then
  echo "==> nginx détecté : ajout du site"
  LISTEN="80"; NAME="${DOMAIN:-_}"
  [ -z "$DOMAIN" ] && LISTEN="8080"
  cat > /etc/nginx/sites-available/ma-voiture <<EOF
server {
    listen $LISTEN;
    server_name $NAME;
    root $WEB;
    index index.html;
    location = /sw.js     { add_header Cache-Control "no-cache"; }
    location = /seed.json { add_header Cache-Control "no-cache"; }
    location / { try_files \$uri \$uri/ /index.html; }
}
EOF
  ln -sf /etc/nginx/sites-available/ma-voiture /etc/nginx/sites-enabled/ma-voiture
  nginx -t && systemctl reload nginx
  if [ -n "$DOMAIN" ]; then
    command -v certbot >/dev/null || apt-get install -y -qq certbot python3-certbot-nginx
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect || \
      echo "⚠ Certificat HTTPS non obtenu : vérifie que $DOMAIN pointe bien vers ce serveur, puis relance."
  fi
else
  echo "==> Installation / configuration de Caddy (HTTPS automatique)"
  if ! command -v caddy >/dev/null; then
    apt-get update -qq
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy
  fi
  mkdir -p /etc/caddy/sites
  cat > /etc/caddy/sites/ma-voiture.caddy <<EOF
$SITE {
	root * $WEB
	file_server
	encode gzip
	@nocache path /sw.js /seed.json /index.html /
	header @nocache Cache-Control "no-cache"
}
EOF
  grep -q 'import sites/\*' /etc/caddy/Caddyfile 2>/dev/null || echo 'import sites/*' >> /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
  systemctl enable --now caddy >/dev/null 2>&1 || true
  systemctl reload caddy
fi

if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  if [ -n "$DOMAIN" ]; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; else ufw allow 8080/tcp >/dev/null; fi
fi

IP="$(curl -fsS4 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"
echo
if [ -n "$DOMAIN" ]; then
  echo "✓ Ma Voiture est en ligne : https://$DOMAIN"
else
  echo "✓ Ma Voiture est en ligne : http://$IP:8080"
  echo "  (pour l'installer sur le téléphone, relance avec un nom de domaine pour avoir le HTTPS)"
fi
