// =============================================================================
// Refile : point d'entrée tus des envois (/api/televersements).
// Session et jeton CSRF obligatoires, comme toute requête qui modifie : le
// client tus les envoie (cookie, en-tête X-CSRF-Token).
// =============================================================================

import { Router } from 'express';

import { ErreurChemin } from '../securite/chemins.js';
import { exigerConnexion } from '../securite/session.js';

const VERSION = '1.0.0';
const CLES = new Set(['racine', 'dossier', 'nom', 'modifie']);
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** « racine ZG9j,nom cmFwcG9ydC5wZGY= » → { racine: 'doc', nom: 'rapport.pdf' }. */
export function lireMetadonnees(entete) {
  const meta = {};
  if (typeof entete !== 'string' || entete.length > 8192) throw new ErreurChemin('Upload-Metadata invalide.', 400);
  for (const paire of entete.split(',')) {
    const [cle, valeur = '', ...reste] = paire.trim().split(' ');
    if (!cle || reste.length > 0 || !BASE64.test(valeur)) throw new ErreurChemin('Upload-Metadata invalide.', 400);
    if (CLES.has(cle)) meta[cle] = Buffer.from(valeur, 'base64').toString('utf8');
  }
  for (const cle of ['racine', 'dossier', 'nom']) {
    if (!meta[cle]) throw new ErreurChemin(`Upload-Metadata : « ${cle} » manquant.`, 400);
  }
  return meta;
}

function entier(valeur, nom) {
  if (typeof valeur !== 'string' || !/^\d{1,16}$/.test(valeur)) throw new ErreurChemin(`${nom} invalide.`, 400);
  return Number(valeur);
}

/** Où le fichier a fini : le client s'en sert pour son message et pour « Annuler ». */
function entetesFin(res, r) {
  if (!r.fini) return;
  res.setHeader('Refile-Racine', encodeURIComponent(r.racine));
  res.setHeader('Refile-Chemin', encodeURIComponent(r.chemin));
}

export function routesTeleversements(ctx) {
  const { televersements, config } = ctx;
  const routes = Router();

  routes.use((req, res, next) => {
    res.setHeader('Tus-Resumable', VERSION);
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  routes.options('/', (req, res) => {
    res.setHeader('Tus-Version', VERSION);
    res.setHeader('Tus-Extension', 'creation,termination');
    if (config.envoi.tailleMax !== null) res.setHeader('Tus-Max-Size', String(config.envoi.tailleMax));
    res.status(204).end();
  });

  routes.use(exigerConnexion);
  routes.use((req, res, next) => {
    if (req.get('tus-resumable') !== VERSION) {
      res.setHeader('Tus-Version', VERSION);
      return res.status(412).json({ erreur: 'Version du protocole tus non prise en charge.' });
    }
    return next();
  });

  routes.post('/', async (req, res) => {
    if (req.get('upload-defer-length') !== undefined) throw new ErreurChemin('La taille doit être connue dès le départ.', 400);
    const taille = entier(req.get('upload-length'), 'Upload-Length');
    const r = await televersements.creer(req, taille, lireMetadonnees(req.get('upload-metadata')));
    res.setHeader('Location', `/api/televersements/${r.id}`);
    res.setHeader('Upload-Offset', String(r.fini ? taille : 0));
    entetesFin(res, r);
    res.status(201).end();
  });

  routes.head('/:id', (req, res) => {
    const t = televersements.etat(req, req.params.id);
    res.setHeader('Upload-Offset', String(t.recu));
    res.setHeader('Upload-Length', String(t.taille));
    res.status(200).end();
  });

  routes.patch('/:id', async (req, res) => {
    if ((req.get('content-type') ?? '').split(';')[0].trim() !== 'application/offset+octet-stream') {
      throw new ErreurChemin('Content-Type attendu : application/offset+octet-stream.', 415);
    }
    const offset = entier(req.get('upload-offset'), 'Upload-Offset');
    let r;
    try {
      r = await televersements.recevoir(req, req.params.id, offset, req);
    } catch (erreur) {
      if (erreur.offset !== undefined) res.setHeader('Upload-Offset', String(erreur.offset));
      throw erreur;
    }
    if (r.interrompu) {
      // Le client est parti : personne n'attend de réponse.
      if (!res.headersSent) res.destroy();
      return;
    }
    res.setHeader('Upload-Offset', String(r.recu));
    entetesFin(res, r);
    res.status(204).end();
  });

  routes.delete('/:id', async (req, res) => {
    await televersements.abandonner(req, req.params.id);
    res.status(204).end();
  });

  return routes;
}
