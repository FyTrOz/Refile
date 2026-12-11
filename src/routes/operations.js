// =============================================================================
// Refile : actions sur les fichiers (créer, renommer, déplacer, copier,
// corbeille). Toutes passent par la session et le jeton CSRF ; les droits
// sont vérifiés par le service des opérations.
// =============================================================================

import { Router } from 'express';

import { ErreurChemin } from '../securite/chemins.js';
import { exigerConnexion } from '../securite/session.js';
import { lireElements } from './fichiers.js';

const MAX_ELEMENTS = 500;

function texte(valeur, nom) {
  if (typeof valeur !== 'string' || valeur === '') throw new ErreurChemin(`Champ « ${nom} » manquant.`, 400);
  return valeur;
}

function destination(brut) {
  if (!brut || typeof brut !== 'object') throw new ErreurChemin('Destination manquante.', 400);
  return { racine: texte(brut.racine, 'destination.racine'), chemin: texte(brut.chemin, 'destination.chemin') };
}

function identifiants(brut) {
  if (!Array.isArray(brut) || brut.length === 0) throw new ErreurChemin('Aucun élément.', 400);
  if (brut.length > MAX_ELEMENTS) throw new ErreurChemin(`Au plus ${MAX_ELEMENTS} éléments à la fois.`, 400);
  if (!brut.every((id) => Number.isSafeInteger(id))) throw new ErreurChemin('Identifiant invalide.', 400);
  return brut;
}

export function routesOperations(ctx) {
  const { operations } = ctx;
  const routes = Router();
  routes.use(exigerConnexion);

  routes.post('/dossier/creer', async (req, res) => {
    const { racine, chemin, nom, libre } = req.body ?? {};
    const element = await operations.creerDossier(req, texte(racine, 'racine'), texte(chemin, 'chemin'), texte(nom, 'nom'), {
      libre: libre === true,
    });
    res.status(201).json({ element });
  });

  routes.post('/renommer', async (req, res) => {
    const { racine, chemin, nom } = req.body ?? {};
    const element = await operations.renommer(req, texte(racine, 'racine'), texte(chemin, 'chemin'), texte(nom, 'nom'));
    res.json({ element });
  });

  routes.post('/deplacer', async (req, res) => {
    const elements = lireElements(req.body?.elements, MAX_ELEMENTS).map((e, i) => {
      const nom = req.body.elements[i].nom;
      if (nom !== undefined && typeof nom !== 'string') throw new ErreurChemin('Nom invalide.', 400);
      return nom === undefined ? e : { ...e, nom };
    });
    res.json(await operations.deplacer(req, elements, destination(req.body?.destination)));
  });

  routes.post('/copier', async (req, res) => {
    const elements = lireElements(req.body?.elements, MAX_ELEMENTS);
    res.json(await operations.copier(req, elements, destination(req.body?.destination)));
  });

  routes.post('/corbeille', async (req, res) => {
    res.json(await operations.mettreALaCorbeille(req, lireElements(req.body?.elements, MAX_ELEMENTS)));
  });

  routes.get('/corbeille', (req, res) => {
    res.json({ elements: operations.listerCorbeille(req), jours: ctx.config.corbeilleJours });
  });

  routes.post('/corbeille/restaurer', async (req, res) => {
    res.json(await operations.restaurer(req, identifiants(req.body?.ids)));
  });

  routes.post('/corbeille/supprimer', async (req, res) => {
    res.json(await operations.supprimerDefinitivement(req, identifiants(req.body?.ids)));
  });

  return routes;
}
