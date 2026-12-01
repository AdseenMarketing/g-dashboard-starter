/**
 * Ma Voiture — rappels par email depuis Google Sheets
 * ----------------------------------------------------
 * Premier onglet : Échéance | Type | Date | Km max | Montant (DH) | Notes | (vide) | Kilométrage actuel
 * Le kilométrage actuel est en H2 (à mettre à jour de temps en temps).
 *
 * Installation : coller ce fichier dans Extensions → Apps Script,
 * puis exécuter une fois la fonction « installer ».
 */
const EMAIL = 'yannroger123@gmail.com';
const RAPPELS = [30, 7, 2, 1];          // jours avant l'échéance
const HEURE = 7;                         // heure d'envoi (fuseau du Sheet)
const DANGER = { assurance: 3, ct: 3, freins: 3, revision: 2, vidange: 2, pneus: 2,
                 batterie: 2, vignette: 2, papiers: 2, financement: 1, autre: 1 };

function installer() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('envoyerRappels').timeBased().everyDays(1).atHour(HEURE).create();
  SpreadsheetApp.getActive().toast('Rappels quotidiens activés ✓');
}

/** Envoie un email de test avec tout ce qui est en retard ou à moins de 30 jours. */
function testerMaintenant() { envoyerRappels(true); }

function envoyerRappels(test) {
  const ss = SpreadsheetApp.getActive();
  const tz = ss.getSpreadsheetTimeZone();
  const sheet = ss.getSheets()[0];
  const kmActuel = Number(sheet.getRange('H2').getValue()) || 0;
  const rows = sheet.getDataRange().getValues().slice(1).map(r => r.slice(0, 6));
  const auj = jour(new Date(), tz);
  const lundi = Utilities.formatDate(new Date(), tz, 'u') === '1';

  const liste = [];
  rows.forEach(([titre, type, date, km, montant, notes]) => {
    if (!titre || !date) return;
    const d = jour(date instanceof Date ? date : parseDate(date), tz);
    const n = Math.round((d - auj) / 86400000);
    const kmDepasse = km && kmActuel ? kmActuel - Number(km) : null;
    const enRetard = n < 0 || (kmDepasse !== null && kmDepasse >= 0);
    const garder = test ? (enRetard || n <= 30) : (RAPPELS.includes(n) || (enRetard && lundi));
    if (garder) liste.push({ titre, type: String(type).trim(), d, n, km, kmDepasse, enRetard, montant, notes });
  });
  if (!liste.length) return;

  liste.sort((a, b) => (b.enRetard - a.enRetard) || ((DANGER[b.type] || 1) - (DANGER[a.type] || 1)) || (a.d - b.d));

  const lignes = liste.map(e => {
    const delai = e.kmDepasse !== null && e.kmDepasse >= 0 ? `kilométrage dépassé de ${e.kmDepasse.toLocaleString('fr-FR')} km`
      : e.n < 0 ? `en retard de ${-e.n} jour${e.n < -1 ? 's' : ''}`
      : e.n === 1 ? 'demain' : e.n === 0 ? "aujourd'hui" : e.n === 30 ? 'dans 1 mois' : `dans ${e.n} jours`;
    return `${e.enRetard ? '⚠ ' : '• '}${e.titre} — ${Utilities.formatDate(e.d, tz, 'dd/MM/yyyy')} (${delai})`
      + (e.montant ? ` — ${e.montant} DH` : '')
      + (e.notes ? `\n   ${String(e.notes).replace(/\n/g, '\n   ')}` : '');
  });

  const sujet = `🚗 Rappel voiture : ${liste[0].titre}` + (liste.length > 1 ? ` + ${liste.length - 1} autre${liste.length > 2 ? 's' : ''}` : '');
  const corps = lignes.join('\n\n')
    + `\n\nKilométrage enregistré : ${kmActuel.toLocaleString('fr-FR')} km`
    + `\nUne fois fait, mets à jour la date dans le Google Sheet (ou dis-le à Claude).\n${ss.getUrl()}`;
  MailApp.sendEmail(EMAIL, sujet, corps);
}

function jour(d, tz) {
  const s = Utilities.formatDate(d, tz, 'yyyy-MM-dd').split('-').map(Number);
  return new Date(s[0], s[1] - 1, s[2]);
}
function parseDate(s) {
  s = String(s).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  return new Date(s);
}
