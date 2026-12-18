// =============================================================================
// Refile : partages (lot 3).
//
//   - Lien : des fichiers et dossiers du serveur, sans copie. Il donne accès
//     en lecture aux seuls éléments listés et à leur contenu. Pour le créer,
//     l'auteur doit avoir « partager » sur tout le sous-arbre de chaque élément.
//   - Transfert : des fichiers envoyés (tus) ou copiés du serveur dans
//     /data/transferts/<id>/, effacés à l'expiration. Créé en brouillon dès
//     le premier envoi, il devient un lien quand l'auteur le finalise.
//   - Demande (File-moi) : un dossier où n'importe qui dépose des fichiers.
//
// Jeton public de 128 bits. La base garde son empreinte (recherche) et sa
// valeur chiffrée (l'auteur peut recopier le lien).
//
// Révocation automatique, vérifiée à chaque visite : auteur désactivé ou
// devenu invité, droit de partage (lien) ou d'écriture (demande) retiré.
// =============================================================================

import fs from 'node:fs/promises';
import path from 'node:path';

import { journal } from '../journal.js';
import { ErreurChemin, estInterne, joindre, nomDe, normaliserChemin, segmentsDe } from '../securite/chemins.js';
import { empreinte, jetonAleatoire, signature } from '../securite/jetons.js';
import { hacher } from '../securite/mots-de-passe.js';
import { deplacerSurDisque, espaceLibre, nomLibre, tailleLisible } from './disque.js';

const log = journal('partages');
const JETON = /^[A-Za-z0-9_-]{22}$/;
const JOUR = 86_400_000;
const PREFIXES = { lien: 'r', transfert: 't', demande: 'd' };
const MAX_ELEMENTS = 500;
const MAX_FICHIERS_TRANSFERT = 5000;
const MAX_EMAILS = 20;
const MAX_COMPTES = 50;
const EMAIL = /^[^\s@<>()[\],;:"\\]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}$/;
// eslint-disable-next-line no-control-regex -- on cherche justement les caractères de contrôle.
const CONTROLE = /[\u0000-\u001f\u007f]/g;
const BROUILLON_MS = 24 * 3600_000;
const CONSERVATION_MS = 90 * JOUR;
const VUE_MS = 6 * 3600_000;

/** Vrai si `c` est `chemin` ou se trouve dessous. */
function sousOuEgal(chemin, c) {
  return chemin === '/' || c === chemin || c.startsWith(`${chemin}/`);
}

/** Texte d'une ligne (titre) : sans caractère de contrôle, borné. */
function ligne(valeur, max) {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur !== 'string') throw new ErreurChemin('Texte invalide.', 400);
  const t = valeur.replace(CONTROLE, ' ').trim();
  if (t.length > max) throw new ErreurChemin(`Texte trop long : ${max} caractères au plus.`, 400);
  return t || null;
}

/** Texte libre (message) : retours à la ligne permis. */
function paragraphe(valeur, max) {
  if (valeur === undefined || valeur === null) return null;
  if (typeof valeur !== 'string') throw new ErreurChemin('Message invalide.', 400);
  // eslint-disable-next-line no-control-regex -- tous les caractères de contrôle sauf le retour à la ligne.
  const t = valeur.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
  if (t.length > max) throw new ErreurChemin(`Message trop long : ${max} caractères au plus.`, 400);
  return t || null;
}

function entierOuNull(valeur, min, max, nom) {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  if (!Number.isSafeInteger(valeur) || valeur < min || valeur > max) throw new ErreurChemin(`${nom} invalide.`, 400);
  return valeur;
}

export function lireEmails(brut) {
  if (brut === undefined || brut === null) return [];
  if (!Array.isArray(brut)) throw new ErreurChemin('Destinataires invalides.', 400);
  if (brut.length > MAX_EMAILS) throw new ErreurChemin(`${MAX_EMAILS} destinataires au plus.`, 400);
  const vus = new Set();
  for (const e of brut) {
    const email = typeof e === 'string' ? e.trim().toLowerCase() : '';
    if (!EMAIL.test(email) || email.length > 254) throw new ErreurChemin(`Adresse invalide : ${String(e).slice(0, 80)}`, 400);
    vus.add(email);
  }
  return [...vus];
}

/**
 * Droits d'un lien : lecture des éléments listés et de leur contenu, rien
 * d'autre. Même interface que droits.pour(), pour réutiliser l'explorateur
 * et le zip.
 */
export function droitsDeLien(elements) {
  const peutLire = (racineId, chemin) => elements.some((e) => e.racine === racineId && sousOuEgal(e.chemin, chemin));
  const effectifs = (racineId, chemin) => ({
    lire: peutLire(racineId, chemin),
    ecrire: false,
    supprimer: false,
    partager: false,
    herite: null,
  });
  return {
    admin: false,
    invite: true,
    effectifs,
    peutLire,
    visible: peutLire,
    passages: () => new Set(),
    enfantVisible: peutLire,
    sousArbre: (racineId, chemin, droit) => droit === 'lire' && peutLire(racineId, chemin),
  };
}

