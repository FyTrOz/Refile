// =============================================================================
// Refile : actions sur les fichiers.
//
// Droits exigés (calculés sur le chemin demandé ET sur le chemin réel) :
//   - créer un dossier, envoyer, coller : « écrire » sur le dossier de destination ;
//   - renommer : « écrire » sur l'élément et sur son dossier ;
//   - déplacer : « supprimer » sur l'élément et tout son contenu, « écrire » sur la destination ;
//   - copier : « lire » (seul ce qui est lisible est copié), « écrire » sur la destination ;
//   - corbeille : « supprimer » sur l'élément et tout son contenu ;
//   - restaurer : « supprimer » sur l'emplacement d'origine et « écrire » sur son dossier.
//
// Les règles de droits, le comptoir et le décompte des quotas suivent les
// éléments renommés ou déplacés : une règle qui protège un dossier part avec lui.
// Rien n'est jamais écrasé : un nom pris donne « nom (2) ».
// =============================================================================

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

import { journal } from '../journal.js';
import {
  DOSSIER_CORBEILLE,
  ErreurChemin,
  estDans,
  joindre,
  nomDe,
  parentDe,
  resoudre,
  segmentsDe,
  validerNomCreation,
} from '../securite/chemins.js';
import { deplacerSurDisque, espaceLibre, mesurer, nomLibre, nomsPresents, tailleLisible } from './disque.js';

const log = journal('fichiers');
const MAX_ELEMENTS_COPIE = 50_000;

/** Vrai si `descendant` est `chemin` ou se trouve dessous (chemins relatifs « /a/b »). */
function sousOuEgal(chemin, descendant) {
  return descendant === chemin || descendant.startsWith(`${chemin}/`);
}

