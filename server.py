#!/usr/bin/env python3
"""
G-Dashboard STARTER — serveur local
====================================
Sert les fichiers statiques du dashboard.

Optionnel : si tu crées un `secrets.json` avec une clé Cal.com,
l'endpoint /api/cal/bookings affichera tes prochains rendez-vous.
Sans ce fichier, le dashboard fonctionne très bien (le widget
agenda restera juste vide).

Lancement :
    python3 server.py
    → ouvre http://localhost:4739 dans ton navigateur
"""

import http.server
import json
import os
import socketserver
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path

ROOT = Path(__file__).parent.resolve()
PORT = 4739   # Starter — port dédié pour ne pas conflicter avec d'autres apps
SECRETS_PATH = ROOT / "secrets.json"

# -------- Lecture de la clé Cal.com depuis secrets.json -----------------
CAL_API_KEY = None
if SECRETS_PATH.exists():
    try:
        with open(SECRETS_PATH) as f:
            secrets = json.load(f)
            CAL_API_KEY = (secrets.get("CAL_API_KEY") or "").strip() or None
    except Exception as e:
        print(f"⚠ Impossible de lire secrets.json : {e}", file=sys.stderr)

# -------- Cache mémoire (TTL 60 s) --------------------------------------
_cache = {}
CACHE_TTL = 60  # secondes


def fetch_cal_bookings(status: str = "upcoming"):
    """Appelle cal.com /v2/bookings avec la clé API en Bearer."""
    if not CAL_API_KEY:
        return {"error": "CAL_API_KEY manquante dans secrets.json", "data": []}

    cache_key = f"bookings:{status}"
    now = time.time()
    if cache_key in _cache:
        ts, data = _cache[cache_key]
        if now - ts < CACHE_TTL:
            return data

    url = f"https://api.cal.com/v2/bookings?status={status}"
    req = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {CAL_API_KEY}",
        "cal-api-version": "2024-08-13",
        "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        _cache[cache_key] = (now, data)
        return data
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")[:500]
        except Exception:
            pass
        return {"error": f"cal.com HTTP {e.code} — {e.reason}", "details": body, "data": []}
    except Exception as e:
        return {"error": f"cal.com : {e}", "data": []}


# -------- Handler HTTP ---------------------------------------------------
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        # Désactive le log par défaut (trop bruyant). Logs uniquement les erreurs.
        if args and isinstance(args[0], str) and args[0].startswith(("4", "5")):
            sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def end_headers(self):
        # No-cache pour tous les fichiers statiques
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _json_response(self, payload, code=200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path

        # ---- Endpoint : /api/cal/bookings?status=upcoming -----
        if path.startswith("/api/cal/bookings"):
            status = "upcoming"
            if "?" in path:
                for kv in path.split("?", 1)[1].split("&"):
                    if "=" in kv:
                        k, v = kv.split("=", 1)
                        if k == "status":
                            status = v
            data = fetch_cal_bookings(status)
            self._json_response(data)
            return

        # ---- Endpoint : /api/cal/status -----
        # Permet au front de savoir si la clé est configurée
        if path == "/api/cal/status":
            self._json_response({
                "configured": bool(CAL_API_KEY),
                "key_prefix": (CAL_API_KEY[:9] + "…") if CAL_API_KEY else None,
            })
            return

        # Sinon → fichiers statiques (comportement par défaut)
        return super().do_GET()


# -------- Main -----------------------------------------------------------
class _Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


if __name__ == "__main__":
    server = _Server(("127.0.0.1", PORT), Handler)
    print(f"  G-Dashboard server   → http://localhost:{PORT}")
    print(f"  Cal.com proxy        → {'OK' if CAL_API_KEY else '⚠ MANQUANT (configure secrets.json)'}")
    print(f"  Endpoint bookings    → /api/cal/bookings?status=upcoming")
    print(f"  Ctrl+C pour arrêter")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Arrêt.")
