// =============================================================================
// Refile : le comptoir, mémorisé côté serveur (il suit l'utilisateur d'un
// appareil à l'autre). On y pose des fichiers venus de dossiers différents,
// puis on les refile ensemble.
// =============================================================================

import { Router } from 'express';

import { ErreurChemin, normaliserChemin, nomDe, parentDe } from '../securite/chemins.js';
import { exigerConnexion } from '../securite/session.js';
import { lireElements } from './fichiers.js';

const MAX_COMPTOIR = 500;

export function routesComptoir(ctx) {
  const { db, explorateur } = ctx;
  const routes = Router();
  routes.use(exigerConnexion);

  const lister = db.prepare('SELECT racine, chemin, ajoute_le FROM comptoir WHERE utilisateur_id = ? ORDER BY ajoute_le, rowid');
  const compter = db.prepare('SELECT COUNT(*) AS n FROM comptoir WHERE utilisateur_id = ?');
  const ajouter = db.prepare('INSERT OR IGNORE INTO comptoir (utilisateur_id, racine, chemin, ajoute_le) VALUES (?, ?, ?, ?)');
  const retirer = db.prepare('DELETE FROM comptoir WHERE utilisateur_id = ? AND racine = ? AND chemin = ?');
  const vider = db.prepare('DELETE FROM comptoir WHERE utilisateur_id = ?');

  /** Contenu du comptoir ; les éléments devenus inaccessibles en sont retirés. */
  async function contenu(req) {
    const elements = [];
    for (const ligne of lister.all(req.utilisateur.id)) {
      try {
        const o = await explorateur.ouvrir(req.droits, ligne.racine, ligne.chemin);
        elements.push({
          racine: o.racine.id,
          chemin: o.chemin,
          nom: o.chemin === '/' ? o.racine.nom : nomDe(o.chemin),
          origine: o.chemin === '/' ? o.racine.nom : nomDe(parentDe(o.chemin)) || o.racine.nom,
          dossier: o.stat.isDirectory(),
          taille: o.stat.isDirectory() ? null : o.stat.size,
          modifie: Math.round(o.stat.mtimeMs),
          ajoute: ligne.ajoute_le,
        });
      } catch (erreur) {
        if (!(erreur instanceof ErreurChemin)) throw erreur;
        retirer.run(req.utilisateur.id, ligne.racine, ligne.chemin);
      }
    }
    return elements;
  }

  routes.get('/', async (req, res) => {
    res.json({ elements: await contenu(req) });
  });

  routes.post('/', async (req, res) => {
    const elements = lireElements(req.body?.elements, MAX_COMPTOIR);
    const valides = [];
    for (const e of elements) {
      const o = await explorateur.ouvrir(req.droits, e.racine, e.chemin);
      valides.push(o);
    }
    if (compter.get(req.utilisateur.id).n + valides.length > MAX_COMPTOIR) {
      throw new ErreurChemin(`Le comptoir tient ${MAX_COMPTOIR} éléments au plus.`, 400);
    }
    const maintenant = Date.now();
    db.transaction(() => {
      valides.forEach((o, i) => ajouter.run(req.utilisateur.id, o.racine.id, o.chemin, maintenant + i));
    })();
    res.json({ elements: await contenu(req) });
  });

  routes.post('/retirer', async (req, res) => {
    const elements = lireElements(req.body?.elements, MAX_COMPTOIR);
    db.transaction(() => {
      for (const e of elements) retirer.run(req.utilisateur.id, e.racine, normaliserChemin(e.chemin));
    })();
    res.json({ elements: await contenu(req) });
  });

  routes.post('/vider', (req, res) => {
    vider.run(req.utilisateur.id);
    res.json({ elements: [] });
  });

  return routes;
}
