#!/usr/bin/env node
/**
 * Ma Voiture — prépare l'email de rappel du jour à partir de voiture/seed.json.
 * Réutilise la mise en forme de google-sheet/Rappels.gs.
 *
 *   node voiture/email/rappel.js            → rappels du jour (J-30, J-7, J-2, J-1, retards le lundi)
 *   node voiture/email/rappel.js --test     → tout ce qui est en retard ou à moins de 30 jours
 *
 * Écrit voiture/email/out.json : { send, subject, html, text, items }.
 * Fuseau : Africa/Casablanca.
 */
const fs = require('fs');
const path = require('path');

const TZ = 'Africa/Casablanca';
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'google-sheet', 'Rappels.gs'), 'utf8');
const seed = JSON.parse(fs.readFileSync(path.join(root, 'seed.json'), 'utf8'));

const pad = (n) => String(n).padStart(2, '0');
const Utilities = {
  formatDate(d, _tz, f) {
    if (f === 'u') return String(d.getDay() || 7);
    if (f === 'yyyy-MM-dd') return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  },
};
const lib = new Function('Utilities', `${src}; return { selectionner, html, texte, quand, EMAIL };`)(Utilities);

// Date du jour au Maroc
const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
  .formatToParts(new Date()).reduce((o, p) => ((o[p.type] = p.value), o), {});
const today = new Date(+parts.year, +parts.month - 1, +parts.day);
const lundi = parts.weekday === 'Mon';
const test = process.argv.includes('--test');

const rows = seed.items.map((i) => [i.title, i.type, i.date, i.km || '', i.price || '', i.notes || '']);
const km = Number(seed.car.km) || 0;
const liste = lib.selectionner(rows, km, today, TZ, test, lundi);
const sheetUrl = 'https://docs.google.com/spreadsheets/d/19C1YSSIbDx-iLp9m462TwMN7RhtPE8u1Ze_rnoaIyEM/edit';

const out = { date: Utilities.formatDate(today, TZ, 'yyyy-MM-dd'), send: liste.length > 0, to: lib.EMAIL, items: liste.map((e) => e.titre) };
if (out.send) {
  out.subject = `🚗 ${liste[0].enRetard ? 'En retard' : lib.quand(liste[0])} : ${liste[0].titre}` + (liste.length > 1 ? ` (+${liste.length - 1})` : '');
  out.html = lib.html(liste, km, TZ, sheetUrl).replace(/\s*\n\s*/g, '\n');
  out.text = lib.texte(liste, km, TZ, sheetUrl);
}
fs.writeFileSync(path.join(__dirname, 'out.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ date: out.date, send: out.send, subject: out.subject, items: out.items }));
