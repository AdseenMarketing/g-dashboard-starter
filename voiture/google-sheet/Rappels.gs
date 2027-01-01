/**
 * Ma Voiture — rappels par email depuis Google Sheets
 * ----------------------------------------------------
 * Premier onglet : Échéance | Type | Date | Km max | Montant (DH) | Notes | (vide) | Kilométrage actuel
 * Le kilométrage actuel est en H2 (à mettre à jour de temps en temps).
 *
 * Installation : coller ce fichier dans Extensions → Apps Script,
 * puis exécuter une fois la fonction « installer ».
 *
 * Cadence : le script regarde le Sheet chaque matin, mais n'envoie un email
 * que les jours où une échéance tombe dans RAPPELS (J-30, J-7, J-2, J-1),
 * plus un récapitulatif des retards le lundi (RECAP_RETARDS).
 */
const EMAIL = 'yannroger123@gmail.com';
const APP_URL = 'https://g-dashboard-starter.vercel.app';   // adresse de l'appli Ma Voiture
const RAPPELS = [30, 7, 2, 1];          // jours avant l'échéance
// Vignette : payable dès le 1er janvier, tout le mois → rappel chaque semaine à partir du 1er
const RAPPELS_TYPE = { vignette: [30, 23, 16, 9, 7, 2, 1] };
const RECAP_RETARDS = true;             // récapitulatif des retards le lundi
const HEURE = 7;                        // heure d'envoi (fuseau du Sheet)

const TYPES = {
  assurance:   { label: 'Assurance',            color: '#3b82f6' },
  ct:          { label: 'Visite technique',     color: '#8b5cf6' },
  revision:    { label: 'Révision / entretien', color: '#14b8a6' },
  vidange:     { label: 'Vidange',              color: '#f59e0b' },
  pneus:       { label: 'Pneus',                color: '#64748b' },
  freins:      { label: 'Freins',               color: '#ef4444' },
  batterie:    { label: 'Batterie',             color: '#22c55e' },
  financement: { label: 'Crédit / LOA',         color: '#0ea5e9' },
  vignette:    { label: 'Vignette / taxe',      color: '#ec4899' },
  papiers:     { label: 'Papiers',              color: '#a855f7' },
  autre:       { label: 'Autre',                color: '#94a3b8' },
};

function installer() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('envoyerRappels').timeBased().everyDays(1).atHour(HEURE).create();
  SpreadsheetApp.getActive().toast('Rappels quotidiens activés ✓');
}

/** Envoie tout de suite un email de test (retards + 30 prochains jours). */
function testerMaintenant() { envoyerRappels(true); }

function envoyerRappels(test) {
  const ss = SpreadsheetApp.getActive();
  const tz = ss.getSpreadsheetTimeZone();
  const sheet = ss.getSheets()[0];
  const kmActuel = Number(sheet.getRange('H2').getValue()) || 0;
  const rows = sheet.getDataRange().getValues().slice(1).map(r => r.slice(0, 6));
  const lundi = Utilities.formatDate(new Date(), tz, 'u') === '1';

  const liste = selectionner(rows, kmActuel, jour(new Date(), tz), tz, test === true, lundi);
  if (!liste.length) return;

  const sujet = `🚗 ${liste[0].enRetard ? 'En retard' : quand(liste[0])} : ${liste[0].titre}`
    + (liste.length > 1 ? ` (+${liste.length - 1})` : '');
  MailApp.sendEmail({
    to: EMAIL,
    subject: sujet,
    body: texte(liste, kmActuel, tz, ss.getUrl()),
    htmlBody: html(liste, kmActuel, tz, ss.getUrl()),
    name: 'Ma Voiture',
  });
}

function selectionner(rows, kmActuel, auj, tz, test, lundi) {
  const liste = [];
  rows.forEach(([titre, type, date, km, montant, notes]) => {
    if (!titre || !date) return;
    const d = jour(date instanceof Date ? date : parseDate(date), tz);
    const n = Math.round((d - auj) / 86400000);
    const kmDepasse = km && kmActuel ? kmActuel - Number(km) : null;
    const enRetard = n < 0 || (kmDepasse !== null && kmDepasse >= 0);
    const garder = test ? (enRetard || n <= 30) : ((RAPPELS_TYPE[String(type).trim()] || RAPPELS).includes(n) || (enRetard && lundi && RECAP_RETARDS));
    if (garder) liste.push({ titre, type: String(type).trim(), d, n, km, kmDepasse, enRetard, montant, notes });
  });
  // Du plus urgent au moins urgent (un kilométrage dépassé compte comme « maintenant »)
  liste.sort((a, b) => (b.enRetard - a.enRetard) || (a.d - b.d));
  return liste;
}

function quand(e) {
  if (e.kmDepasse !== null && e.kmDepasse >= 0) return 'Km dépassé';
  if (e.n < 0) return `En retard de ${-e.n} j`;
  if (e.type === 'vignette' && e.n > 1) return `À payer avant le ${Utilities.formatDate(e.d, 'Africa/Casablanca', 'dd/MM/yyyy')}`;
  if (e.n === 0) return "Aujourd'hui";
  if (e.n === 1) return 'Demain';
  if (e.n === 30) return 'Dans 1 mois';
  if (e.n === 7) return 'Dans 1 semaine';
  return `Dans ${e.n} jours`;
}

