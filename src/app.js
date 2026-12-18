// =============================================================================
// Refile : assemblage de l'application Express (testable sans écouter de port).
// =============================================================================

import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';

import { RACINE_PROJET } from './config.js';
import { duree, journal } from './journal.js';
import { routesAdmin } from './routes/admin.js';
import { routesAuth } from './routes/auth.js';
import { routesCompte } from './routes/compte.js';
import { routesComptoir } from './routes/comptoir.js';
import { routesFichiers } from './routes/fichiers.js';
import { routesMedias } from './routes/medias.js';
import { routesOperations } from './routes/operations.js';
import { routesPartages } from './routes/partages.js';
import { routesPubliques } from './routes/publiques.js';
import { routesTeleversements } from './routes/televersements.js';
import { routesTextes } from './routes/textes.js';
import { ErreurChemin, Racines } from './securite/chemins.js';
import { entetes } from './securite/entetes.js';
import { creerChiffreur } from './securite/jetons.js';
import { creerSessions } from './securite/session.js';
import { creerActivite } from './services/activite.js';
import { creerAdministration } from './services/administration.js';
import { creerCourriel } from './services/courriel.js';
import { creerDroits } from './services/droits.js';
import { creerExplorateur } from './services/explorateur.js';
import { creerIndex } from './services/index-fichiers.js';
import { creerMiniatures } from './services/miniatures.js';
import { creerMedias } from './services/medias.js';
import { creerDetails } from './services/details.js';
import { creerOperations } from './services/operations.js';
import { creerPartages } from './services/partages.js';
import { creerQuotas } from './services/quotas.js';
import { creerTaches } from './services/taches.js';
import { creerTeleversements } from './services/televersements.js';
import { creerTextes, MAX_EDITION } from './services/textes.js';
import { servirInterface } from './statique.js';

const log = journal('http');

/** Code d'installation lisible : 8 caractères sans confusion possible (ni 0/O, ni 1/I). */
function codeAleatoire() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(8), (o) => alphabet[o % alphabet.length]).join('');
}

/** Services partagés par les routes. */
export async function creerContexte(config, db) {
  const racines = await new Racines(config.racines).initialiser();
  const installationRequise = db.prepare('SELECT COUNT(*) AS n FROM utilisateurs').get().n === 0;
  const quotas = creerQuotas({ db, config });
  const base = {
    config,
    db,
    racines,
    quotas,
    droits: creerDroits({ db, racines }),
    explorateur: creerExplorateur({ racines, config }),
    index: creerIndex({ db, racines, config, surFin: (ids) => quotas.reconcilier(ids) }),
    miniatures: creerMiniatures({ config }),
    medias: creerMedias({ config }),
    activite: creerActivite({ db }),
    sessions: creerSessions({ db, config }),
    chiffreur: creerChiffreur(config.sessionSecret),
    courriel: creerCourriel({ config }),
    codeInstallation: installationRequise ? (config.codeInstallation || codeAleatoire()).toUpperCase() : null,
  };
  const operations = creerOperations(base);
  const partages = creerPartages(base);
  const televersements = creerTeleversements({ ...base, partages });
  const administration = creerAdministration(base);
  const details = creerDetails({ ...base, partages, administration });
  const textes = creerTextes(base);
  await base.medias.pret;
  return { ...base, administration, details, operations, partages, televersements, textes, taches: creerTaches({ operations, televersements, partages }) };
}

function journalHttp(req, res, next) {
  if (!req.path.startsWith('/api') || req.path === '/api/sante') return next();
  const debut = Date.now();
  res.on('finish', () => {
    const ligne = `${req.utilisateur ? `@${req.utilisateur.identifiant}` : 'anonyme'} ${req.method} ${req.originalUrl.split('?')[0]} -> ${res.statusCode} (${duree(Date.now() - debut)})`;
    if (res.statusCode >= 500) log.avertissement(ligne);
    else if (req.method === 'GET' && res.statusCode < 400) log.debug(ligne);
    else log.info(ligne);
  });
  next();
}

// Express 5 transmet ici les erreurs des routes asynchrones.
function gererErreurs(erreur, req, res, _next) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (erreur instanceof ErreurChemin) {
    res.status(erreur.statut).json({ erreur: erreur.message });
    return;
  }
  if (erreur.type === 'entity.parse.failed') {
    res.status(400).json({ erreur: 'Requête mal formée.' });
    return;
  }
  if (erreur.type === 'entity.too.large') {
    res.status(413).json({ erreur: 'Requête trop volumineuse.' });
    return;
  }
  const statut = erreur.status ?? erreur.statusCode;
  if (Number.isInteger(statut) && statut >= 400 && statut < 500) {
    res.status(statut).json({ erreur: statut === 404 ? 'Introuvable.' : 'Requête refusée.' });
    return;
  }
  log.erreur(`${req.method} ${req.originalUrl.split('?')[0]}`, erreur);
  res.status(500).json({ erreur: 'Erreur interne du serveur.' });
}

export function creerApp(ctx) {
  const { config, sessions, droits } = ctx;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.derriereProxy ? 1 : false);
  app.use(entetes(config));
  app.use(journalHttp);

  const api = express.Router();
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.get('/sante', (req, res) => res.json({ ok: true, version: config.version }));
  // Un fichier texte enregistré peut atteindre MAX_EDITION (plus l'échappement JSON).
  const corpsCourt = express.json({ limit: '256kb' });
  const corpsTexte = express.json({ limit: MAX_EDITION * 3 });
  api.use((req, res, next) => (req.path === '/texte' ? corpsTexte : corpsCourt)(req, res, next));
  api.use(sessions.charger);
  api.use(sessions.verifierCsrf);
  api.use((req, res, next) => {
    if (req.utilisateur) req.droits = droits.pour(req.utilisateur);
    next();
  });
  api.use(routesAuth(ctx));
  api.use('/compte', routesCompte(ctx));
  api.use('/admin', routesAdmin(ctx));
  api.use('/comptoir', routesComptoir(ctx));
  api.use('/televersements', routesTeleversements(ctx));
  api.use('/public', routesPubliques(ctx));
  api.use(routesPartages(ctx));
  api.use(routesFichiers(ctx));
  api.use(routesMedias(ctx));
  api.use(routesOperations(ctx));
  api.use(routesTextes(ctx));
  api.use((req, res) => res.status(404).json({ erreur: 'Route inconnue.' }));
  api.use(gererErreurs);
  app.use('/api', api);

  const interfaceCompilee = servirInterface(path.join(RACINE_PROJET, 'dist', 'client'));
  if (interfaceCompilee) {
    app.use(interfaceCompilee);
  } else {
    app.get('/', (req, res) => {
      res.type('text/plain; charset=utf-8').send('Interface non compilée : lancez « npm run build », ou « npm run dev:client » en développement.');
    });
  }
  app.use((req, res) => res.status(404).type('text/plain; charset=utf-8').send('Introuvable.'));
  app.use(gererErreurs);
  return app;
}
