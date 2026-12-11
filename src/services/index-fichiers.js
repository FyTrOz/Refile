// =============================================================================
// Refile : index des noms de fichiers pour la recherche (SQLite FTS5).
//
// Un parcours complet des racines tourne au démarrage puis toutes les
// REFILE_INDEX_MINUTES. Chaque parcours porte un numéro (« génération ») :
// les entrées qu'il n'a pas revues sont supprimées à la fin. Les liens
// symboliques ne sont pas suivis (ni boucle, ni sortie de racine).
// Les résultats sont filtrés par les droits au moment de la recherche.
// =============================================================================

import fs from 'node:fs/promises';
import path from 'node:path';

import { lireParametre, ecrireParametre } from '../base/connexion.js';
import { duree, journal } from '../journal.js';
import { estInterne, joindre, nomDe, parentDe, segmentsDe } from '../securite/chemins.js';

const log = journal('index');
// eslint-disable-next-line no-control-regex -- on cherche justement les caractères de contrôle.
const CONTROLE = /[\u0000-\u001f\u007f�]/;
const TAILLE_LOT = 1000;

/** Texte saisi → requête FTS5 sûre : chaque mot devient un préfixe entre guillemets. */
export function requeteRecherche(texte) {
  if (typeof texte !== 'string') return null;
  const mots = texte
    .normalize('NFKC')
    .split(/[\s"'`*^:()[\]{}.,;!?_\-/\\+|<>=~@#$%&]+/u)
    .filter(Boolean)
    .slice(0, 8);
  if (mots.length === 0) return null;
  return mots.map((m) => `"${m.replace(/"/g, '""')}"*`).join(' ');
}

/** `surFin(ids)` est appelé après chaque parcours complet, avec les racines parcourues. */
export function creerIndex({ db, racines, config, surFin = null }) {
  const inserer = db.prepare(`
    INSERT INTO index_fichiers (racine, chemin, nom, dossier, taille, modifie, generation)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (racine, chemin) DO UPDATE SET
      dossier = excluded.dossier, taille = excluded.taille,
      modifie = excluded.modifie, generation = excluded.generation
  `);
  const purger = db.prepare('DELETE FROM index_fichiers WHERE racine = ? AND generation <> ?');
  const retirerPrefixe = db.prepare(
    `DELETE FROM index_fichiers WHERE racine = ? AND (chemin = ? OR substr(chemin, 1, length(?) + 1) = ? || '/')`,
  );
  const purgerRacinesRetirees = db.prepare(
    `DELETE FROM index_fichiers WHERE racine NOT IN (SELECT value FROM json_each(?))`,
  );
  const rechercher = db.prepare(`
    SELECT f.racine, f.chemin, f.nom, f.dossier, f.taille, f.modifie
    FROM index_recherche JOIN index_fichiers f ON f.id = index_recherche.rowid
    WHERE index_recherche MATCH ?
    ORDER BY bm25(index_recherche, 10.0, 1.0)
    LIMIT ?
  `);
  const ecrireLot = db.transaction((lignes) => {
    for (const l of lignes) inserer.run(...l);
  });

  let generation = Number(lireParametre(db, 'index_generation') ?? 0);
  let enCours = null;
  let minuteur = null;
  let depart = null;
  let arrete = false;
  const etat = { dernier: null, entrees: 0, duree: null };

  function ignorer(nom, cheminParent) {
    if (CONTROLE.test(nom) || nom.includes('\\')) return true;
    if (cheminParent === '/' && estInterne(nom)) return true;
    return !config.montrerCaches && nom.startsWith('.');
  }

  /** Indexe tout ce qui se trouve sous `depart` (sans `depart` lui-même). */
  async function parcourirDepuis(racine, gen, depart) {
    const pile = [depart];
    let lot = [];
    let total = 0;
    while (pile.length > 0 && !arrete) {
      const chemin = pile.pop();
      const absolu = path.join(racine.reel, ...segmentsDe(chemin));
      let entrees;
      try {
        entrees = await fs.readdir(absolu, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entree of entrees) {
        if (ignorer(entree.name, chemin) || entree.isSymbolicLink()) continue;
        const dossier = entree.isDirectory();
        if (!dossier && !entree.isFile()) continue;
        const enfant = joindre(chemin, entree.name);
        let stat;
        try {
          stat = await fs.lstat(path.join(absolu, entree.name));
        } catch {
          continue;
        }
        if (dossier) pile.push(enfant);
        lot.push([racine.id, enfant, entree.name, dossier ? 1 : 0, dossier ? null : stat.size, Math.round(stat.mtimeMs), gen]);
        if (lot.length >= TAILLE_LOT) {
          ecrireLot(lot);
          total += lot.length;
          lot = [];
          // Laisse respirer la boucle d'événements entre deux lots.
          await new Promise((r) => setImmediate(r));
        }
      }
    }
    ecrireLot(lot);
    total += lot.length;
    return total;
  }

  async function parcourirRacine(racine, gen) {
    const total = await parcourirDepuis(racine, gen, '/');
    if (!arrete) purger.run(racine.id, gen);
    return total;
  }

  /** Retire un élément et tout son contenu de l'index (corbeille, ancien emplacement). */
  function retirer(racineId, chemin) {
    retirerPrefixe.run(racineId, chemin, chemin, chemin);
  }

  /**
   * (Ré)indexe un élément et son contenu après une création, un envoi, un
   * déplacement ou une restauration. La génération courante est utilisée :
   * un parcours complet en cours ne les purgera pas.
   */
  async function indexer(racine, chemin) {
    if (chemin === '/') return;
    const nom = nomDe(chemin);
    if (ignorer(nom, parentDe(chemin))) return;
    let stat;
    try {
      stat = await fs.lstat(path.join(racine.reel, ...segmentsDe(chemin)));
    } catch {
      return;
    }
    if (stat.isSymbolicLink()) return;
    const dossier = stat.isDirectory();
    if (!dossier && !stat.isFile()) return;
    ecrireLot([[racine.id, chemin, nom, dossier ? 1 : 0, dossier ? null : stat.size, Math.round(stat.mtimeMs), generation]]);
    if (dossier) await parcourirDepuis(racine, generation, chemin);
  }

  /** Lance un parcours complet (un seul à la fois). */
  function reindexer() {
    if (enCours) return enCours;
    enCours = (async () => {
      const debut = Date.now();
      generation += 1;
      const gen = generation;
      ecrireParametre(db, 'index_generation', String(gen));
      purgerRacinesRetirees.run(JSON.stringify(racines.liste.map((r) => r.id)));
      let total = 0;
      const parcourues = [];
      for (const racine of racines.disponibles()) {
        try {
          total += await parcourirRacine(racine, gen);
          if (!arrete) parcourues.push(racine.id);
        } catch (erreur) {
          log.avertissement(`parcours de « ${racine.nom} » interrompu`, erreur);
        }
      }
      if (surFin && parcourues.length > 0) {
        try {
          surFin(parcourues);
        } catch (erreur) {
          log.avertissement('après indexation', erreur);
        }
      }
      Object.assign(etat, { dernier: Date.now(), entrees: total, duree: Date.now() - debut });
      log.info(`${total} entrées indexées en ${duree(Date.now() - debut)}`);
    })().finally(() => {
      enCours = null;
    });
    return enCours;
  }

  function demarrer() {
    depart = setTimeout(() => reindexer().catch((e) => log.erreur('indexation', e)), 3000);
    depart.unref();
    if (config.indexMinutes > 0) {
      minuteur = setInterval(() => reindexer().catch((e) => log.erreur('indexation', e)), config.indexMinutes * 60_000);
      minuteur.unref();
    }
  }

  async function arreter() {
    arrete = true;
    clearTimeout(depart);
    clearInterval(minuteur);
    await enCours?.catch(() => {});
  }

  /** Résultats bruts (non filtrés par les droits). */
  function chercher(texte, limite = 200) {
    const requete = requeteRecherche(texte);
    if (!requete) return [];
    return rechercher.all(requete, limite);
  }

  return { reindexer, demarrer, arreter, chercher, retirer, indexer, etat, get enCours() { return Boolean(enCours); } };
}
