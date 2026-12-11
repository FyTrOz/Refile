// =============================================================================
// Refile : envoi de fichiers par morceaux (protocole tus 1.0, extensions
// « creation » et « termination »).
//
// Pourquoi un serveur tus maison plutôt que @tus/server : chaque requête doit
// passer par la session, le CSRF, les droits, le quota et le confinement des
// chemins de Refile. Le cœur du protocole tient en quatre requêtes ; le client
// reste le client officiel (tus-js-client).
//
//   POST   crée l'envoi : destination et nom dans Upload-Metadata ;
//   HEAD   donne l'offset reçu (reprise après coupure) ;
//   PATCH  ajoute un morceau à l'offset annoncé ;
//   DELETE abandonne l'envoi.
//
// Trois destinations :
//   - dossier   : un dossier d'une racine, selon les droits de l'auteur ;
//   - transfert : un transfert en brouillon (/data/transferts/<id>/) ;
//   - depot     : le dossier d'une demande File-moi, envoyé par un visiteur
//                 sans compte (identifié par son cookie), au quota de l'auteur
//                 de la demande.
// Les octets s'ajoutent à .refile-envois/<id>.part dans la racine de
// destination (même disque : le déplacement final est instantané), ou dans le
// dossier du transfert. Un envoi n'appartient qu'à son auteur : pour les
// autres, il n'existe pas (404). À la fin, le fichier prend un nom libre
// (« photo (2).jpg ») : rien n'est écrasé.
// =============================================================================

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { once } from 'node:events';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { journal } from '../journal.js';
import { DOSSIER_ENVOIS, ErreurChemin, joindre, validerNomCreation } from '../securite/chemins.js';
import { jetonAleatoire } from '../securite/jetons.js';
import { deplacerSurDisque, espaceLibre, nomLibre, tailleLisible } from './disque.js';

const log = journal('envois');
const ID = /^[A-Za-z0-9_-]{22}$/;
const MAX_EN_COURS = 500;
const MAX_EN_COURS_VISITEUR = 50;
const ABANDON_MS = 24 * 3600_000;

