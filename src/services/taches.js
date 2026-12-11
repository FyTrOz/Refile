// =============================================================================
// Refile : tâches de fond. Peu après le démarrage puis toutes les heures :
// corbeille vidée de ce qui a dépassé REFILE_CORBEILLE_JOURS, envois
// abandonnés nettoyés, transferts expirés ou révoqués effacés.
// =============================================================================

import { journal } from '../journal.js';

const log = journal('taches');
const PERIODE_MS = 3600_000;

export function creerTaches({ operations, televersements, partages }) {
  let depart = null;
  let minuteur = null;
  let enCours = null;

  function lancer() {
    if (enCours) return enCours;
    enCours = (async () => {
      try {
        await operations.purgerCorbeille();
      } catch (erreur) {
        log.erreur('purge de la corbeille', erreur);
      }
      try {
        await televersements.purger();
      } catch (erreur) {
        log.erreur('nettoyage des envois', erreur);
      }
      try {
        await partages.purger();
      } catch (erreur) {
        log.erreur('purge des transferts', erreur);
      }
    })().finally(() => {
      enCours = null;
    });
    return enCours;
  }

  function demarrer() {
    depart = setTimeout(lancer, 15_000);
    depart.unref();
    minuteur = setInterval(lancer, PERIODE_MS);
    minuteur.unref();
  }

  async function arreter() {
    clearTimeout(depart);
    clearInterval(minuteur);
    await enCours;
  }

  return { demarrer, arreter, lancer };
}