function badge(e) {
  if (e.kmDepasse !== null && e.kmDepasse >= 0) return { big: '+' + nombre(e.kmDepasse), small: 'km dépassés' };
  if (e.n < 0) return { big: String(-e.n), small: -e.n > 1 ? 'jours de retard' : 'jour de retard' };
  if (e.n === 0) return { big: 'Auj.', small: "aujourd'hui" };
  return { big: String(e.n), small: e.n > 1 ? 'jours' : 'jour' };
}

function nombre(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function texte(liste, kmActuel, tz, sheetUrl) {
  return liste.map(e => `${e.enRetard ? '⚠ ' : '• '}${e.titre} — ${Utilities.formatDate(e.d, tz, 'dd/MM/yyyy')} (${quand(e)})`
      + (e.montant ? ` — ${e.montant} DH` : '')
      + (e.notes ? `\n   ${String(e.notes).replace(/\n/g, '\n   ')}` : '')).join('\n\n')
    + `\n\nKilométrage enregistré : ${nombre(kmActuel)} km`
    + `\n\nOuvrir l'appli : ${APP_URL}\nModifier les dates : ${sheetUrl}`;
}

function html(liste, kmActuel, tz, sheetUrl) {
  const retards = liste.filter(e => e.enRetard).length;
  const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
  const cartes = liste.map(e => {
    const t = TYPES[e.type] || TYPES.autre;
    const st = e.enRetard ? { c: '#dc2626', bg: '#fdecec', bd: '#f5c2c2' }
      : e.n <= 30 ? { c: '#b45309', bg: '#fdf3e3', bd: '#eedfc4' }
      : { c: '#15803d', bg: '#e8f6ed', bd: '#e3e8e6' };
    const b = badge(e);
    const date = Utilities.formatDate(e.d, tz, 'dd/MM/yyyy');
    const km = e.km ? ` · ou à ${nombre(e.km)} km` : '';
    return `
      <tr><td style="padding:0 0 12px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid ${st.bd};border-radius:16px;">
          <tr>
            <td width="6" style="background:${t.color};border-radius:16px 0 0 16px;font-size:0;">&nbsp;</td>
            <td style="padding:16px 14px 16px 16px;${font}">
              <div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#5b6b67;">${esc(t.label)}</div>
              <div style="font-size:17px;font-weight:700;color:#0f1d1a;line-height:1.3;margin:2px 0 4px;">${esc(e.titre)}</div>
              <div style="font-size:13px;color:#5b6b67;">${date}${km}${e.montant ? ` · <strong style="color:#0f1d1a;">${esc(e.montant)} DH</strong>` : ''}</div>
              ${e.notes ? `<div style="font-size:13px;color:#3f4d49;line-height:1.5;margin-top:10px;padding-top:10px;border-top:1px solid #edf1ef;">${esc(e.notes).replace(/\n/g, '<br>')}</div>` : ''}
            </td>
            <td width="88" valign="top" style="padding:16px 16px 16px 0;">
              <table role="presentation" width="88" cellpadding="0" cellspacing="0" style="background:${st.bg};border-radius:12px;">
                <tr><td align="center" style="padding:10px 6px;${font}">
                  <div style="font-size:22px;font-weight:800;color:${st.c};line-height:1;">${esc(b.big)}</div>
                  <div style="font-size:11px;font-weight:600;color:${st.c};margin-top:4px;">${esc(b.small)}</div>
                </td></tr>
              </table>
            </td>
          </tr>
        </table>
      </td></tr>`;
  }).join('');

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f4f4f1;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f1;"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
    <tr><td style="background:#101115;border-radius:24px;padding:24px 22px;${font}">
      <div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;font-weight:700;color:#c6f135;">Ma voiture · rappel</div>
      <div style="font-size:24px;font-weight:800;color:#ffffff;margin:4px 0 12px;letter-spacing:-.01em;">${retards ? (retards > 1 ? `${retards} échéances en retard` : '1 échéance en retard') : `${liste.length > 1 ? liste.length + ' échéances arrivent' : 'Une échéance arrive'}`}</div>
      <span style="display:inline-block;background:#ffffff;color:#111111;font:700 13px/1 Menlo,Consolas,monospace;letter-spacing:.06em;border-radius:6px;padding:6px 10px;">25571-A-38</span>
      <span style="display:inline-block;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.25);color:#ffffff;font-size:13px;font-weight:600;border-radius:999px;padding:5px 11px;margin-left:6px;">${nombre(kmActuel)} km</span>
    </td></tr>
    <tr><td style="height:16px;font-size:0;">&nbsp;</td></tr>
    ${cartes}
    <tr><td align="center" style="padding:8px 0 4px;">
      <a href="${APP_URL}" style="display:inline-block;background:#c6f135;color:#101115;text-decoration:none;font:700 15px/1 -apple-system,Segoe UI,Roboto,Arial,sans-serif;padding:15px 26px;border-radius:14px;">Ouvrir Ma Voiture</a>
    </td></tr>
    <tr><td align="center" style="padding:14px 8px 0;${font}font-size:12px;color:#6b7a76;line-height:1.6;">
      C'est fait ? Dis-le à Claude (ex. « révision faite à 115 000 km ») pour mettre à jour la prochaine date.<br>
      Rappels envoyés 1 mois, 1 semaine, 2 jours et la veille de chaque échéance${RECAP_RETARDS ? ', et chaque lundi pour les retards' : ''}.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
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