export function creerTeleversements({ db, racines, explorateur, index, activite, quotas, config, partages }) {
  const inserer = db.prepare(`
    INSERT INTO televersements (id, utilisateur_id, racine, dossier, nom, taille, recu, modifie, cree_le, maj_le, type, partage_id, visiteur)
    VALUES (@id, @utilisateur, @racine, @dossier, @nom, @taille, 0, @modifie, @maintenant, @maintenant, @type, @partage, @visiteur)
  `);
  const lire = db.prepare('SELECT * FROM televersements WHERE id = ?');
  const enCours = db.prepare("SELECT COUNT(*) AS n FROM televersements WHERE utilisateur_id = ? AND type <> 'depot'");
  const enCoursVisiteur = db.prepare("SELECT COUNT(*) AS n FROM televersements WHERE type = 'depot' AND partage_id = ? AND visiteur = ?");
  const majRecu = db.prepare('UPDATE televersements SET recu = ?, maj_le = ? WHERE id = ?');
  const supprimer = db.prepare('DELETE FROM televersements WHERE id = ?');
  const abandonnes = db.prepare('SELECT * FROM televersements WHERE maj_le < ?');
  const tous = db.prepare('SELECT id, racine FROM televersements');

  /** Envois dont un morceau est en train d'arriver : un seul PATCH à la fois. */
  const verrous = new Set();

  const dossierTemporaireRacine = (racine) => path.join(racine.reel, DOSSIER_ENVOIS);
  const dossierTemporaireTransfert = (partageId) => path.join(config.dossierTransferts, String(partageId));

  /** Fichier où arrivent les octets, ou null si sa racine est indisponible. */
  function temporaireDe(t) {
    if (t.type === 'transfert') return path.join(dossierTemporaireTransfert(t.partage_id), `${t.id}.part`);
    const racine = racines.parId.get(t.racine);
    return racine?.reel ? path.join(dossierTemporaireRacine(racine), `${t.id}.part`) : null;
  }

  /**
   * L'envoi de ce demandeur, ou 404 (même s'il appartient à quelqu'un d'autre).
   * req.depot ({ partage, visiteur }) : visiteur d'une demande File-moi.
   */
  function envoiDe(req, id) {
    const t = typeof id === 'string' && ID.test(id) ? lire.get(id) : undefined;
    const sien = req.depot
      ? t?.type === 'depot' && t.partage_id === req.depot.partage.id && t.visiteur === req.depot.visiteur
      : t && t.type !== 'depot' && t.utilisateur_id === req.utilisateur?.id;
    if (!sien) throw new ErreurChemin('Envoi introuvable.', 404);
    return t;
  }

  async function oublier(t) {
    supprimer.run(t.id);
    const temporaire = temporaireDe(t);
    if (temporaire) await fs.rm(temporaire, { force: true }).catch(() => {});
  }

  /** Le fichier complet rejoint sa destination ; droits revérifiés à ce moment-là. */
  async function finaliser(req, t) {
    const retirer = () => supprimer.run(t.id);
    if (t.type === 'transfert') return partages.recevoirFichierTransfert(t, temporaireDe(t), retirer);
    if (t.type === 'depot') return partages.recevoirDepot(req, t, temporaireDe(t), retirer);
    let d;
    try {
      d = await explorateur.ouvrirDossier(req.droits, t.racine, t.dossier);
    } catch (erreur) {
      await oublier(t);
      if (erreur instanceof ErreurChemin && erreur.statut === 404) {
        throw new ErreurChemin("Le dossier de destination n'existe plus.", 410);
      }
      throw erreur;
    }
    const temporaire = temporaireDe(t);
    const nom = await nomLibre(d.reel, t.nom);
    const reel = path.join(d.reel, nom);
    await deplacerSurDisque(temporaire, reel);
    if (t.modifie) await fs.utimes(reel, new Date(), new Date(t.modifie)).catch(() => {});

    const cheminDisque = joindre(d.cheminReel, nom);
    db.transaction(() => {
      supprimer.run(t.id);
      quotas.noter(req.utilisateur.id, d.racine.id, cheminDisque, t.taille);
    })();
    await index.indexer(d.racine, cheminDisque);
    activite.noter(req, 'envoi', { racine: d.racine.id, chemin: cheminDisque, detail: { taille: t.taille } });
    return { fini: true, racine: d.racine.id, chemin: joindre(d.chemin, nom), nom, recu: t.taille };
  }

  /** Nom d'un fichier envoyé, refusé s'il serait masqué dans l'explorateur. */
  function nomVisible(brut) {
    const nom = validerNomCreation(brut);
    if (!config.montrerCaches && nom.startsWith('.')) {
      throw new ErreurChemin(`« ${nom} » commence par un point : il serait masqué. Renommez-le avant de l'envoyer.`, 400);
    }
    return nom;
  }

  async function verifierPlace(dossier, taille) {
    const libre = await espaceLibre(dossier);
    if (libre !== null && taille > libre) {
      throw new ErreurChemin(`Pas assez de place sur le disque : ${tailleLisible(libre)} libres.`, 507);
    }
  }

  /** Destination d'un nouvel envoi, selon son type. */
  async function destination(req, taille, meta) {
    if (req.depot) {
      const p = req.depot.partage;
      const max = partages.tailleMaxDepot(p);
      if (max !== null && taille > max) throw new ErreurChemin(`Fichier trop volumineux : ${tailleLisible(max)} au plus.`, 413);
      const nom = nomVisible(meta.nom);
      if (enCoursVisiteur.get(p.id, req.depot.visiteur).n >= MAX_EN_COURS_VISITEUR) {
        throw new ErreurChemin('Trop d’envois en cours : laissez-les se terminer.', 429);
      }
      const { auteur, d } = await partages.destinationDepot(p);
      try {
        quotas.verifier(auteur.id, taille);
      } catch (erreur) {
        if (erreur instanceof ErreurChemin && erreur.statut === 413) {
          throw new ErreurChemin(`${auteur.nom} n'a plus assez de place pour recevoir ce fichier.`, 413);
        }
        throw erreur;
      }
      await verifierPlace(d.reel, taille);
      return {
        type: 'depot',
        utilisateur: auteur.id,
        racine: d.racine.id,
        dossier: d.cheminReel,
        nom,
        partage: p.id,
        visiteur: req.depot.visiteur,
        dossierTemporaire: dossierTemporaireRacine(d.racine),
      };
    }

    if (enCours.get(req.utilisateur.id).n >= MAX_EN_COURS) {
      throw new ErreurChemin('Trop d’envois en cours : laissez-les se terminer.', 429);
    }
    if (meta.transfert !== undefined) {
      const { partageId, dossierTemporaire } = partages.preparerEnvoiTransfert(req.utilisateur.id, Number(meta.transfert));
      const nom = validerNomCreation(meta.nom);
      quotas.verifier(req.utilisateur.id, taille);
      await fs.mkdir(dossierTemporaire, { recursive: true });
      await verifierPlace(dossierTemporaire, taille);
      return { type: 'transfert', utilisateur: req.utilisateur.id, racine: '', dossier: '', nom, partage: partageId, visiteur: null, dossierTemporaire };
    }

    const d = await explorateur.ouvrirDossier(req.droits, meta.racine, meta.dossier);
    const nom = nomVisible(meta.nom);
    quotas.verifier(req.utilisateur.id, taille);
    await verifierPlace(d.reel, taille);
    return {
      type: 'dossier',
      utilisateur: req.utilisateur.id,
      racine: d.racine.id,
      dossier: d.cheminReel,
      nom,
      partage: null,
      visiteur: null,
      dossierTemporaire: dossierTemporaireRacine(d.racine),
    };
  }

  /**
   * Crée un envoi. `meta` : décodé de Upload-Metadata ({ racine, dossier, nom,
   * modifie } vers un dossier, { transfert, nom, modifie } vers un transfert,
   * { nom, modifie } pour un dépôt). Un fichier vide est terminé tout de suite.
   */
  async function creer(req, taille, meta) {
    if (!Number.isSafeInteger(taille) || taille < 0) throw new ErreurChemin('Upload-Length invalide.', 400);
    if (config.envoi.tailleMax !== null && taille > config.envoi.tailleMax) {
      throw new ErreurChemin(`Fichier trop volumineux : ${tailleLisible(config.envoi.tailleMax)} au plus.`, 413);
    }
    const dest = await destination(req, taille, meta);
    const modifie = Number.parseInt(meta.modifie ?? '', 10);

    const id = jetonAleatoire(16);
    await fs.mkdir(dest.dossierTemporaire, { recursive: true });
    await fs.writeFile(path.join(dest.dossierTemporaire, `${id}.part`), '', { flag: 'wx' });
    const maintenant = Date.now();
    inserer.run({
      id,
      utilisateur: dest.utilisateur,
      racine: dest.racine,
      dossier: dest.dossier,
      nom: dest.nom,
      taille,
      modifie: Number.isSafeInteger(modifie) && modifie > 0 ? modifie : null,
      maintenant,
      type: dest.type,
      partage: dest.partage,
      visiteur: dest.visiteur,
    });
    if (taille === 0) return { id, ...(await finaliser(req, lire.get(id))) };
    return { id, fini: false };
  }

  function etat(req, id) {
    const t = envoiDe(req, id);
    return { recu: t.recu, taille: t.taille };
  }

  /** Ajoute un morceau. Une coupure garde ce qui est arrivé : le client reprend de là. */
  async function recevoir(req, id, offset, flux) {
    const t = envoiDe(req, id);
    if (verrous.has(t.id)) throw new ErreurChemin('Un morceau de cet envoi est déjà en cours de réception.', 423);
    if (offset !== t.recu) {
      const erreur = new ErreurChemin(`Offset ${offset} inattendu : ${t.recu} octets déjà reçus.`, 409);
      erreur.offset = t.recu;
      throw erreur;
    }
    const restant = t.taille - t.recu;
    const annonce = Number.parseInt(req.get('content-length') ?? '', 10);
    if (Number.isFinite(annonce) && annonce > restant) throw new ErreurChemin('Morceau plus grand que ce qui reste à envoyer.', 413);

    if (t.type !== 'transfert') racines.get(t.racine);
    const temporaire = temporaireDe(t);
    verrous.add(t.id);
    try {
      // Après un arrêt brutal, le fichier peut avoir plus d'octets que la base n'en compte.
      let surDisque;
      try {
        surDisque = (await fs.stat(temporaire)).size;
      } catch {
        await oublier(t);
        throw new ErreurChemin('Envoi introuvable.', 404);
      }
      if (surDisque !== t.recu) await fs.truncate(temporaire, t.recu);

      let compte = 0;
      let trop = false;
      const borne = new Transform({
        transform(morceau, _encodage, fin) {
          if (compte + morceau.length > restant) {
            trop = true;
            fin(new ErreurChemin('Plus de données que la taille annoncée.', 400));
            return;
          }
          compte += morceau.length;
          fin(null, morceau);
        },
      });
      const ecriture = fsSync.createWriteStream(temporaire, { flags: 'r+', start: t.recu });
      let coupure = null;
      try {
        await pipeline(flux, borne, ecriture);
      } catch (erreur) {
        coupure = erreur;
      }
      if (!ecriture.closed) await once(ecriture, 'close');

      // Ce qui compte, c'est ce qui est réellement sur le disque.
      let recu = Math.min((await fs.stat(temporaire)).size, t.taille);
      if (trop) {
        recu = t.recu;
        await fs.truncate(temporaire, recu);
      }
      majRecu.run(recu, Date.now(), t.id);
      if (coupure) {
        if (coupure instanceof ErreurChemin) throw coupure;
        log.debug(`envoi ${t.id} interrompu à ${recu}/${t.taille} : ${coupure.code ?? coupure.message}`);
        return { recu, fini: false, interrompu: true };
      }
      if (recu === t.taille) return finaliser(req, { ...t, recu });
      return { recu, fini: false };
    } finally {
      verrous.delete(t.id);
    }
  }

  async function abandonner(req, id) {
    const t = envoiDe(req, id);
    if (verrous.has(t.id)) throw new ErreurChemin('Un morceau de cet envoi est en cours de réception.', 423);
    await oublier(t);
  }

  /**
   * Ménage : envois sans nouvelles depuis 24 h, et fichiers .part orphelins
   * (base restaurée, arrêt brutal) dans les dossiers d'envoi des racines.
   */
  async function purger() {
    let n = 0;
    for (const t of abandonnes.all(Date.now() - ABANDON_MS)) {
      if (verrous.has(t.id)) continue;
      await oublier(t);
      n += 1;
    }
    const connus = new Set(tous.all().map((t) => `${t.racine}/${t.id}.part`));
    for (const racine of racines.disponibles()) {
      if (racine.lectureSeule) continue;
      const dossier = path.join(racine.reel, DOSSIER_ENVOIS);
      let noms;
      try {
        noms = await fs.readdir(dossier);
      } catch {
        continue;
      }
      for (const nom of noms) {
        if (connus.has(`${racine.id}/${nom}`)) continue;
        const absolu = path.join(dossier, nom);
        try {
          const stat = await fs.lstat(absolu);
          if (Date.now() - stat.mtimeMs > ABANDON_MS) {
            await fs.rm(absolu, { recursive: true, force: true });
            n += 1;
          }
        } catch {
          // Disparu entre-temps.
        }
      }
    }
    if (n > 0) log.info(`${n} envoi(s) abandonné(s) nettoyé(s)`);
    return n;
  }

  return { creer, etat, recevoir, abandonner, purger };
}
