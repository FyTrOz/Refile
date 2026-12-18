// =============================================================================
// Refile : détails d'un élément, et vidéo (analyse, images, flux converti).
// =============================================================================

import { Router } from 'express';

import { categorie } from '../commun/types.js';
import { entetesContenu } from '../securite/entetes.js';
import { ErreurChemin, nomDe } from '../securite/chemins.js';
import { exigerConnexion } from '../securite/session.js';
import { parametre } from './fichiers.js';

function nombre(req, nom, { min = 0, max = 1e7 } = {}) {
  const brut = req.query[nom];
  if (brut === undefined || brut === '') return null;
  const n = Number(brut);
  if (typeof brut !== 'string' || !Number.isFinite(n) || n < min || n > max) throw new ErreurChemin(`Paramètre « ${nom} » invalide.`, 400);
  return n;
}

export function routesMedias(ctx) {
  const { explorateur, medias, details, activite } = ctx;
  const routes = Router();
  routes.use(exigerConnexion);

  routes.get('/details', async (req, res) => {
    const complet = req.query.complet === '1';
    res.json(await details.decrire(req, parametre(req, 'racine'), parametre(req, 'chemin', { requis: false }) || '/', { complet }));
  });

  /** Ouvre un fichier vidéo ou audio lisible par le compte. */
  async function ouvrirMedia(req) {
    const o = await explorateur.ouvrir(req.droits, parametre(req, 'racine'), parametre(req, 'chemin'));
    const cat = categorie(nomDe(o.chemin));
    if (!o.stat.isFile() || (cat !== 'video' && cat !== 'audio')) throw new ErreurChemin("Ce n'est pas une vidéo.", 400);
    if (!(await medias.pret)) throw new ErreurChemin('Lecture convertie indisponible : ffmpeg est absent du serveur.', 501);
    return o;
  }

  routes.get('/media/analyse', async (req, res) => {
    const o = await ouvrirMedia(req);
    let analyse;
    try {
      analyse = await medias.analyser(o.reel, o.stat);
    } catch {
      throw new ErreurChemin('Fichier illisible par ffmpeg.', 415);
    }
    res.setHeader('Cache-Control', 'private, no-cache');
    res.json(analyse);
  });

  /** Une image du film : miniature par défaut (sans t) ou à l'instant t (s). */
  routes.get('/media/image', async (req, res, next) => {
    const o = await ouvrirMedia(req);
    const instant = nombre(req, 't');
    const largeur = nombre(req, 'taille') ?? 256;
    // Le navigateur abandonne la demande (vignette sortie de l'écran, survol
    // déplacé) : l'image encore en file d'attente n'est pas produite.
    const controleur = new AbortController();
    res.on('close', () => controleur.abort());
    if (req.destroyed || res.destroyed) controleur.abort();
    let fichier;
    try {
      fichier = await medias.image(o.reel, o.stat, { instant, largeur, signal: controleur.signal });
    } catch {
      if (controleur.signal.aborted) return;
      throw new ErreurChemin('Pas d’image pour ce fichier.', 415);
    }
    entetesContenu(res);
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
    res.sendFile(fichier, { dotfiles: 'allow', cacheControl: false }, (erreur) => {
      if (erreur && !res.headersSent) next(erreur);
    });
  });

  /**
   * Le film en MP4 fragmenté, son converti en AAC, à partir de « debut » (s).
   * « video=convertir » : image réencodée en H.264 (navigateur sans décodeur HEVC).
   */
  routes.get('/media/flux', async (req, res) => {
    const o = await ouvrirMedia(req);
    let analyse;
    try {
      analyse = await medias.analyser(o.reel, o.stat);
    } catch {
      throw new ErreurChemin('Fichier illisible par ffmpeg.', 415);
    }
    const debut = nombre(req, 'debut') ?? 0;
    const piste = nombre(req, 'piste', { max: 64 });
    if (piste !== null && !analyse.pistes[piste]) throw new ErreurChemin('Piste son inconnue.', 400);
    const convertir = req.query.video === 'convertir';
    if (debut === 0) activite.noter(req, 'consultation', { racine: o.racine.id, chemin: o.chemin, detail: { converti: true } });
    entetesContenu(res);
    if (!medias.diffuser(o.reel, analyse, { debut, piste, convertir }, req, res)) {
      throw new ErreurChemin('Trop de lectures converties en cours : réessayez dans un instant.', 503);
    }
  });

  return routes;
}
