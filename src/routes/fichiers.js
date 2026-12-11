// =============================================================================
// Refile : explorateur en lecture (racines, dossiers, contenus, miniatures,
// recherche, zip).
// =============================================================================

import { Router } from 'express';

import { aMiniature, typeEnLigne } from '../commun/types.js';
import { entetesContenu } from '../securite/entetes.js';
import { ErreurChemin, nomDe } from '../securite/chemins.js';
import { jetonAleatoire } from '../securite/jetons.js';
import { exigerConnexion } from '../securite/session.js';
import { LARGEURS } from '../services/miniatures.js';
import { disposition, envoyerZip } from '../services/zip.js';

const MAX_ELEMENTS_ZIP = 1000;
const DUREE_TICKET_MS = 60_000;

/** Paramètre de requête texte (un paramètre répété est refusé). */
export function parametre(req, nom, { requis = true } = {}) {
  const valeur = req.query[nom];
  if (valeur === undefined || valeur === '') {
    if (requis) throw new ErreurChemin(`Paramètre « ${nom} » manquant.`, 400);
    return '';
  }
  if (typeof valeur !== 'string') throw new ErreurChemin(`Paramètre « ${nom} » invalide.`, 400);
  return valeur;
}

/** Liste d'éléments { racine, chemin } venue du client. */
export function lireElements(brut, max) {
  if (!Array.isArray(brut) || brut.length === 0) throw new ErreurChemin('Aucun élément.', 400);
  if (brut.length > max) throw new ErreurChemin(`Au plus ${max} éléments à la fois.`, 400);
  return brut.map((e) => {
    if (!e || typeof e.racine !== 'string' || typeof e.chemin !== 'string') throw new ErreurChemin('Élément invalide.', 400);
    return { racine: e.racine, chemin: e.chemin };
  });
}

function nomDuJour() {
  const d = new Date();
  const deux = (n) => String(n).padStart(2, '0');
  return `Refile-${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

export function routesFichiers(ctx) {
  const { explorateur, miniatures, index, activite, racines } = ctx;
  const routes = Router();
  routes.use(exigerConnexion);

  // Tickets de zip : un par téléchargement, liés à la session, valables 60 s.
  const tickets = new Map();
  function nettoyerTickets() {
    const maintenant = Date.now();
    for (const [cle, t] of tickets) if (t.expire < maintenant) tickets.delete(cle);
  }

  routes.get('/racines', async (req, res) => {
    res.json({ racines: await explorateur.listerRacines(req.droits) });
  });

  routes.get('/dossier', async (req, res) => {
    const resultat = await explorateur.lister(req.droits, parametre(req, 'racine'), parametre(req, 'chemin', { requis: false }));
    res.json(resultat);
  });

  routes.get('/contenu', async (req, res, next) => {
    const o = await explorateur.ouvrir(req.droits, parametre(req, 'racine'), parametre(req, 'chemin'));
    if (!o.stat.isFile()) throw new ErreurChemin("Ce n'est pas un fichier.", 400);
    const nom = nomDe(o.chemin);
    const telecharger = req.query.telecharger === '1';
    const type = telecharger ? null : typeEnLigne(nom);

    entetesContenu(res);
    res.setHeader('Content-Type', type ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', disposition(type ? 'inline' : 'attachment', nom));
    res.setHeader('Cache-Control', 'private, no-cache');
    if (telecharger) {
      activite.noter(req, 'telechargement', { racine: o.racine.id, chemin: o.chemin, detail: { taille: o.stat.size } });
    } else if (!req.get('range') || /^bytes=0-/.test(req.get('range').trim())) {
      activite.noter(req, 'consultation', { racine: o.racine.id, chemin: o.chemin });
    }
    res.sendFile(o.reel, { dotfiles: 'allow', cacheControl: false }, (erreur) => {
      if (erreur && !res.headersSent) next(erreur);
    });
  });

  routes.get('/miniature', async (req, res, next) => {
    const o = await explorateur.ouvrir(req.droits, parametre(req, 'racine'), parametre(req, 'chemin'));
    if (!o.stat.isFile() || !aMiniature(nomDe(o.chemin))) throw new ErreurChemin('Pas de miniature pour ce fichier.', 404);
    const demandee = Number.parseInt(String(req.query.taille ?? ''), 10);
    const largeur = LARGEURS.includes(demandee) ? demandee : LARGEURS[0];
    let fichier;
    try {
      fichier = await miniatures.obtenir(o.reel, o.stat, largeur);
    } catch {
      throw new ErreurChemin('Miniature impossible pour ce fichier.', 415);
    }
    entetesContenu(res);
    res.setHeader('Content-Type', 'image/webp');
    // L'adresse porte la date du fichier (v=) : une modification change d'adresse.
    res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
    res.sendFile(fichier, { dotfiles: 'allow', cacheControl: false }, (erreur) => {
      if (erreur && !res.headersSent) next(erreur);
    });
  });

  routes.get('/recherche', (req, res) => {
    const texte = parametre(req, 'q', { requis: false }).slice(0, 200);
    const racineId = parametre(req, 'racine', { requis: false });
    const resultats = [];
    for (const r of index.chercher(texte, 400)) {
      if (racineId && r.racine !== racineId) continue;
      if (!racines.parId.get(r.racine)?.reel) continue;
      if (!req.droits.peutLire(r.racine, r.chemin)) continue;
      resultats.push({
        racine: r.racine,
        chemin: r.chemin,
        nom: r.nom,
        dossier: Boolean(r.dossier),
        taille: r.taille,
        modifie: r.modifie,
      });
      if (resultats.length >= 60) break;
    }
    res.json({ resultats, indexation: index.enCours, indexe: index.etat.dernier });
  });

  /** Étape 1 du zip : vérifie les droits et rend une adresse de téléchargement à usage unique. */
  routes.post('/zip', async (req, res) => {
    const elements = lireElements(req.body?.elements, MAX_ELEMENTS_ZIP);
    const ouverts = [];
    for (const e of elements) ouverts.push(await explorateur.ouvrir(req.droits, e.racine, e.chemin));
    nettoyerTickets();
    const ticket = jetonAleatoire(18);
    const nom = ouverts.length === 1 ? `${ouverts[0].chemin === '/' ? ouverts[0].racine.nom : nomDe(ouverts[0].chemin)}.zip` : `${nomDuJour()}.zip`;
    tickets.set(ticket, { utilisateurId: req.utilisateur.id, elements, nom, expire: Date.now() + DUREE_TICKET_MS });
    res.json({ url: `/api/zip/${ticket}`, nom });
  });

  /** Étape 2 : le navigateur télécharge le zip, généré en flux. */
  routes.get('/zip/:ticket', async (req, res) => {
    nettoyerTickets();
    const t = tickets.get(req.params.ticket);
    if (!t || t.utilisateurId !== req.utilisateur.id) {
      return res.status(410).type('text/plain; charset=utf-8').send('Lien de téléchargement expiré : relancez le zip depuis Refile.');
    }
    tickets.delete(req.params.ticket);
    // Droits revérifiés au moment du téléchargement.
    const ouverts = [];
    for (const e of t.elements) ouverts.push(await explorateur.ouvrir(req.droits, e.racine, e.chemin));
    activite.noter(req, 'zip', { detail: { elements: t.elements.slice(0, 50), total: t.elements.length } });
    await envoyerZip({ res, explorateur, droits: req.droits, elements: ouverts, nomArchive: t.nom });
  });

  return routes;
}
