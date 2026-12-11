// =============================================================================
// Refile : administration (/api/admin). Réservée aux administrateurs : tout
// autre compte reçoit 404, comme si la route n'existait pas.
// =============================================================================

import { Router } from 'express';

import { parametre } from './fichiers.js';

export function routesAdmin(ctx) {
  const { administration, config, db } = ctx;
  const routes = Router();
  const compterComptes = db.prepare('SELECT COUNT(*) AS n, SUM(actif) AS actifs FROM utilisateurs');

  routes.use((req, res, next) => {
    if (!req.utilisateur) return res.status(401).json({ erreur: 'Connectez-vous pour continuer.', reconnexion: true });
    if (req.utilisateur.role !== 'admin') return res.status(404).json({ erreur: 'Route inconnue.' });
    return next();
  });

  routes.get('/resume', async (req, res) => {
    const c = compterComptes.get();
    res.json({ serveur: config.nomServeur, version: config.version, quotaDefaut: config.quotaDefaut ?? null, comptes: c.n, actifs: c.actifs ?? 0, racines: await administration.listeRacines() });
  });

  /* Comptes */
  routes.get('/utilisateurs', (req, res) => res.json({ utilisateurs: administration.utilisateurs() }));
  routes.post('/utilisateurs', async (req, res) => {
    res.status(201).json(await administration.creerUtilisateur(req, req.body ?? {}));
  });
  routes.patch('/utilisateurs/:id', async (req, res) => {
    res.json(await administration.modifierUtilisateur(req, req.params.id, req.body ?? {}));
  });
  routes.delete('/utilisateurs/:id', (req, res) => {
    administration.supprimer(req, req.params.id);
    res.json({ ok: true });
  });

  /* Groupes */
  routes.get('/groupes', (req, res) => res.json({ groupes: administration.groupes() }));
  routes.post('/groupes', (req, res) => res.status(201).json({ groupe: administration.creerGroupe(req, req.body ?? {}) }));
  routes.patch('/groupes/:id', (req, res) => res.json({ groupe: administration.modifierGroupe(req, req.params.id, req.body ?? {}) }));
  routes.delete('/groupes/:id', (req, res) => {
    administration.supprimerUnGroupe(req, req.params.id);
    res.json({ ok: true });
  });
  routes.put('/groupes/:id/membres/:compte', (req, res) => {
    res.json({ groupe: administration.membre(req, req.params.id, req.params.compte, true) });
  });
  routes.delete('/groupes/:id/membres/:compte', (req, res) => {
    res.json({ groupe: administration.membre(req, req.params.id, req.params.compte, false) });
  });

  /* Droits */
  routes.get('/arbre', async (req, res) => {
    res.json(await administration.sousDossiers(parametre(req, 'racine'), parametre(req, 'chemin', { requis: false })));
  });
  routes.get('/droits', (req, res) => {
    res.json(administration.reglesSur(parametre(req, 'racine'), parametre(req, 'chemin', { requis: false })));
  });
  routes.put('/droits', (req, res) => res.json(administration.ecrireDroit(req, req.body ?? {})));
  routes.delete('/droits/:id', (req, res) => {
    const r = administration.retirerDroit(req, req.params.id);
    res.json(administration.reglesSur(r.racine, r.chemin));
  });
  routes.get('/effectifs', (req, res) => {
    res.json({
      droits: administration.effectifs(parametre(req, 'compte'), parametre(req, 'racine'), parametre(req, 'chemin', { requis: false })),
    });
  });

  /* Journal */
  routes.get('/journal', (req, res) => {
    const q = (nom) => (typeof req.query[nom] === 'string' ? req.query[nom] : undefined);
    res.json(administration.journal({ famille: q('type'), compte: q('compte'), texte: q('texte'), avant: q('avant'), limite: q('limite') }));
  });

  return routes;
}
