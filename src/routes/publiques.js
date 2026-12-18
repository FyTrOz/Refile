// =============================================================================
// Refile : API des pages publiques (/r/<jeton> lien, /t/<jeton> transfert,
// /d/<jeton> demande File-moi). Sans compte.
//
//   - Débit limité par adresse IP (REFILE_DEBIT_PUBLIC requêtes par minute,
//     hors morceaux d'envoi), et 10 essais de mot de passe par quart d'heure.
//   - Un mot de passe juste pose un cookie signé, lié au partage et au
//     mot de passe : le changer ferme les accès déjà ouverts.
//   - Les contenus ne sont jamais interprétés par le navigateur :
//     Content-Disposition, nosniff et CSP « sandbox ».
// =============================================================================

import fs from 'node:fs/promises';

import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';

import { aMiniature, typeEnLigne } from '../commun/types.js';
import { ErreurChemin, nomDe } from '../securite/chemins.js';
import { entetesContenu } from '../securite/entetes.js';
import { egaux, empreinte } from '../securite/jetons.js';
import { verifier } from '../securite/mots-de-passe.js';
import { COOKIE_VISITEUR } from '../securite/session.js';
import { LARGEURS } from '../services/miniatures.js';
import { droitsDeLien } from '../services/partages.js';
import { disposition, envoyerZip, envoyerZipListe } from '../services/zip.js';
import { routeurTus } from './televersements.js';

const ACCES_SECONDES = 12 * 3600;
const INTROUVABLE = "Ce lien n'existe pas, ou plus.";
/** Message d'un partage fermé, selon son statut. */
const FERME = {
  revoque: 'Ce lien a été révoqué.',
  expire: 'Ce lien a expiré.',
  epuise: 'Ce lien a atteint son nombre maximum de téléchargements.',
};

function limiteur(windowMs, limit, options = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { erreur: 'Trop de requêtes. Patientez un peu avant de réessayer.' },
    ...options,
  });
}

/** Numéro d'élément ou de fichier passé en paramètre. */
function numero(valeur) {
  const n = Number(valeur);
  if (typeof valeur !== 'string' || !Number.isSafeInteger(n) || n < 0) throw new ErreurChemin('Introuvable.', 404);
  return n;
}

/** Vrai si la requête lit le fichier depuis le début (une reprise ne compte pas deux fois). */
function depuisLeDebut(req) {
  const plage = req.get('range');
  return !plage || /^bytes=0-/.test(plage.trim());
}

/** Nom d'archive sans séparateur de dossier. */
function nomArchive(titre) {
  return `${String(titre || 'Refile').replace(/[/\\]/g, '-').slice(0, 120)}.zip`;
}