export function creerPartages({ db, config, racines, droits, explorateur, index, activite, quotas, chiffreur, courriel }) {
  const lire = db.prepare('SELECT * FROM partages WHERE id = ?');
  const parEmpreinte = db.prepare('SELECT * FROM partages WHERE jeton_empreinte = ?');
  const lireAuteur = db.prepare('SELECT id, identifiant, nom, email, role, actif FROM utilisateurs WHERE id = ?');
  const inserer = db.prepare(`
    INSERT INTO partages (type, jeton_empreinte, jeton_chiffre, auteur_id, titre, message, cree_le, expire_le,
      hash_mdp, max_telechargements, apercu, brouillon, depot_racine, depot_chemin, depot_taille_max)
    VALUES (@type, @empreinte, @chiffre, @auteur, @titre, @message, @cree, @expire,
      @hash, @max, @apercu, @brouillon, @depotRacine, @depotChemin, @depotTailleMax)
  `);
  const insererElement = db.prepare('INSERT INTO partage_elements (partage_id, ordre, racine, chemin) VALUES (?, ?, ?, ?)');
  const elementsDe = db.prepare('SELECT ordre, racine, chemin FROM partage_elements WHERE partage_id = ? ORDER BY ordre');
  const insererFichier = db.prepare('INSERT INTO transfert_fichiers (partage_id, nom, taille, modifie, ajoute_le) VALUES (?, ?, ?, ?, ?)');
  const fichiersDe = db.prepare('SELECT id, nom, taille, modifie FROM transfert_fichiers WHERE partage_id = ? ORDER BY id');
  const lireFichier = db.prepare('SELECT * FROM transfert_fichiers WHERE id = ? AND partage_id = ?');
  const supprimerFichier = db.prepare('DELETE FROM transfert_fichiers WHERE id = ?');
  const resumeFichiers = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(taille), 0) AS taille FROM transfert_fichiers WHERE partage_id = ?');
  const envoisEnCours = db.prepare('SELECT COUNT(*) AS n FROM televersements WHERE partage_id = ? AND type = ?');
  const oublierEnvois = db.prepare('DELETE FROM televersements WHERE partage_id = ? AND type = ?');
  const insererDestinataire = db.prepare('INSERT OR IGNORE INTO destinataires (partage_id, email) VALUES (?, ?)');
  const destinatairesDe = db.prepare('SELECT email, envoye_le, erreur FROM destinataires WHERE partage_id = ? ORDER BY rowid');
  const noterEnvoi = db.prepare('UPDATE destinataires SET envoye_le = ?, erreur = ? WHERE partage_id = ? AND email = ?');
  const insererCompte = db.prepare('INSERT OR IGNORE INTO partage_comptes (partage_id, sujet_type, sujet_id) VALUES (?, ?, ?)');
  const comptesDe = db.prepare(`
    SELECT c.sujet_type AS type, c.sujet_id AS id, COALESCE(u.nom, g.nom) AS nom
    FROM partage_comptes c
    LEFT JOIN utilisateurs u ON c.sujet_type = 'utilisateur' AND u.id = c.sujet_id
    LEFT JOIN groupes g ON c.sujet_type = 'groupe' AND g.id = c.sujet_id
    WHERE c.partage_id = ?
  `);
  const utilisateurExiste = db.prepare('SELECT id FROM utilisateurs WHERE id = ? AND actif = 1');
  const groupeExiste = db.prepare('SELECT id FROM groupes WHERE id = ?');
  const noterContact = db.prepare(`
    INSERT INTO contacts (utilisateur_id, email, dernier_usage) VALUES (?, ?, ?)
    ON CONFLICT (utilisateur_id, email) DO UPDATE SET dernier_usage = excluded.dernier_usage
  `);
  const mesPartages = db.prepare('SELECT * FROM partages WHERE auteur_id = ? AND brouillon = 0 ORDER BY cree_le DESC, id DESC LIMIT 200');
  const recus = db.prepare(`
    SELECT DISTINCT p.* FROM partages p JOIN partage_comptes c ON c.partage_id = p.id
    WHERE p.brouillon = 0 AND p.auteur_id <> @moi AND (
      (c.sujet_type = 'utilisateur' AND c.sujet_id = @moi)
      OR (c.sujet_type = 'groupe' AND c.sujet_id IN (SELECT groupe_id FROM membres WHERE utilisateur_id = @moi)))
    ORDER BY p.cree_le DESC LIMIT 200
  `);
  const revoquerLigne = db.prepare('UPDATE partages SET revoque_le = ?, motif = ? WHERE id = ? AND revoque_le IS NULL');
  const retablirLigne = db.prepare("UPDATE partages SET revoque_le = NULL, motif = NULL WHERE id = ? AND motif = 'auteur' AND purge_le IS NULL");
  const consommer = db.prepare(`
    UPDATE partages SET telechargements = telechargements + 1
    WHERE id = ? AND (max_telechargements IS NULL OR telechargements < max_telechargements)
  `);
  const compterVue = db.prepare('UPDATE partages SET vues = vues + 1 WHERE id = ?');
  const compterDepot = db.prepare('UPDATE partages SET depots = depots + 1 WHERE id = ?');
  const finaliserLigne = db.prepare(`
    UPDATE partages SET brouillon = 0, cree_le = @cree, expire_le = @expire, titre = @titre, message = @message,
      hash_mdp = @hash, max_telechargements = @max
    WHERE id = @id AND brouillon = 1
  `);
  const supprimerPartage = db.prepare('DELETE FROM partages WHERE id = ?');
  const aPurger = db.prepare(`
    SELECT id FROM partages WHERE type = 'transfert' AND brouillon = 0 AND purge_le IS NULL
      AND (revoque_le IS NOT NULL OR (expire_le IS NOT NULL AND expire_le <= ?))
  `);
  const marquerPurge = db.prepare('UPDATE partages SET purge_le = ? WHERE id = ?');
  const brouillonsVieux = db.prepare(`
    SELECT id FROM partages p WHERE brouillon = 1 AND cree_le < @limite
      AND NOT EXISTS (SELECT 1 FROM televersements t WHERE t.partage_id = p.id AND t.type = 'transfert' AND t.maj_le >= @limite)
  `);
  const supprimerVieux = db.prepare(`
    DELETE FROM partages WHERE brouillon = 0
      AND ((revoque_le IS NOT NULL AND revoque_le < @limite) OR (expire_le IS NOT NULL AND expire_le < @limite))
      AND (type <> 'transfert' OR purge_le IS NOT NULL)
  `);
  const tousIds = db.prepare('SELECT id FROM partages');
  const utilisateursActifs = db.prepare('SELECT id, identifiant, nom FROM utilisateurs WHERE actif = 1 AND id <> ? ORDER BY nom COLLATE NOCASE');
  const groupes = db.prepare(`
    SELECT g.id, g.nom, g.couleur, COUNT(m.utilisateur_id) AS membres
    FROM groupes g LEFT JOIN membres m ON m.groupe_id = g.id GROUP BY g.id ORDER BY g.nom COLLATE NOCASE
  `);
  const contactsDe = db.prepare('SELECT email, nom FROM contacts WHERE utilisateur_id = ? ORDER BY dernier_usage DESC LIMIT 12');

  /** Visites déjà comptées : « partage|visiteur » → instant. */
  const vues = new Map();

  const dossierTransfert = (id) => path.join(config.dossierTransferts, String(id));
  const fichierTransfert = (partageId, fichierId) => path.join(dossierTransfert(partageId), String(fichierId));

  function jetonDe(p) {
    return chiffreur.dechiffrer(p.jeton_chiffre);
  }

  function urlDe(p) {
    return `${config.urlPublique}/${PREFIXES[p.type]}/${jetonDe(p)}`;
  }

  function statut(p, maintenant = Date.now()) {
    if (p.brouillon) return 'brouillon';
    if (p.revoque_le) return 'revoque';
    if (p.expire_le !== null && p.expire_le <= maintenant) return 'expire';
    if (p.type !== 'demande' && p.max_telechargements !== null && p.telechargements >= p.max_telechargements) return 'epuise';
    return 'actif';
  }

  function nomElement(e) {
    if (e.chemin === '/') return racines.parId.get(e.racine)?.nom ?? e.racine;
    return nomDe(e.chemin);
  }

  /** Révocation automatique : renvoie le partage à jour. */
  function controler(p) {
    if (!p || p.revoque_le || p.brouillon) return p;
    const auteur = lireAuteur.get(p.auteur_id);
    let motif = null;
    if (!auteur || !auteur.actif) motif = 'auteur désactivé';
    else if (auteur.role === 'invite') motif = 'auteur devenu invité';
    else if (p.type !== 'transfert') {
      const d = droits.pour(auteur);
      // Une racine momentanément indisponible ne révoque rien.
      const disponible = (id) => Boolean(racines.parId.get(id)?.reel);
      if (p.type === 'lien') {
        for (const e of elementsDe.all(p.id)) {
          if (!disponible(e.racine) || estInterne(segmentsDe(e.chemin)[0])) continue;
          if (!d.sousArbre(e.racine, e.chemin, 'partager')) {
            motif = 'droit de partage retiré';
            break;
          }
        }
      } else if (disponible(p.depot_racine) && !estInterne(segmentsDe(p.depot_chemin)[0])) {
        if (!d.effectifs(p.depot_racine, p.depot_chemin).ecrire) motif = "droit d'écriture retiré";
      }
    }
    if (!motif) return p;
    revoquerLigne.run(Date.now(), motif, p.id);
    log.info(`partage ${p.id} révoqué automatiquement : ${motif}`);
    return lire.get(p.id);
  }

  /** Le partage d'un jeton public, contrôlé, ou null. */
  function parJeton(jeton) {
    if (typeof jeton !== 'string' || !JETON.test(jeton)) return null;
    const p = parEmpreinte.get(empreinte(jeton));
    if (!p || p.brouillon) return null;
    return controler(p);
  }

  /** Valeur du cookie qui prouve qu'on a saisi le mot de passe (change avec lui). */
  function preuveAcces(p) {
    return signature(config.sessionSecret, `acces|${p.id}|${p.hash_mdp}`);
  }

  // --- Options communes --------------------------------------------------------

  async function lireOptions(o, { type }) {
    const maintenant = Date.now();
    let expire = entierOuNull(o.expire, maintenant + 60_000, maintenant + 3650 * JOUR, "Date d'expiration");
    if (type === 'transfert') {
      const max = maintenant + config.partage.transfertJoursMax * JOUR;
      expire = Math.min(expire ?? maintenant + config.partage.transfertJours * JOUR, max);
    }
    let hash = null;
    if (o.motDePasse !== undefined && o.motDePasse !== null && o.motDePasse !== '') {
      if (typeof o.motDePasse !== 'string' || o.motDePasse.length < 4 || o.motDePasse.length > 256) {
        throw new ErreurChemin('Mot de passe : 4 caractères au moins.', 400);
      }
      hash = await hacher(o.motDePasse);
    }
    return {
      titre: ligne(o.titre, 200),
      message: paragraphe(o.message, 2000),
      expire,
      hash,
      max: type === 'demande' ? null : entierOuNull(o.max, 1, 100_000, 'Nombre de téléchargements'),
      apercu: o.apercu === undefined ? true : Boolean(o.apercu),
      emails: type === 'demande' ? [] : lireEmails(o.emails),
      comptes: lireComptes(o.pour),
    };
  }

  function lireComptes(brut) {
    if (brut === undefined || brut === null) return [];
    if (!Array.isArray(brut) || brut.length > MAX_COMPTES) throw new ErreurChemin('Destinataires invalides.', 400);
    return brut.map((c) => {
      if (!c || !['utilisateur', 'groupe'].includes(c.type) || !Number.isSafeInteger(c.id)) {
        throw new ErreurChemin('Destinataire invalide.', 400);
      }
      const existe = c.type === 'utilisateur' ? utilisateurExiste.get(c.id) : groupeExiste.get(c.id);
      if (!existe) throw new ErreurChemin('Destinataire introuvable.', 404);
      return { type: c.type, id: c.id };
    });
  }

  function exigerCreateur(req) {
    if (req.utilisateur.role === 'invite') throw new ErreurChemin('Un compte invité ne crée pas de partage.', 403);
  }

  function nouveauJeton() {
    const jeton = jetonAleatoire(16);
    return { empreinte: empreinte(jeton), chiffre: chiffreur.chiffrer(jeton) };
  }

  /** Destinataires, contacts et e-mails d'un partage prêt. */
  function enregistrerDestinataires(req, p, o) {
    const maintenant = Date.now();
    db.transaction(() => {
      for (const email of o.emails) {
        insererDestinataire.run(p.id, email);
        noterContact.run(req.utilisateur.id, email, maintenant);
      }
      for (const c of o.comptes) {
        if (c.type === 'utilisateur' && c.id === req.utilisateur.id) continue;
        insererCompte.run(p.id, c.type, c.id);
      }
    })();
    if (o.emails.length > 0 && courriel.actif) {
      // En tâche de fond : un serveur SMTP lent ne bloque pas la réponse.
      envoyerCourriels(req.utilisateur, lire.get(p.id), o.emails).catch((erreur) => log.erreur('e-mails', erreur));
    }
  }

  async function envoyerCourriels(auteur, p, emails) {
    const url = urlDe(p);
    const date = p.expire_le
      ? new Date(p.expire_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: process.env.TZ || 'Europe/Paris' })
      : null;
    const lignes = [`${auteur.nom} vous refile « ${p.titre} » depuis ${config.nomServeur}.`, ''];
    if (p.message) lignes.push(p.message, '');
    lignes.push(`Pour l'ouvrir : ${url}`);
    if (date) lignes.push(`Le lien expire le ${date}.`);
    if (p.hash_mdp) lignes.push(`Il est protégé par un mot de passe : demandez-le à ${auteur.nom}.`);
    lignes.push('', '-- ', `Refile, partage de fichiers auto-hébergé sur ${config.nomServeur}.`);
    const auteurComplet = lireAuteur.get(auteur.id);
    for (const email of emails) {
      const erreur = await courriel.envoyer({
        a: email,
        sujet: `${auteur.nom} vous refile « ${p.titre} »`,
        texte: lignes.join('\n'),
        repondreA: auteurComplet?.email,
      });
      noterEnvoi.run(erreur ? null : Date.now(), erreur, p.id, email);
    }
  }

  // --- Vues de l'auteur ----------------------------------------------------------

  function pourAuteur(p) {
    const s = statut(p);
    const base = {
      id: p.id,
      type: p.type,
      titre: p.titre,
      message: p.message,
      url: urlDe(p),
      cree: p.cree_le,
      expire: p.expire_le,
      statut: s,
      motif: p.motif,
      revoque: p.revoque_le ?? null,
      protege: Boolean(p.hash_mdp),
      max: p.max_telechargements,
      telechargements: p.telechargements,
      vues: p.vues,
      apercu: Boolean(p.apercu),
      emails: destinatairesDe.all(p.id).map((d) => ({ email: d.email, envoye: d.envoye_le, erreur: d.erreur })),
      comptes: comptesDe.all(p.id),
    };
    if (p.type === 'lien') {
      base.elements = elementsDe.all(p.id).map((e) => ({ racine: e.racine, chemin: e.chemin, nom: nomElement(e) }));
    } else if (p.type === 'transfert') {
      const r = resumeFichiers.get(p.id);
      base.fichiers = { nombre: r.n, taille: r.taille, purges: Boolean(p.purge_le) };
    } else {
      base.destination = {
        racine: p.depot_racine,
        chemin: p.depot_chemin,
        nom: nomElement({ racine: p.depot_racine, chemin: p.depot_chemin }),
      };
      base.tailleMax = p.depot_taille_max;
      base.depots = p.depots;
    }
    return base;
  }

  function lister(req) {
    return mesPartages.all(req.utilisateur.id).map((p) => pourAuteur(controler(p)));
  }

  function partagesRecus(req) {
    const liste = [];
    for (const brut of recus.all({ moi: req.utilisateur.id })) {
      const p = controler(brut);
      if (statut(p) !== 'actif') continue;
      const auteur = lireAuteur.get(p.auteur_id);
      liste.push({
        id: p.id,
        type: p.type,
        titre: p.titre,
        message: p.message,
        url: urlDe(p),
        cree: p.cree_le,
        expire: p.expire_le,
        protege: Boolean(p.hash_mdp),
        auteur: auteur?.nom ?? '',
        nombre: p.type === 'lien' ? elementsDe.all(p.id).length : resumeFichiers.get(p.id).n,
      });
    }
    return liste;
  }

  function personnes(req) {
    return {
      utilisateurs: utilisateursActifs.all(req.utilisateur.id),
      groupes: groupes.all().map((g) => ({ id: g.id, nom: g.nom, couleur: g.couleur, membres: g.membres })),
      contacts: contactsDe.all(req.utilisateur.id),
      courriel: courriel.actif,
    };
  }

  function partageDe(req, id) {
    const p = Number.isSafeInteger(id) ? lire.get(id) : undefined;
    if (!p || p.brouillon || (p.auteur_id !== req.utilisateur.id && req.utilisateur.role !== 'admin')) {
      throw new ErreurChemin('Partage introuvable.', 404);
    }
    return p;
  }

  async function revoquer(req, id) {
    const p = partageDe(req, id);
    revoquerLigne.run(Date.now(), 'auteur', p.id);
    activite.noter(req, 'revocation', { partageId: p.id });
    if (p.type === 'transfert') await purgerTransfert(p.id);
    return pourAuteur(lire.get(p.id));
  }

  /** « Annuler » juste après une révocation (sauf transfert déjà effacé). */
  function retablir(req, id) {
    const p = partageDe(req, id);
    if (p.type === 'transfert') throw new ErreurChemin('Les fichiers de ce transfert sont déjà effacés.', 409);
    if (retablirLigne.run(p.id).changes === 0) throw new ErreurChemin('Ce partage ne peut pas être rétabli.', 409);
    return pourAuteur(controler(lire.get(p.id)));
  }

  // --- Liens -------------------------------------------------------------------

  async function creerLien(req, corps) {
    exigerCreateur(req);
    const bruts = corps?.elements;
    if (!Array.isArray(bruts) || bruts.length === 0) throw new ErreurChemin('Aucun élément à partager.', 400);
    if (bruts.length > MAX_ELEMENTS) throw new ErreurChemin(`Au plus ${MAX_ELEMENTS} éléments.`, 400);
    const elements = [];
    const vus = new Set();
    for (const e of bruts) {
      if (!e || typeof e.racine !== 'string' || typeof e.chemin !== 'string') throw new ErreurChemin('Élément invalide.', 400);
      const o = await explorateur.ouvrir(req.droits, e.racine, e.chemin);
      for (const c of new Set([o.chemin, o.cheminReel])) {
        if (!req.droits.sousArbre(o.racine.id, c, 'partager')) {
          throw new ErreurChemin(`Vous ne pouvez pas partager « ${o.chemin === '/' ? o.racine.nom : nomDe(o.chemin)} ».`, 403);
        }
      }
      const cle = `${o.racine.id}\u0000${o.cheminReel}`;
      if (vus.has(cle)) continue;
      vus.add(cle);
      elements.push({ racine: o.racine.id, chemin: o.cheminReel, nom: o.chemin === '/' ? o.racine.nom : nomDe(o.chemin) });
    }
    const o = await lireOptions(corps, { type: 'lien' });
    const titre = o.titre ?? (elements.length === 1 ? elements[0].nom : `${elements.length} éléments`);
    const jeton = nouveauJeton();
    const id = db.transaction(() => {
      const r = inserer.run({
        type: 'lien',
        empreinte: jeton.empreinte,
        chiffre: jeton.chiffre,
        auteur: req.utilisateur.id,
        titre,
        message: o.message,
        cree: Date.now(),
        expire: o.expire,
        hash: o.hash,
        max: o.max,
        apercu: o.apercu ? 1 : 0,
        brouillon: 0,
        depotRacine: null,
        depotChemin: null,
        depotTailleMax: null,
      });
      elements.forEach((e, i) => insererElement.run(r.lastInsertRowid, i, e.racine, e.chemin));
      return Number(r.lastInsertRowid);
    })();
    const p = lire.get(id);
    enregistrerDestinataires(req, p, o);
    activite.noter(req, 'partage', {
      partageId: id,
      racine: elements[0].racine,
      chemin: elements[0].chemin,
      detail: { elements: elements.length, protege: Boolean(o.hash), expire: o.expire },
    });
    return pourAuteur(p);
  }

  // --- Transferts --------------------------------------------------------------

  /** Brouillon de transfert de l'utilisateur, ou 404. */
  function brouillonDe(utilisateurId, id) {
    const p = Number.isSafeInteger(id) ? lire.get(id) : undefined;
    if (!p || p.type !== 'transfert' || !p.brouillon || p.auteur_id !== utilisateurId) {
      throw new ErreurChemin('Transfert introuvable ou déjà parti.', 404);
    }
    return p;
  }

  async function creerTransfert(req) {
    exigerCreateur(req);
    const jeton = nouveauJeton();
    const r = inserer.run({
      type: 'transfert',
      empreinte: jeton.empreinte,
      chiffre: jeton.chiffre,
      auteur: req.utilisateur.id,
      titre: null,
      message: null,
      cree: Date.now(),
      expire: null,
      hash: null,
      max: null,
      apercu: 1,
      brouillon: 1,
      depotRacine: null,
      depotChemin: null,
      depotTailleMax: null,
    });
    const id = Number(r.lastInsertRowid);
    await fs.mkdir(dossierTransfert(id), { recursive: true });
    return { id, fichiers: [] };
  }

  /** Fichiers d'un brouillon (pour la reprise après rechargement). */
  function brouillon(req, id) {
    const p = brouillonDe(req.utilisateur.id, id);
    return { id: p.id, fichiers: fichiersDe.all(p.id) };
  }

  /** Copie des fichiers du serveur (comptoir) dans le transfert. */
  async function ajouterElements(req, id, bruts) {
    const p = brouillonDe(req.utilisateur.id, id);
    if (!Array.isArray(bruts) || bruts.length === 0) throw new ErreurChemin('Aucun élément.', 400);
    if (bruts.length > MAX_ELEMENTS) throw new ErreurChemin(`Au plus ${MAX_ELEMENTS} éléments.`, 400);
    const fichiers = [];
    const ajouter = (f) => {
      fichiers.push(f);
      if (fichiers.length > MAX_FICHIERS_TRANSFERT) throw new ErreurChemin(`Un transfert contient ${MAX_FICHIERS_TRANSFERT} fichiers au plus.`, 400);
    };
    for (const e of bruts) {
      if (!e || typeof e.racine !== 'string' || typeof e.chemin !== 'string') throw new ErreurChemin('Élément invalide.', 400);
      const o = await explorateur.ouvrir(req.droits, e.racine, e.chemin);
      const nom = o.chemin === '/' ? o.racine.nom : nomDe(o.chemin);
      if (o.stat.isDirectory()) {
        await explorateur.parcourir(req.droits, o.racine, o.chemin, o.reel, nom, async (f) => {
          if (!f.dossier) ajouter({ reel: f.reel, nom: f.relatif, taille: f.taille, modifie: f.modifie });
        });
      } else {
        ajouter({ reel: o.reel, nom, taille: o.stat.size, modifie: Math.round(o.stat.mtimeMs) });
      }
    }
    const total = fichiers.reduce((s, f) => s + f.taille, 0);
    quotas.verifier(req.utilisateur.id, total);
    const libre = await espaceLibre(config.dossierTransferts);
    if (libre !== null && total > libre) throw new ErreurChemin(`Pas assez de place : ${tailleLisible(libre)} libres.`, 507);
    await fs.mkdir(dossierTransfert(p.id), { recursive: true });
    for (const f of fichiers) {
      const fid = Number(insererFichier.run(p.id, f.nom, f.taille, f.modifie, Date.now()).lastInsertRowid);
      try {
        await fs.copyFile(f.reel, fichierTransfert(p.id, fid), fs.constants.COPYFILE_EXCL);
      } catch (erreur) {
        supprimerFichier.run(fid);
        await fs.rm(fichierTransfert(p.id, fid), { force: true });
        if (erreur.code === 'ENOENT') continue;
        throw erreur;
      }
    }
    return { id: p.id, fichiers: fichiersDe.all(p.id) };
  }

  async function retirerFichier(req, id, fichierId) {
    const p = brouillonDe(req.utilisateur.id, id);
    const f = Number.isSafeInteger(fichierId) ? lireFichier.get(fichierId, p.id) : undefined;
    if (!f) throw new ErreurChemin('Fichier introuvable.', 404);
    supprimerFichier.run(f.id);
    await fs.rm(fichierTransfert(p.id, f.id), { force: true });
    return { id: p.id, fichiers: fichiersDe.all(p.id) };
  }

  async function abandonnerTransfert(req, id) {
    const p = brouillonDe(req.utilisateur.id, id);
    db.transaction(() => {
      oublierEnvois.run(p.id, 'transfert');
      supprimerPartage.run(p.id);
    })();
    await fs.rm(dossierTransfert(p.id), { recursive: true, force: true }).catch(() => {});
  }

  async function finaliserTransfert(req, id, corps) {
    const p = brouillonDe(req.utilisateur.id, id);
    if (envoisEnCours.get(p.id, 'transfert').n > 0) {
      throw new ErreurChemin("Des fichiers sont encore en cours d'envoi.", 409);
    }
    const fichiers = fichiersDe.all(p.id);
    if (fichiers.length === 0) throw new ErreurChemin('Ajoutez au moins un fichier.', 400);
    const o = await lireOptions(corps ?? {}, { type: 'transfert' });
    const titre = o.titre ?? (fichiers.length === 1 ? fichiers[0].nom.split('/').at(-1) : `${fichiers.length} fichiers`);
    const maintenant = Date.now();
    const r = finaliserLigne.run({ id: p.id, cree: maintenant, expire: o.expire, titre, message: o.message, hash: o.hash, max: o.max });
    if (r.changes === 0) throw new ErreurChemin('Transfert déjà parti.', 409);
    const fini = lire.get(p.id);
    enregistrerDestinataires(req, fini, o);
    activite.noter(req, 'transfert', {
      partageId: p.id,
      detail: { fichiers: fichiers.length, taille: fichiers.reduce((s, f) => s + f.taille, 0), emails: o.emails.length },
    });
    return pourAuteur(fini);
  }

  /** Envoi tus vers un transfert : vérifications à la création. */
  function preparerEnvoiTransfert(utilisateurId, id) {
    const p = brouillonDe(utilisateurId, id);
    return { partageId: p.id, dossierTemporaire: dossierTransfert(p.id) };
  }

  /** Fin d'un envoi tus vers un transfert. `retirer` oublie l'envoi, dans la même transaction. */
  async function recevoirFichierTransfert(t, temporaire, retirer) {
    const p = lire.get(t.partage_id);
    if (!p || !p.brouillon) {
      retirer();
      await fs.rm(temporaire, { force: true });
      throw new ErreurChemin("Ce transfert n'existe plus ou est déjà parti.", 410);
    }
    const fid = db.transaction(() => {
      retirer();
      return Number(insererFichier.run(p.id, t.nom, t.taille, t.modifie, Date.now()).lastInsertRowid);
    })();
    try {
      await deplacerSurDisque(temporaire, fichierTransfert(p.id, fid));
    } catch (erreur) {
      supprimerFichier.run(fid);
      throw erreur;
    }
    return { fini: true, transfert: p.id, fichier: fid, nom: t.nom, recu: t.taille };
  }

  async function purgerTransfert(id) {
    await fs.rm(dossierTransfert(id), { recursive: true, force: true });
    marquerPurge.run(Date.now(), id);
  }

  // --- Demandes (File-moi) -------------------------------------------------------

  async function creerDemande(req, corps) {
    exigerCreateur(req);
    if (!corps || typeof corps.racine !== 'string') throw new ErreurChemin('Dossier de destination manquant.', 400);
    const d = await explorateur.ouvrirDossier(req.droits, corps.racine, normaliserChemin(corps.chemin));
    const o = await lireOptions(corps, { type: 'demande' });
    if (!o.titre) throw new ErreurChemin('Dites ce que vous demandez.', 400);
    const tailleMax = entierOuNull(corps.tailleMax, 1, Number.MAX_SAFE_INTEGER, 'Taille maximale');
    const jeton = nouveauJeton();
    const r = inserer.run({
      type: 'demande',
      empreinte: jeton.empreinte,
      chiffre: jeton.chiffre,
      auteur: req.utilisateur.id,
      titre: o.titre,
      message: o.message,
      cree: Date.now(),
      expire: o.expire,
      hash: o.hash,
      max: null,
      apercu: 0,
      brouillon: 0,
      depotRacine: d.racine.id,
      depotChemin: d.cheminReel,
      depotTailleMax: tailleMax,
    });
    const id = Number(r.lastInsertRowid);
    activite.noter(req, 'demande', { partageId: id, racine: d.racine.id, chemin: d.cheminReel });
    return pourAuteur(lire.get(id));
  }

  /** Taille maximale d'un fichier déposé, ou null. */
  function tailleMaxDepot(p) {
    const limites = [p.depot_taille_max, config.envoi.tailleMax].filter((v) => v !== null);
    return limites.length > 0 ? Math.min(...limites) : null;
  }

  /** Dossier de destination d'un dépôt, ouvert avec les droits de l'auteur. */
  async function destinationDepot(p) {
    const auteur = lireAuteur.get(p.auteur_id);
    try {
      return { auteur, d: await explorateur.ouvrirDossier(droits.pour(auteur), p.depot_racine, p.depot_chemin) };
    } catch (erreur) {
      if (erreur instanceof ErreurChemin) throw new ErreurChemin("Le dossier de destination n'est plus disponible.", 410);
      throw erreur;
    }
  }

  /** Fin d'un dépôt : le fichier rejoint le dossier de la demande, sans rien écraser. */
  async function recevoirDepot(req, t, temporaire, retirer) {
    const p = controler(lire.get(t.partage_id));
    if (!p || statut(p) !== 'actif') {
      retirer();
      await fs.rm(temporaire, { force: true });
      throw new ErreurChemin('Cette demande est close.', 410);
    }
    let dest;
    try {
      dest = await destinationDepot(p);
    } catch (erreur) {
      retirer();
      await fs.rm(temporaire, { force: true });
      throw erreur;
    }
    const { auteur, d } = dest;
    const nom = await nomLibre(d.reel, t.nom);
    const reel = path.join(d.reel, nom);
    await deplacerSurDisque(temporaire, reel);
    if (t.modifie) await fs.utimes(reel, new Date(), new Date(t.modifie)).catch(() => {});
    const cheminDisque = joindre(d.cheminReel, nom);
    db.transaction(() => {
      retirer();
      quotas.noter(auteur.id, d.racine.id, cheminDisque, t.taille);
      compterDepot.run(p.id);
    })();
    await index.indexer(d.racine, cheminDisque);
    activite.noter(req, 'depot', {
      partageId: p.id,
      racine: d.racine.id,
      chemin: cheminDisque,
      utilisateurId: req.utilisateur?.id ?? null,
      detail: { taille: t.taille },
    });
    return { fini: true, nom, recu: t.taille };
  }

  // --- Accès public --------------------------------------------------------------

  /** Compte une visite (une par visiteur et par tranche de 6 h). */
  function noterVue(p, visiteur) {
    const maintenant = Date.now();
    const cle = `${p.id}|${visiteur}`;
    const deja = vues.get(cle);
    if (deja && maintenant - deja < VUE_MS) return;
    vues.set(cle, maintenant);
    if (vues.size > 20_000) {
      for (const [c, quand] of vues) if (maintenant - quand >= VUE_MS) vues.delete(c);
    }
    compterVue.run(p.id);
  }

  /** Un téléchargement de plus, ou 410 si le maximum est atteint. */
  function consommerTelechargement(p) {
    if (consommer.run(p.id).changes === 0) throw new ErreurChemin('Ce lien a atteint son nombre maximum de téléchargements.', 410);
  }

  /** Ce que la page publique montre. `acces` : mot de passe saisi (ou inutile). */
  async function decrirePublic(p, acces) {
    const s = statut(p);
    const auteur = lireAuteur.get(p.auteur_id);
    const base = {
      type: p.type,
      titre: p.titre,
      auteur: auteur?.nom ?? '',
      cree: p.cree_le,
      expire: p.expire_le,
      statut: s,
      protege: Boolean(p.hash_mdp),
      verrouille: Boolean(p.hash_mdp) && !acces,
      serveur: config.nomServeur,
    };
    if (s !== 'actif' || base.verrouille) return base;
    base.message = p.message;
    if (p.type === 'lien') {
      const d = droitsDeLien(elementsDe.all(p.id));
      base.apercu = Boolean(p.apercu);
      base.telechargements = p.telechargements;
      base.max = p.max_telechargements;
      base.elements = [];
      for (const e of elementsDe.all(p.id)) {
        try {
          const o = await explorateur.ouvrir(d, e.racine, e.chemin);
          const dossier = o.stat.isDirectory();
          base.elements.push({
            n: e.ordre,
            nom: nomElement(e),
            dossier,
            taille: dossier ? null : o.stat.size,
            modifie: Math.round(o.stat.mtimeMs),
          });
        } catch (erreur) {
          if (!(erreur instanceof ErreurChemin)) throw erreur;
          base.elements.push({ n: e.ordre, nom: nomElement(e), absent: true });
        }
      }
    } else if (p.type === 'transfert') {
      base.apercu = true;
      base.telechargements = p.telechargements;
      base.max = p.max_telechargements;
      base.fichiers = fichiersDe.all(p.id);
    } else {
      base.tailleMax = tailleMaxDepot(p);
      base.morceau = config.envoi.morceauOctets;
    }
    return base;
  }

  /** Élément `n` d'un lien, et le chemin `sous` à l'intérieur : ouvert avec les droits du lien. */
  async function ouvrirDansLien(p, n, sous) {
    const elements = elementsDe.all(p.id);
    const e = elements.find((x) => x.ordre === n);
    if (!e) throw new ErreurChemin('Introuvable.', 404);
    const relatif = normaliserChemin(sous);
    const chemin = relatif === '/' ? e.chemin : e.chemin === '/' ? relatif : `${e.chemin}${relatif}`;
    const d = droitsDeLien([e]);
    return { o: await explorateur.ouvrir(d, e.racine, chemin), d, e, relatif };
  }

  function fichierDeTransfert(p, fichierId) {
    const f = Number.isSafeInteger(fichierId) ? lireFichier.get(fichierId, p.id) : undefined;
    if (!f || p.purge_le) throw new ErreurChemin('Introuvable.', 404);
    return { ...f, reel: fichierTransfert(p.id, f.id) };
  }

  // --- Ménage ----------------------------------------------------------------------

  async function purger() {
    const maintenant = Date.now();
    let n = 0;
    for (const { id } of aPurger.all(maintenant)) {
      await purgerTransfert(id);
      n += 1;
    }
    for (const { id } of brouillonsVieux.all({ limite: maintenant - BROUILLON_MS })) {
      db.transaction(() => {
        oublierEnvois.run(id, 'transfert');
        supprimerPartage.run(id);
      })();
      await fs.rm(dossierTransfert(id), { recursive: true, force: true }).catch(() => {});
      n += 1;
    }
    n += supprimerVieux.run({ limite: maintenant - CONSERVATION_MS }).changes;
    // Dossiers de transfert sans partage (base restaurée, arrêt brutal).
    const connus = new Set(tousIds.all().map((p) => String(p.id)));
    let noms = [];
    try {
      noms = await fs.readdir(config.dossierTransferts);
    } catch {
      // Pas encore de transfert.
    }
    for (const nom of noms) {
      if (connus.has(nom)) continue;
      const absolu = path.join(config.dossierTransferts, nom);
      try {
        const stat = await fs.lstat(absolu);
        if (maintenant - stat.mtimeMs > BROUILLON_MS) {
          await fs.rm(absolu, { recursive: true, force: true });
          n += 1;
        }
      } catch {
        // Disparu entre-temps.
      }
    }
    if (n > 0) log.info(`${n} partage(s) ou transfert(s) nettoyé(s)`);
    return n;
  }

  return {
    statut,
    controler,
    parJeton,
    preuveAcces,
    urlDe,
    lister,
    partagesRecus,
    personnes,
    revoquer,
    retablir,
    creerLien,
    creerTransfert,
    brouillon,
    ajouterElements,
    retirerFichier,
    abandonnerTransfert,
    finaliserTransfert,
    preparerEnvoiTransfert,
    recevoirFichierTransfert,
    creerDemande,
    tailleMaxDepot,
    destinationDepot,
    recevoirDepot,
    noterVue,
    consommerTelechargement,
    decrirePublic,
    ouvrirDansLien,
    fichierDeTransfert,
    purger,
  };
}
