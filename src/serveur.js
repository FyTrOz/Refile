// =============================================================================
// Refile : démarrage du serveur et arrêt propre (SIGTERM → fermeture SQLite).
// =============================================================================

import crypto from 'node:crypto';

import { creerApp, creerContexte } from './app.js';
import { ouvrirBase } from './base/connexion.js';
import { chargerConfig, verifierConfig } from './config.js';
import { journal } from './journal.js';

const log = journal('serveur');

process.on('unhandledRejection', (erreur) => log.erreur('promesse rejetée sans gestionnaire', erreur));
process.on('uncaughtException', (erreur) => log.erreur('exception non rattrapée', erreur));

const config = chargerConfig();
if (!config.sessionSecret && !config.enProduction) {
  // Développement seulement : les sessions ne survivront pas à un redémarrage.
  config.sessionSecret = crypto.randomBytes(32).toString('hex');
  log.avertissement('SESSION_SECRET absent : secret éphémère (développement).');
}
verifierConfig(config);

const db = ouvrirBase(config.cheminBase);
const ctx = await creerContexte(config, db);
const app = creerApp(ctx);

const serveur = app.listen(config.port, config.hote, () => {
  log.info(`Refile ${config.version} écoute sur http://${config.hote}:${config.port} (adresse publique : ${config.urlPublique})`);
  for (const r of ctx.racines.liste) {
    log.info(`racine « ${r.nom} » (${r.id}) : ${r.chemin}${r.lectureSeule ? ', lecture seule' : ''}${r.reel ? '' : ', INDISPONIBLE'}`);
  }
  if (ctx.codeInstallation) {
    log.info('Premier lancement : ouvrez Refile pour créer le compte administrateur.');
    log.info(`Depuis le réseau local, aucun code n'est demandé. Sinon, code d'installation : ${ctx.codeInstallation}`);
  }
  ctx.index.demarrer();
  ctx.taches.demarrer();
});

let arretEnCours = false;
async function arreter(signal) {
  if (arretEnCours) return;
  arretEnCours = true;
  log.info(`${signal} reçu, arrêt.`);
  setTimeout(() => process.exit(0), 10_000).unref();
  serveur.close();
  serveur.closeIdleConnections?.();
  await ctx.index.arreter();
  await ctx.taches.arreter();
  db.close();
  process.exit(0);
}
process.on('SIGTERM', () => arreter('SIGTERM'));
process.on('SIGINT', () => arreter('SIGINT'));