export function routesPubliques(ctx) {
  const { partages, sessions, explorateur, miniatures, activite, config } = ctx;
  const routes = Router();

  // Les morceaux d'un envoi (PATCH, HEAD) ne comptent pas : un gros fichier en fait des centaines.
  routes.use(limiteur(60_000, config.partage.debitPublic, { skip: (req) => req.method === 'PATCH' || req.method === 'HEAD' }));
  routes.use((req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  const nomCookie = (p) => `refile_acces_${p.id}`;

  function aAcces(req, p) {
    if (!p.hash_mdp) return true;
    return egaux(req.cookies?.[nomCookie(p)], partages.preuveAcces(p));
  }

  /** Identité d'un visiteur : sa session, ou son cookie de visiteur. */
  function visiteurDe(req, res) {
    sessions.assurerVisiteur(req, res);
    return empreinte(`visiteur|${req.jetonSession ?? req.cookies[COOKIE_VISITEUR]}`);
  }

  function charger(req) {
    const p = partages.parJeton(req.params.jeton);
    if (!p) throw new ErreurChemin(INTROUVABLE, 404);
    return p;
  }

  /** Middleware : partage actif, mot de passe saisi s'il y en a un. */
  function ouvert(types) {
    return (req, res, next) => {
      const p = charger(req);
      if (!types.includes(p.type)) throw new ErreurChemin('Introuvable.', 404);
      const s = partages.statut(p);
      if (s !== 'actif') throw new ErreurChemin(FERME[s] ?? "Ce lien n'est plus actif.", 410);
      if (!aAcces(req, p)) return res.status(401).json({ erreur: 'Mot de passe requis.', verrouille: true });
      req.partage = p;
      return next();
    };
  }

  routes.get('/:jeton', async (req, res) => {
    const p = charger(req);
    const visiteur = visiteurDe(req, res);
    const acces = aAcces(req, p);
    if (acces && partages.statut(p) === 'actif' && req.utilisateur?.id !== p.auteur_id) partages.noterVue(p, visiteur);
    res.json({ partage: await partages.decrirePublic(p, acces), csrf: sessions.jetonCsrf(req) });
  });

  routes.post('/:jeton/acces', limiteur(15 * 60_000, 10, { skipSuccessfulRequests: true }), async (req, res) => {
    const p = charger(req);
    const mdp = req.body?.mot_de_passe;
    if (!p.hash_mdp) return res.json({ partage: await partages.decrirePublic(p, true) });
    if (typeof mdp !== 'string' || !(await verifier(p.hash_mdp, mdp))) {
      return res.status(401).json({ erreur: 'Mot de passe incorrect.' });
    }
    const attributs = [
      `${nomCookie(p)}=${partages.preuveAcces(p)}`,
      `Path=/api/public/${req.params.jeton}`,
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${ACCES_SECONDES}`,
    ];
    if (config.cookiesSecure) attributs.push('Secure');
    res.append('Set-Cookie', attributs.join('; '));
    activite.noter(req, 'acces-public', { partageId: p.id });
    return res.json({ partage: await partages.decrirePublic(p, true) });
  });

  /** Contenu d'un dossier partagé par un lien. */
  routes.get('/:jeton/liste', ouvert(['lien']), async (req, res) => {
    const { o, d, relatif } = await partages.ouvrirDansLien(req.partage, numero(req.query.e), req.query.chemin);
    if (!o.stat.isDirectory()) throw new ErreurChemin("Ce n'est pas un dossier.", 400);
    const liste = await explorateur.lister(d, o.racine.id, o.chemin);
    res.json({
      chemin: relatif,
      elements: liste.elements.map((e) => ({ nom: e.nom, dossier: e.dossier, taille: e.taille, modifie: e.modifie, enfants: e.enfants })),
    });
  });

  /** Fichier d'un lien (?e=&chemin=) ou d'un transfert (?f=). */
  async function fichierDemande(req) {
    const p = req.partage;
    if (p.type === 'lien') {
      const { o } = await partages.ouvrirDansLien(p, numero(req.query.e), req.query.chemin);
      if (!o.stat.isFile()) throw new ErreurChemin("Ce n'est pas un fichier.", 400);
      return { reel: o.reel, nom: nomDe(o.chemin), stat: o.stat };
    }
    const f = partages.fichierDeTransfert(p, numero(req.query.f));
    return { reel: f.reel, nom: f.nom.split('/').at(-1), stat: null };
  }

  routes.get('/:jeton/fichier', ouvert(['lien', 'transfert']), async (req, res, next) => {
    const p = req.partage;
    const f = await fichierDemande(req);
    const type = req.query.telecharger === '1' || !p.apercu ? null : typeEnLigne(f.nom);
    if (!type && depuisLeDebut(req)) {
      partages.consommerTelechargement(p);
      activite.noter(req, 'telechargement-public', { partageId: p.id, detail: { nom: f.nom } });
    }
    entetesContenu(res);
    res.setHeader('Content-Type', type ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', disposition(type ? 'inline' : 'attachment', f.nom));
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(f.reel, { dotfiles: 'allow', cacheControl: false }, (erreur) => {
      if (erreur && !res.headersSent) next(erreur.code === 'ENOENT' ? new ErreurChemin('Introuvable.', 404) : erreur);
    });
  });

  routes.get('/:jeton/miniature', ouvert(['lien', 'transfert']), async (req, res, next) => {
    if (!req.partage.apercu) throw new ErreurChemin('Aperçu désactivé.', 404);
    const f = await fichierDemande(req);
    if (!aMiniature(f.nom)) throw new ErreurChemin('Pas de miniature pour ce fichier.', 404);
    const demandee = Number.parseInt(String(req.query.taille ?? ''), 10);
    const largeur = LARGEURS.includes(demandee) ? demandee : LARGEURS[0];
    let fichier;
    try {
      fichier = await miniatures.obtenir(f.reel, f.stat ?? (await fs.stat(f.reel)), largeur);
    } catch {
      throw new ErreurChemin('Miniature impossible pour ce fichier.', 415);
    }
    entetesContenu(res);
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(fichier, { dotfiles: 'allow', cacheControl: false }, (erreur) => {
      if (erreur && !res.headersSent) next(erreur);
    });
  });

  /** Tout télécharger (.zip), ou un dossier d'un lien (?e=&chemin=). */
  routes.get('/:jeton/zip', ouvert(['lien', 'transfert']), async (req, res) => {
    const p = req.partage;
    if (p.type === 'transfert') {
      const fichiers = (await partages.decrirePublic(p, true)).fichiers.map((f) => ({ ...partages.fichierDeTransfert(p, f.id) }));
      partages.consommerTelechargement(p);
      activite.noter(req, 'telechargement-public', { partageId: p.id, detail: { zip: true } });
      await envoyerZipListe({ res, fichiers, nomArchive: nomArchive(p.titre) });
      return;
    }
    let ouverts;
    let droits;
    let nom = p.titre;
    if (req.query.e !== undefined) {
      const r = await partages.ouvrirDansLien(p, numero(req.query.e), req.query.chemin);
      ouverts = [r.o];
      droits = r.d;
      nom = r.o.chemin === '/' ? r.o.racine.nom : nomDe(r.o.chemin);
    } else {
      ouverts = [];
      const droitsElements = [];
      const description = await partages.decrirePublic(p, true);
      for (const e of description.elements) {
        if (e.absent) continue;
        const r = await partages.ouvrirDansLien(p, e.n, '/');
        ouverts.push(r.o);
        droitsElements.push(r.e);
      }
      if (ouverts.length === 0) throw new ErreurChemin('Plus rien à télécharger.', 410);
      droits = droitsDeLien(droitsElements);
    }
    partages.consommerTelechargement(p);
    activite.noter(req, 'telechargement-public', { partageId: p.id, detail: { zip: true } });
    await envoyerZip({ res, explorateur, droits, elements: ouverts, nomArchive: nomArchive(nom) });
  });

  /** Dépôts File-moi : envoi tus par un visiteur sans compte. */
  function demandeOuverte(req, res, next) {
    const p = charger(req);
    if (p.type !== 'demande') throw new ErreurChemin('Introuvable.', 404);
    if (partages.statut(p) !== 'actif') throw new ErreurChemin('Cette demande est close.', 410);
    if (!aAcces(req, p)) return res.status(401).json({ erreur: 'Mot de passe requis.', verrouille: true });
    req.depot = { partage: p, visiteur: visiteurDe(req, res) };
    return next();
  }
  routes.use(
    '/:jeton/televersements',
    routeurTus(ctx, {
      acces: [demandeOuverte],
      base: (req) => `/api/public/${req.params.jeton}/televersements`,
      requis: () => ['nom'],
    }),
  );

  return routes;
}
