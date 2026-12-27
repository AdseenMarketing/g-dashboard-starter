// Ma Voiture : données partagées entre les appareils, derrière le code des documents.
//   POST /api/donnees               corps {items, car, history, supprimes, depart, premier} → état fusionné
//   GET  /api/donnees               état partagé (journal du matin)
//   GET / PUT /api/donnees?photo=ID photo d'une échéance
// L'état vit dans un stockage Vercel Blob privé. seed.json (mis à jour dans le dépôt) n'est plus
// publié : ses changements sont intégrés ici, puis distribués à tous les appareils.
const { get, put } = require("@vercel/blob");
const { createDecipheriv, pbkdf2 } = require("node:crypto");
const { promisify, isDeepStrictEqual } = require("node:util");
const fs = require("node:fs");
const path = require("node:path");

const lire = (f) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "voiture", f), "utf8"));
const DOSSIER = process.env.VERCEL_ENV || "local";
const ETAT = `${DOSSIER}/etat.json`;
const CHAMPS = ["type", "title", "date", "every", "km", "price", "notes", "reminders"];
const UNIQUES = ["ct", "assurance", "revision", "vignette"];

// ------------------------------------------------------------------ code
let bon = null;
async function autorise(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || "");
  if (!m) return false;
  let code;
  try { code = decodeURIComponent(m[1]).trim(); } catch { return false; }
  if (!code || code.length > 200) return false;
  if (bon !== null && code === bon) return true;
  const { kdf, check } = lire("docs/index.json");
  try {
    const cle = await promisify(pbkdf2)(code, Buffer.from(kdf.salt, "base64"), kdf.iterations, 32, "sha256");
    const u = Buffer.from(check, "base64");
    const d = createDecipheriv("aes-256-gcm", cle, u.subarray(0, 12));
    d.setAuthTag(u.subarray(-16));
    if (Buffer.concat([d.update(u.subarray(12, -16)), d.final()]).toString() !== "ma-voiture-ok") return false;
  } catch { return false; }
  bon = code;
  return true;
}

// ------------------------------------------------------------------ fusion
const norme = (v) => (v === undefined || v === null || v === "" || v === 0 ? null : v);
const pareil = (a, b, champs) => champs.every((c) => isDeepStrictEqual(norme(a[c]), norme(b[c])));
const nomDe = (x) => `${x.type}|${String(x.title || "").toLowerCase().trim()}`;
const trouver = (liste, x) => liste.find((y) => nomDe(y) === nomDe(x))
  || (UNIQUES.includes(x.type) ? liste.find((y) => y.type === x.type) : undefined);

function depuis(seed) {
  return { v: 1, depart: seed, car: { ...seed.car, m: 0 }, history: [], supprimes: {},
    items: seed.items.map((x, i) => ({ id: `s${i}`, photos: [], ...x, m: 0 })) };
}

// Le dépôt a publié de nouvelles données : seuls les champs qui ont changé y sont repris.
function reprendreDepart(etat, seed, t) {
  const avant = etat.depart;
  if (isDeepStrictEqual(avant, seed)) return;
  for (const x of seed.items) {
    const vieux = trouver(avant.items, x);
    const ici = trouver(etat.items, vieux || x);
    if (vieux && pareil(vieux, x, CHAMPS)) continue;
    if (!ici) {
      if (vieux && vieux.date === x.date) continue; // supprimée par Yann, sans nouvelle échéance
      etat.items.push({ id: `s${t.toString(36)}${etat.items.length}`, photos: [], ...x, m: t });
      continue;
    }
    for (const c of CHAMPS) if (!vieux || !isDeepStrictEqual(norme(vieux[c]), norme(x[c]))) ici[c] = x[c];
    ici.m = t;
  }
  etat.items = etat.items.filter((it) => {
    const v = avant.items.find((y) => nomDe(y) === nomDe(it));
    if (!v || trouver(seed.items, v) || !pareil(v, it, CHAMPS)) return true;
    etat.supprimes[it.id] = etat.supprimes[nomDe(it)] = t;
    return false;
  });
  for (const [c, val] of Object.entries(seed.car || {})) {
    if (isDeepStrictEqual(avant.car?.[c], val)) continue;
    etat.car[c] = c === "km" ? Math.max(Number(val) || 0, Number(etat.car.km) || 0) : val;
    etat.car.m = t;
  }
  etat.depart = seed;
}

