#!/usr/bin/env bash
# Envoie l'appli « Ma Voiture » sur ton VPS.
# Usage (depuis ton ordinateur, dans le dossier du projet) :
#   ./voiture/deploy/deploy.sh utilisateur@ip-du-vps
set -euo pipefail
TARGET="${1:?Usage: deploy.sh utilisateur@ip-du-vps [dossier distant]}"
REMOTE_DIR="${2:-/var/www/ma-voiture}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"

ssh "$TARGET" "sudo mkdir -p '$REMOTE_DIR' && sudo chown \$(whoami) '$REMOTE_DIR'"
rsync -avz --delete --exclude deploy/ --exclude README.md "$HERE/" "$TARGET:$REMOTE_DIR/"
echo "✓ Fichiers envoyés dans $REMOTE_DIR"