export function creerOperations({ db, racines, explorateur, index, activite, quotas, config }) {
  // --- Suivi des chemins dans les tables -------------------------------------
  const prefixe = `racine = @rs AND (chemin = @cs OR substr(chemin, 1, length(@cs) + 1) = @cs || '/')`;
  const nouveau = `@cd || substr(chemin, length(@cs) + 1)`;
  const suivreDroits = db.prepare(`UPDATE OR REPLACE droits SET racine = @rd, chemin = ${nouveau} WHERE ${prefixe}`);
  const suivreComptoir = db.prepare(`UPDATE OR REPLACE comptoir SET racine = @rd, chemin = ${nouveau} WHERE ${prefixe}`);
  const suivreEnvois = db.prepare(`UPDATE envois SET racine = @rd, chemin = ${nouveau} WHERE ${prefixe}`);
  const suivrePartages = db.prepare(`UPDATE partage_elements SET racine = @rd, chemin = ${nouveau} WHERE ${prefixe}`);
  const suivreDemandes = db.prepare(`
    UPDATE partages SET depot_racine = @rd, depot_chemin = @cd || substr(depot_chemin, length(@cs) + 1)
    WHERE depot_racine = @rs AND (depot_chemin = @cs OR substr(depot_chemin, 1, length(@cs) + 1) = @cs || '/')
  `);
  const retirerComptoir = db.prepare(`DELETE FROM comptoir WHERE ${prefixe}`);
  const retirerDroits = db.prepare(`DELETE FROM droits WHERE ${prefixe}`);
  const retirerEnvois = db.prepare(`DELETE FROM envois WHERE ${prefixe}`);

  /**
   * Un élément change de place : ses règles, sa place au comptoir, son
   * décompte, ses liens de partage et ses demandes File-moi le suivent.
   */
  const suivre = db.transaction((rs, cs, rd, cd, { comptoir = true } = {}) => {
    const p = { rs, cs, rd, cd };
    suivreDroits.run(p);
    suivreEnvois.run(p);
    suivrePartages.run(p);
    suivreDemandes.run(p);
    if (comptoir) suivreComptoir.run(p);
    else retirerComptoir.run({ rs, cs });
  });

  // --- Corbeille ---------------------------------------------------------------
  const insererCorbeille = db.prepare(`
    INSERT INTO corbeille (racine, chemin_origine, nom, dossier, taille, supprime_par, supprime_le)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const lireCorbeille = db.prepare('SELECT * FROM corbeille WHERE id = ?');
  const toutesCorbeille = db.prepare(`
    SELECT c.*, u.nom AS par_nom FROM corbeille c LEFT JOIN utilisateurs u ON u.id = c.supprime_par
    ORDER BY c.supprime_le DESC, c.id DESC
  `);
  const perimees = db.prepare('SELECT * FROM corbeille WHERE supprime_le < ?');
  const supprimerLigneCorbeille = db.prepare('DELETE FROM corbeille WHERE id = ?');

  const dureeCorbeilleMs = config.corbeilleJours * 86_400_000;
  const cheminCorbeille = (id, nom) => `/${DOSSIER_CORBEILLE}/${id}/${nom}`;
  const stockageCorbeille = (racine, id) => path.join(racine.reel, DOSSIER_CORBEILLE, String(id));

  // --- Contrôles communs ---------------------------------------------------------

  /** Nom donné par l'utilisateur : valide partout, et visible dans Refile. */
  function nomAcceptable(brut) {
    const nom = validerNomCreation(brut);
    if (!config.montrerCaches && nom.startsWith('.')) {
      throw new ErreurChemin('Un nom qui commence par un point serait masqué : choisissez-en un autre.', 400);
    }
    return nom;
  }

  /** Droit sur le chemin demandé et sur le chemin réel (lien interne traversé). */
  function aLeDroit(droits, e, droit, { contenu = false } = {}) {
    const test = contenu ? (c) => droits.sousArbre(e.racine.id, c, droit) : (c) => droits.effectifs(e.racine.id, c)[droit];
    return test(e.chemin) && (e.cheminDisque === e.chemin || test(e.cheminDisque));
  }

  function refus(e, verbe) {
    if (e.racine.lectureSeule) return new ErreurChemin(`« ${e.racine.nom} » est en lecture seule.`, 403);
    return new ErreurChemin(`Vous ne pouvez pas ${verbe} « ${e.nom} ».`, 403);
  }

  /** Élément visible par le client après une opération. */
  async function decrire(racine, chemin, reel) {
    const stat = await fs.stat(reel);
    return {
      racine: racine.id,
      chemin,
      nom: nomDe(chemin),
      dossier: stat.isDirectory(),
      taille: stat.isDirectory() ? null : stat.size,
      modifie: Math.round(stat.mtimeMs),
    };
  }

  // --- Créer un dossier ------------------------------------------------------------

  /** `libre` : prend « Nouveau dossier (2) » si le nom est pris, au lieu de refuser. */
  async function creerDossier(req, racineId, cheminParent, nomBrut, { libre = false } = {}) {
    const d = await explorateur.ouvrirDossier(req.droits, racineId, cheminParent);
    let nom = nomAcceptable(nomBrut);
    if (libre) nom = await nomLibre(d.reel, nom, { dossier: true });
    else if ((await nomsPresents(d.reel)).has(nom.toLowerCase())) throw new ErreurChemin('Un élément porte déjà ce nom.', 409);
    const reel = path.join(d.reel, nom);
    try {
      await fs.mkdir(reel);
    } catch (erreur) {
      if (erreur.code === 'EEXIST') throw new ErreurChemin('Un élément porte déjà ce nom.', 409);
      throw erreur;
    }
    const cheminDisque = joindre(d.cheminReel, nom);
    await index.indexer(d.racine, cheminDisque);
    activite.noter(req, 'creation', { racine: d.racine.id, chemin: cheminDisque });
    return decrire(d.racine, joindre(d.chemin, nom), reel);
  }

  // --- Renommer -------------------------------------------------------------------------

  async function renommer(req, racineId, chemin, nomBrut) {
    const e = await explorateur.ouvrirEntree(req.droits, racineId, chemin);
    const parent = { racine: e.racine, chemin: parentDe(e.chemin), cheminDisque: e.cheminParentDisque, nom: e.nom };
    if (!aLeDroit(req.droits, e, 'ecrire') || !aLeDroit(req.droits, parent, 'ecrire')) throw refus(e, 'renommer');
    const nom = nomAcceptable(nomBrut);
    if (nom === e.nom) return { ...(await decrire(e.racine, e.chemin, e.absolu)), ancien: e.chemin };

    const presents = await nomsPresents(e.parentReel);
    presents.delete(e.nom.normalize('NFC').toLowerCase());
    if (presents.has(nom.toLowerCase())) throw new ErreurChemin('Un élément porte déjà ce nom.', 409);

    const reel = path.join(e.parentReel, nom);
    await fs.rename(e.absolu, reel);
    const cheminDisque = joindre(e.cheminParentDisque, nom);
    suivre(e.racine.id, e.cheminDisque, e.racine.id, cheminDisque);
    index.retirer(e.racine.id, e.cheminDisque);
    await index.indexer(e.racine, cheminDisque);
    activite.noter(req, 'renommage', { racine: e.racine.id, chemin: cheminDisque, detail: { ancien: e.cheminDisque } });
    return { ...(await decrire(e.racine, joindre(parentDe(e.chemin), nom), reel)), ancien: e.chemin };
  }

  // --- Déplacer ---------------------------------------------------------------------------

  /**
   * Déplace des éléments dans un dossier. `elements[i].nom` (facultatif) :
   * nom à donner à l'arrivée (« Annuler » remet le nom d'origine).
   * Renvoie { resultats, ignores, erreurs } : une erreur sur un élément
   * n'arrête pas les autres.
   */
  async function deplacer(req, elements, destination) {
    const d = await explorateur.ouvrirDossier(req.droits, destination.racine, destination.chemin);
    const prets = [];
    const ignores = [];
    for (const element of elements) {
      const e = await explorateur.ouvrirEntree(req.droits, element.racine, element.chemin);
      if (!aLeDroit(req.droits, e, 'supprimer', { contenu: true })) throw refus(e, 'déplacer');
      const nomVoulu = element.nom === undefined ? e.nom : nomAcceptable(element.nom);
      const memeRacine = e.racine.id === d.racine.id;
      if (memeRacine && e.cheminParentDisque === d.cheminReel && nomVoulu === e.nom) {
        ignores.push({ racine: e.racine.id, chemin: e.chemin });
        continue;
      }
      if (memeRacine && e.dossier && !e.lien && sousOuEgal(e.cheminDisque, d.cheminReel)) {
        throw new ErreurChemin(`Impossible de déplacer « ${e.nom} » dans lui-même.`, 400);
      }
      prets.push({ e, nomVoulu });
    }

    const resultats = [];
    const erreurs = [];
    for (const { e, nomVoulu } of prets) {
      try {
        const nom = await nomLibre(d.reel, nomVoulu, { dossier: e.dossier });
        const reel = path.join(d.reel, nom);
        await deplacerSurDisque(e.absolu, reel);
        const cheminDisque = joindre(d.cheminReel, nom);
        suivre(e.racine.id, e.cheminDisque, d.racine.id, cheminDisque);
        index.retirer(e.racine.id, e.cheminDisque);
        await index.indexer(d.racine, cheminDisque);
        activite.noter(req, 'deplacement', {
          racine: d.racine.id,
          chemin: cheminDisque,
          detail: { depuis: { racine: e.racine.id, chemin: e.cheminDisque } },
        });
        resultats.push({
          ...(await decrire(d.racine, joindre(d.chemin, nom), reel)),
          source: { racine: e.racine.id, chemin: e.chemin, nom: e.nom },
        });
      } catch (erreur) {
        if (!(erreur instanceof ErreurChemin)) log.avertissement(`déplacement de ${e.cheminDisque}`, erreur);
        erreurs.push({ racine: e.racine.id, chemin: e.chemin, erreur: erreur instanceof ErreurChemin ? erreur.message : 'Erreur du système de fichiers.' });
      }
    }
    if (resultats.length === 0 && erreurs.length > 0) throw new ErreurChemin(erreurs[0].erreur, 409);
    return { resultats, ignores, erreurs };
  }

  // --- Copier ---------------------------------------------------------------------------------

  /** Ce qu'une copie va écrire : seuls les fichiers lisibles, liens confinés. */
  async function inventaire(req, o, signal) {
    if (!o.stat.isDirectory()) return { taille: o.stat.size, nombre: 1 };
    let taille = 0;
    let nombre = 0;
    await explorateur.parcourir(
      req.droits,
      o.racine,
      o.chemin,
      o.reel,
      '',
      (f) => {
        nombre += 1;
        if (nombre > MAX_ELEMENTS_COPIE) throw new ErreurChemin(`Trop d'éléments à copier (plus de ${MAX_ELEMENTS_COPIE}).`, 400);
        if (!f.dossier) taille += f.taille;
      },
      signal,
    );
    return { taille, nombre };
  }

  async function copier(req, elements, destination) {
    const d = await explorateur.ouvrirDossier(req.droits, destination.racine, destination.chemin);
    const sources = [];
    let total = 0;
    for (const element of elements) {
      const o = await explorateur.ouvrir(req.droits, element.racine, element.chemin);
      if (o.chemin === '/') throw new ErreurChemin('Une racine entière ne se copie pas : ouvrez-la et sélectionnez son contenu.', 400);
      if (o.stat.isDirectory() && estDans(o.reel, d.reel)) {
        throw new ErreurChemin(`Impossible de copier « ${nomDe(o.chemin)} » dans lui-même.`, 400);
      }
      const inv = await inventaire(req, o);
      total += inv.taille;
      sources.push(o);
    }
    quotas.verifier(req.utilisateur.id, total);
    const libre = await espaceLibre(d.reel);
    if (libre !== null && total > libre) {
      throw new ErreurChemin(`Pas assez de place sur le disque : ${tailleLisible(total)} à copier, ${tailleLisible(libre)} libres.`, 507);
    }

    const resultats = [];
    for (const o of sources) {
      const dossier = o.stat.isDirectory();
      const nom = await nomLibre(d.reel, nomDe(o.chemin), { dossier });
      const reel = path.join(d.reel, nom);
      let taille = 0;
      try {
        if (!dossier) {
          await fs.copyFile(o.reel, reel, fsSync.constants.COPYFILE_EXCL);
          await fs.utimes(reel, o.stat.atime, o.stat.mtime).catch(() => {});
          taille = o.stat.size;
        } else {
          await fs.mkdir(reel);
          await explorateur.parcourir(req.droits, o.racine, o.chemin, o.reel, '', async (f) => {
            const cible = path.join(reel, ...f.relatif.split('/').filter(Boolean));
            if (f.dossier) {
              await fs.mkdir(cible, { recursive: true });
            } else {
              await fs.copyFile(f.reel, cible, fsSync.constants.COPYFILE_EXCL);
              await fs.utimes(cible, new Date(), new Date(f.modifie)).catch(() => {});
              taille += f.taille;
            }
          });
        }
      } catch (erreur) {
        await fs.rm(reel, { recursive: true, force: true });
        throw erreur;
      }
      const cheminDisque = joindre(d.cheminReel, nom);
      quotas.noter(req.utilisateur.id, d.racine.id, cheminDisque, taille);
      await index.indexer(d.racine, cheminDisque);
      activite.noter(req, 'copie', {
        racine: d.racine.id,
        chemin: cheminDisque,
        detail: { depuis: { racine: o.racine.id, chemin: o.chemin }, taille },
      });
      resultats.push({ ...(await decrire(d.racine, joindre(d.chemin, nom), reel)), source: { racine: o.racine.id, chemin: o.chemin } });
    }
    return { resultats };
  }

  // --- Corbeille -------------------------------------------------------------------------------

  async function mettreALaCorbeille(req, elements) {
    const entrees = [];
    for (const element of elements) {
      const e = await explorateur.ouvrirEntree(req.droits, element.racine, element.chemin);
      if (!aLeDroit(req.droits, e, 'supprimer', { contenu: true })) throw refus(e, 'mettre à la corbeille');
      entrees.push(e);
    }
    // Un dossier et son contenu sélectionnés ensemble : seul le dossier part.
    const retenues = entrees.filter(
      (e) => !entrees.some((a) => a !== e && a.racine.id === e.racine.id && a.dossier && e.cheminDisque.startsWith(`${a.cheminDisque}/`)),
    );

    const supprimes = [];
    for (const e of retenues) {
      const taille = e.lien ? 0 : e.dossier ? (await mesurer(e.absolu)).taille : e.stat.size;
      const id = Number(
        insererCorbeille.run(e.racine.id, e.cheminDisque, e.nom, e.dossier ? 1 : 0, taille, req.utilisateur.id, Date.now()).lastInsertRowid,
      );
      const stockage = stockageCorbeille(e.racine, id);
      try {
        await fs.mkdir(stockage, { recursive: true });
        await deplacerSurDisque(e.absolu, path.join(stockage, e.nom));
      } catch (erreur) {
        await fs.rm(stockage, { recursive: true, force: true }).catch(() => {});
        supprimerLigneCorbeille.run(id);
        throw erreur;
      }
      suivre(e.racine.id, e.cheminDisque, e.racine.id, cheminCorbeille(id, e.nom), { comptoir: false });
      index.retirer(e.racine.id, e.cheminDisque);
      activite.noter(req, 'corbeille', { racine: e.racine.id, chemin: e.cheminDisque, detail: { taille } });
      supprimes.push({ id, racine: e.racine.id, chemin: e.chemin, nom: e.nom, dossier: e.dossier });
    }
    return { supprimes };
  }

  /** Entrée de la corbeille visible par l'utilisateur : il pouvait la supprimer. */
  function entreeVisible(droits, ligne) {
    return Boolean(racines.parId.get(ligne.racine)?.reel) && droits.effectifs(ligne.racine, ligne.chemin_origine).supprimer;
  }

  function lireEntree(droits, id) {
    const ligne = Number.isSafeInteger(id) ? lireCorbeille.get(id) : undefined;
    if (!ligne || !entreeVisible(droits, ligne)) throw new ErreurChemin('Introuvable dans la corbeille.', 404);
    return ligne;
  }

  function listerCorbeille(req) {
    return toutesCorbeille
      .all()
      .filter((l) => entreeVisible(req.droits, l))
      .map((l) => ({
        id: l.id,
        racine: l.racine,
        chemin: l.chemin_origine,
        nom: l.nom,
        dossier: Boolean(l.dossier),
        taille: l.taille,
        supprimePar: l.par_nom ?? null,
        supprimeLe: l.supprime_le,
        expire: l.supprime_le + dureeCorbeilleMs,
      }));
  }

  /**
   * Dossier d'origine d'une restauration, recréé s'il a disparu. Chaque
   * niveau est résolu avant de créer le suivant : un lien symbolique posé
   * entre-temps ne peut pas faire sortir de la racine.
   */
  async function dossierOrigine(racine, chemin) {
    let courant = await resoudre(racine, '/');
    for (const segment of segmentsDe(chemin)) {
      const suivant = joindre(courant.cheminReel, segment);
      try {
        courant = await resoudre(racine, suivant);
      } catch (erreur) {
        if (!(erreur instanceof ErreurChemin) || erreur.statut !== 404) throw erreur;
        await fs.mkdir(path.join(courant.reel, segment));
        courant = await resoudre(racine, suivant);
      }
    }
    return courant;
  }

  async function restaurer(req, ids) {
    const restaures = [];
    for (const id of ids) {
      const ligne = lireEntree(req.droits, id);
      const racine = racines.get(ligne.racine);
      const parent = parentDe(ligne.chemin_origine);
      if (!req.droits.effectifs(racine.id, parent).ecrire) {
        throw new ErreurChemin(`Vous ne pouvez pas remettre « ${ligne.nom} » à sa place.`, 403);
      }
      const stockage = stockageCorbeille(racine, ligne.id);
      const source = path.join(stockage, ligne.nom);
      try {
        await fs.lstat(source);
      } catch {
        supprimerLigneCorbeille.run(ligne.id);
        throw new ErreurChemin(`« ${ligne.nom} » n'est plus dans la corbeille.`, 410);
      }
      const d = await dossierOrigine(racine, parent);
      const nom = await nomLibre(d.reel, ligne.nom, { dossier: Boolean(ligne.dossier) });
      await deplacerSurDisque(source, path.join(d.reel, nom));
      const chemin = joindre(d.cheminReel, nom);
      suivre(racine.id, cheminCorbeille(ligne.id, ligne.nom), racine.id, chemin);
      supprimerLigneCorbeille.run(ligne.id);
      await fs.rm(stockage, { recursive: true, force: true }).catch(() => {});
      await index.indexer(racine, chemin);
      activite.noter(req, 'restauration', { racine: racine.id, chemin });
      restaures.push({ id: ligne.id, racine: racine.id, chemin, nom, dossier: Boolean(ligne.dossier) });
    }
    return { restaures };
  }

  /** Suppression sans retour : le stockage, les règles et le décompte de l'élément. */
  async function effacer(racine, ligne) {
    await fs.rm(stockageCorbeille(racine, ligne.id), { recursive: true, force: true });
    const p = { rs: racine.id, cs: cheminCorbeille(ligne.id, ligne.nom) };
    db.transaction(() => {
      retirerDroits.run(p);
      retirerEnvois.run(p);
      supprimerLigneCorbeille.run(ligne.id);
    })();
  }

  async function supprimerDefinitivement(req, ids) {
    const supprimes = [];
    for (const id of ids) {
      const ligne = lireEntree(req.droits, id);
      await effacer(racines.get(ligne.racine), ligne);
      activite.noter(req, 'suppression', { racine: ligne.racine, chemin: ligne.chemin_origine, detail: { taille: ligne.taille } });
      supprimes.push(ligne.id);
    }
    return { supprimes };
  }

  /** Vide la corbeille des éléments trop anciens (REFILE_CORBEILLE_JOURS). */
  async function purgerCorbeille() {
    let n = 0;
    for (const ligne of perimees.all(Date.now() - dureeCorbeilleMs)) {
      const racine = racines.parId.get(ligne.racine);
      if (!racine?.reel) continue;
      try {
        await effacer(racine, ligne);
        activite.noter(null, 'suppression', { racine: ligne.racine, chemin: ligne.chemin_origine, detail: { purge: true } });
        n += 1;
      } catch (erreur) {
        log.avertissement(`purge de la corbeille (${ligne.racine}:${ligne.chemin_origine})`, erreur);
      }
    }
    if (n > 0) log.info(`${n} élément(s) supprimé(s) de la corbeille après ${config.corbeilleJours} jours`);
    return n;
  }

  return {
    creerDossier,
    renommer,
    deplacer,
    copier,
    mettreALaCorbeille,
    listerCorbeille,
    restaurer,
    supprimerDefinitivement,
    purgerCorbeille,
  };
}