function fusionner(etat, recu, t) {
  const seed = etat.depart;
  const heure = (m) => Math.min(Number(m) || 0, t); // une horloge en avance ne bloque pas les suivantes
  const sup = etat.supprimes;
  for (const [k, m] of Object.entries(recu.supprimes || {})) sup[k] = Math.max(sup[k] || 0, heure(m));
  // Appareil relié pour la première fois : ce qui diffère des données de départ vient de Yann.
  const compare = recu.premier && recu.depart === seed.updated;
  const venus = recu.items.map((x) => {
    let m = heure(x.m);
    if (!m && recu.premier) {
      const s = seed.items.find((y) => nomDe(y) === nomDe(x));
      if (!s || (compare && !pareil(s, x, CHAMPS))) m = 1;
    }
    return { ...x, m };
  });
  if (compare) for (const it of etat.items) {
    if (it.m || trouver(venus, it)) continue;
    sup[it.id] = sup[nomDe(it)] = Math.max(sup[nomDe(it)] || 0, 1);
  }
  // Le rapprochement par nom ne sert qu'à la première liaison (chaque appareil avait ses propres
  // identifiants) ; ensuite deux échéances de même nom restent distinctes.
  const pris = new Set(venus.map((x) => x.id));
  for (const x of venus) {
    let ici = etat.items.find((y) => y.id === x.id);
    if (!ici && recu.premier) ici = etat.items.find((y) => nomDe(y) === nomDe(x) && !pris.has(y.id));
    if (!ici) {
      if (!recu.premier || x.m > (sup[nomDe(x)] || 0) || !(nomDe(x) in sup)) etat.items.push(x);
      continue;
    }
    pris.add(ici.id);
    const photos = [...new Set([...(ici.photos || []), ...(x.photos || [])])];
    const memeId = ici.id === x.id;
    if (x.m > ici.m) Object.assign(ici, x, { id: ici.id, photos: memeId ? x.photos || [] : photos });
    else if (!memeId && recu.premier) ici.photos = photos;
  }
  etat.items = etat.items.filter((it) => {
    const m = sup[it.id];
    return m === undefined || it.m > m;
  });
  const car = { ...recu.car }, mCar = heure(car.m);
  if (mCar > etat.car.m) etat.car = { ...car, m: mCar };
  else if (compare && !etat.car.m && !pareil(car, seed.car || {}, Object.keys({ ...car, ...seed.car }).filter((c) => c !== "m"))) etat.car = { ...car, m: 1 };
  const vus = new Set();
  etat.history = [...etat.history, ...(recu.history || [])]
    .filter((h) => { const k = `${h.title}|${h.doneAt}`; return vus.has(k) ? false : vus.add(k); })
    .sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt))).slice(0, 100);
}

function valide(r) {
  const objet = (x) => x && typeof x === "object" && !Array.isArray(x);
  return objet(r) && Array.isArray(r.items) && r.items.length <= 500 && objet(r.car)
    && (r.history === undefined || Array.isArray(r.history)) && (r.supprimes === undefined || objet(r.supprimes))
    && r.items.every((x) => objet(x) && typeof x.id === "string" && x.id.length < 60 && typeof x.title === "string" && typeof x.type === "string"
      && /^\d{4}-\d\d-\d\d$/.test(x.date) && (x.photos === undefined || (Array.isArray(x.photos) && x.photos.every((p) => /^\w{3,60}$/.test(p)))))
    && (r.history || []).every((h) => objet(h) && typeof h.title === "string");
}

