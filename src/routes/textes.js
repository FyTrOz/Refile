// =============================================================================
// Refile : consulter et modifier un fichier texte.
//   GET /api/texte?racine=…&chemin=…[&partie=fin]
//   PUT /api/texte { racine, chemin, contenu, version }
// Le corps du PUT a sa propre limite (voir app.js) : MAX_EDITION de texte.
// =============================================================================

import { Router } from 'express';

import { ErreurChemin } from '../securite/chemins.js';
import { exigerConnexion } from '../securite/session.js';
import { parametre } from './fichiers.js';

export function routesTextes(ctx) {
  const { textes } = ctx;
  const routes = Router();
  routes.use(exigerConnexion);

  routes.get('/texte', async (req, res) => {
    const partie = parametre(req, 'partie', { requis: false }) === 'fin' ? 'fin' : 'debut';
    res.json(await textes.lire(req, parametre(req, 'racine'), parametre(req, 'chemin'), { partie }));
  });

  routes.put('/texte', async (req, res) => {
    const { racine, chemin, contenu, version } = req.body ?? {};
    if (typeof racine !== 'string' || typeof chemin !== 'string' || !racine || !chemin) throw new ErreurChemin('Fichier manquant.', 400);
    if (typeof contenu !== 'string') throw new ErreurChemin('Contenu manquant.', 400);
    if (typeof version !== 'string' || !/^[0-9a-f]{24}$/.test(version)) throw new ErreurChemin('Version manquante : rouvrez le fichier.', 400);
    try {
      res.json(await textes.enregistrer(req, racine, chemin, contenu, version));
    } catch (erreur) {
      if (erreur instanceof ErreurChemin && erreur.donnees) {
        res.status(erreur.statut).json({ erreur: erreur.message, ...erreur.donnees });
        return;
      }
      throw erreur;
    }
  });

  return routes;
}
