#!/bin/bash
# G-Dashboard Starter — double-clique ce fichier pour démarrer le dashboard.
# (Sur Mac : clic droit > Ouvrir la première fois pour autoriser le script.)

set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE" || exit 1

PORT=4739
URL="http://localhost:${PORT}/"

# Vérifie Python 3
if ! command -v python3 >/dev/null 2>&1; then
  /usr/bin/osascript -e 'display dialog "Python3 nest pas installe. Ouvre le Terminal et tape : xcode-select --install" buttons {"OK"} with icon stop'
  exit 1
fi

# Démarre le serveur si pas déjà actif sur ce port
if ! /usr/sbin/lsof -nP -iTCP:${PORT} -sTCP:LISTEN >/dev/null 2>&1; then
  nohup python3 "$HERE/server.py" >"$HERE/.server.log" 2>&1 &
  disown
fi

# Attend que le port réponde (max ~6 s)
for i in $(seq 1 60); do
  if /usr/bin/curl -s -o /dev/null -w "%{http_code}" "$URL" 2>/dev/null | grep -qE '^(200|301|302|304)$'; then
    break
  fi
  /bin/sleep 0.1
done

# Ouvre le navigateur
open "$URL"