// ------------------------------------------------------------------ stockage
// Ce que le dépôt a publié ne peut pas être effacé par un appareil resté sur d'anciennes données :
// le kilométrage ne recule jamais, et une échéance unique (CT, assurance, révision, vignette) dont le
// dépôt donne une date plus lointaine reprend les valeurs du dépôt, sauf modification faite après.
function planchers(etat, seed) {
  const km = Number(seed.car?.km) || 0;
  if (km > (Number(etat.car.km) || 0)) etat.car.km = km;
  const publie = Date.parse(seed.updated) || 0;
  for (const x of seed.items) {
    if (!UNIQUES.includes(x.type)) continue;
    const ici = trouver(etat.items, x);
    if (!ici || ici.m > publie || !(String(x.date) > String(ici.date || ""))) continue;
    for (const c of CHAMPS) ici[c] = x[c];
  }
}
async function charger() {
  const r = await get(ETAT, { access: "private", useCache: false });
  if (!r) return { etat: null, etag: null };
  return { etat: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag.replace(/^W\//, "") }; // compressé, le fichier revient avec une étiquette « W/ » que put refuse
}

async function synchroniser(recu) {
  const seed = lire("seed.json");
  for (let essai = 0; ; essai++) {
    const { etat: lu, etag } = await charger();
    const etat = lu ? structuredClone(lu) : depuis(seed);
    const t = Date.now();
    reprendreDepart(etat, seed, t);
    if (recu) fusionner(etat, recu, t);
    planchers(etat, seed);
    if (lu && isDeepStrictEqual(lu, JSON.parse(JSON.stringify(etat)))) return etat;
    const texte = JSON.stringify(etat);
    try {
      await put(ETAT, texte, { access: "private", contentType: "application/json", addRandomSuffix: false, ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }) });
    } catch (e) {
      // Un autre appareil a écrit entre-temps : on relit et on refusionne.
      if (essai >= 4) throw e;
      await new Promise((f) => setTimeout(f, 80 * (essai + 1) + Math.random() * 120));
      continue;
    }
    // Une copie par jour, pour pouvoir revenir en arrière (la première écriture du jour).
    if (lu) await put(`${DOSSIER}/copies/${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(lu), { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: false }).catch(() => {});
    return etat;
  }
}

async function corps(req, max) {
  const morceaux = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) return null; morceaux.push(c); }
  return Buffer.concat(morceaux);
}

module.exports = async (req, res) => {
  const rendre = (code, o) => { res.statusCode = code; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(o)); };
  res.setHeader("Cache-Control", "private, no-store");
  try {
    if (!(await autorise(req))) return rendre(401, { error: "code" });
    const photo = new URL(req.url, "http://x").searchParams.get("photo");
    if (photo !== null) {
      if (!/^\w{3,60}$/.test(photo)) return rendre(400, { error: "photo" });
      const nom = `${DOSSIER}/photos/${photo}`;
      if (req.method === "PUT") {
        const b = await corps(req, 4e6);
        if (!b || b.length < 100) return rendre(413, { error: "taille" });
        await put(nom, b, { access: "private", contentType: "image/jpeg", addRandomSuffix: false, allowOverwrite: true });
        return rendre(200, { ok: true });
      }
      if (req.method !== "GET") return rendre(405, { error: "methode" });
      const r = await get(nom, { access: "private" });
      if (!r) return rendre(404, { error: "absente" });
      res.setHeader("Content-Type", "image/jpeg");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.end(Buffer.from(await new Response(r.stream).arrayBuffer()));
    }
    let recu = null;
    if (req.method === "POST") {
      const b = await corps(req, 1e6);
      try { recu = JSON.parse(b); } catch { recu = null; }
      if (!valide(recu)) return rendre(400, { error: "format" });
    } else if (req.method !== "GET") return rendre(405, { error: "methode" });
    const e = await synchroniser(recu);
    return rendre(200, { items: e.items, car: e.car, history: e.history, supprimes: e.supprimes, depart: e.depart.updated });
  } catch (e) {
    console.error("donnees", e?.name, e?.message);
    return rendre(503, { error: "stockage" });
  }
};
module.exports.config = { api: { bodyParser: false } };
