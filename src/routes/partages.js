// =============================================================================
// Refile : partages de l'utilisateur connecté (liens, transferts, demandes
// File-moi, rangée « Refiler à », « Partagés avec moi »).
// =============================================================================

import { Router } from 'express';

import { ErreurChemin } from '../securite/chemins.js';
import { exigerConnexion } from '../securite/session.js';

function identifiant(valeur) {
  const n = Number(valeur);
  if (!Number.isSafeInteger(n) || n <= 0) throw new ErreurChemin('Introuvable.', 404);
  return n;
}

export function routesPartages(ctx) {
  const { partages, courriel } = ctx;
  const routes = Router();
  routes.use(['/partages', '/transferts', '/demandes', '/personnes'], exigerConnexion);

  routes.get('/partages', (req, res) => {
    res.json({ partages: partages.lister(req), courriel: courriel.actif });
  });

  routes.get('/partages/recus', (req, res) => {
    res.json({ partages: partages.partagesRecus(req) });
  });

  routes.post('/partages', async (req, res) => {
    res.status(201).json({ partage: await partages.creerLien(req, req.body ?? {}) });
  });

  routes.delete('/partages/:id', async (req, res) => {
    res.json({ partage: await partages.revoquer(req, identifiant(req.params.id)) });
  });

  routes.post('/partages/:id/retablir', (req, res) => {
    res.json({ partage: partages.retablir(req, identifiant(req.params.id)) });
  });

  routes.get('/personnes', (req, res) => {
    if (req.utilisateur.role === 'invite') return res.json({ utilisateurs: [], groupes: [], contacts: [], courriel: false });
    return res.json(partages.personnes(req));
  });

  routes.post('/transferts', async (req, res) => {
    res.status(201).json(await partages.creerTransfert(req));
  });

  routes.get('/transferts/:id', (req, res) => {
    res.json(partages.brouillon(req, identifiant(req.params.id)));
  });

  routes.post('/transferts/:id/elements', async (req, res) => {
    res.json(await partages.ajouterElements(req, identifiant(req.params.id), req.body?.elements));
  });

  routes.delete('/transferts/:id/fichiers/:fichier', async (req, res) => {
    res.json(await partages.retirerFichier(req, identifiant(req.params.id), identifiant(req.params.fichier)));
  });

  routes.post('/transferts/:id/finaliser', async (req, res) => {
    res.json({ partage: await partages.finaliserTransfert(req, identifiant(req.params.id), req.body ?? {}) });
  });

  routes.delete('/transferts/:id', async (req, res) => {
    await partages.abandonnerTransfert(req, identifiant(req.params.id));
    res.status(204).end();
  });

  routes.post('/demandes', async (req, res) => {
    res.status(201).json({ partage: await partages.creerDemande(req, req.body ?? {}) });
  });

  return routes;
}
