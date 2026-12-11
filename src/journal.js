// =============================================================================
// Refile : journal technique (logs du conteneur).
//
//   2026-12-11 21:04:05 INFO  [serveur] Refile 0.1.0 écoute sur http://0.0.0.0:3000
//
// Niveau réglé par REFILE_JOURNAL : debug, info (défaut), avertissement, erreur.
// Le journal d'activité (qui a fait quoi) est à part : services/activite.js.
// =============================================================================

const NIVEAUX = { debug: 10, info: 20, avertissement: 30, erreur: 40, silence: 100 };
const ETIQUETTES = { debug: 'DEBUG', info: 'INFO ', avertissement: 'AVERT', erreur: 'ERREUR' };

function niveauActif() {
  const brut = String(process.env.REFILE_JOURNAL ?? '').trim().toLowerCase();
  const alias = { warn: 'avertissement', warning: 'avertissement', error: 'erreur', silent: 'silence' };
  return NIVEAUX[alias[brut] ?? brut] ?? NIVEAUX.info;
}

function horodatage() {
  const d = new Date();
  const deux = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())} ${deux(d.getHours())}:${deux(d.getMinutes())}:${deux(d.getSeconds())}`;
}

function ecrire(niveau, domaine, message, erreur) {
  if (NIVEAUX[niveau] < niveauActif()) return;
  const ligne = `${horodatage()} ${ETIQUETTES[niveau]} [${domaine}] ${message}${erreur ? ` : ${erreur.message ?? erreur}` : ''}`;
  const sortie = NIVEAUX[niveau] >= NIVEAUX.avertissement ? console.error : console.log;
  sortie(ligne);
  if (erreur?.stack && niveau === 'erreur') {
    for (const l of erreur.stack.split('\n').slice(1, 8)) sortie(`    ${l.trim()}`);
  }
}

/** Durée lisible : « 850 ms », « 12.4 s », « 2 min 05 s ». */
export function duree(ms) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${String(Math.round((ms % 60_000) / 1000)).padStart(2, '0')} s`;
}

/** Journal d'un domaine : journal('index').info('…'). */
export function journal(domaine) {
  return {
    debug: (message) => ecrire('debug', domaine, message),
    info: (message) => ecrire('info', domaine, message),
    avertissement: (message, erreur) => ecrire('avertissement', domaine, message, erreur),
    erreur: (message, erreur) => ecrire('erreur', domaine, message, erreur),
  };
}
