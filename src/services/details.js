// =============================================================================
// Refile : détails d'un fichier ou d'un dossier (panneau latéral et fiche).
//
//   - l'élément : taille, dates, contenu d'un dossier (d'après l'index) ;
//   - le média : durée, définition, pistes (ffprobe) ou dimensions d'une image ;
//   - les droits : les siens pour tous ; qui y a accès et par quelle règle pour
//     l'administration ;
//   - les consultations : noms et dates pour l'administration, simples
//     totaux pour les autres comptes ;
//   - les partages qui donnent accès à l'élément (les siens, ou tous pour
//     l'administration) ;
//   - l'historique complet des actions, dans la fiche détaillée.
// =============================================================================

import sharp from 'sharp';

import { aMiniature, categorie, typeEnLigne } from '../commun/types.js';
import { nomDe, segmentsDe } from '../securite/chemins.js';

const CONSULTER = ['consultation', 'telechargement'];
const PUBLIC = ['acces-public', 'telechargement-public'];
const ACTIONS_FICHIERS = [
  ...CONSULTER, 'envoi', 'creation', 'modification', 'renommage', 'deplacement', 'copie', 'corbeille', 'restauration', 'suppression', 'droits', 'partage',
];

/** Chemins parents d'un chemin, lui compris : /a/b → [/a/b, /a, /]. */
function ascendants(chemin) {
  const s = segmentsDe(chemin);
  const liste = [];
  for (let i = s.length; i > 0; i -= 1) liste.push(`/${s.slice(0, i).join('/')}`);
  liste.push('/');
  return liste;
}

/** Bornes d'un sous-arbre pour une comparaison de chaînes : '/a/' ≤ c < '/a0'. */
function bornes(chemin) {
  const base = chemin === '/' ? '' : chemin;
  return [`${base}/`, `${base}0`];
}

function lireDetail(brut) {
  if (!brut) return null;
  try {
    return JSON.parse(brut);
  } catch {
    return null;
  }
}

export function creerDetails({ db, droits, explorateur, medias, partages, administration, index }) {
  const comptesActifs = db.prepare('SELECT id, nom, identifiant, role FROM utilisateurs WHERE actif = 1');

  // Condition de chemin : l'élément seul (fichier) ou tout son sous-arbre (dossier).
  const DANS = {
    seul: 'j.chemin = @chemin',
    arbre: '(j.chemin = @chemin OR (j.chemin >= @bas AND j.chemin < @haut))',
    racine: '1 = 1',
  };
  const requetes = new Map();
  function requete(cle, sql) {
    if (!requetes.has(cle)) requetes.set(cle, db.prepare(sql));
    return requetes.get(cle);
  }

  function portee(chemin, dossier) {
    if (!dossier) return 'seul';
    return chemin === '/' ? 'racine' : 'arbre';
  }

  function parametres(racineId, chemin) {
    const [bas, haut] = bornes(chemin);
    return { racine: racineId, chemin, bas, haut };
  }

  /** Consultations par compte (les plus récentes d'abord). */
  function consultations(racineId, chemin, dossier, { limite, depuis = 0 }) {
    const p = portee(chemin, dossier);
    return requete(
      `consult-${p}`,
      `SELECT j.utilisateur_id AS id, u.nom, u.identifiant, MAX(j.quand) AS dernier, j.chemin,
              COUNT(*) AS fois, SUM(j.action = 'telechargement') AS telechargements
       FROM journal j LEFT JOIN utilisateurs u ON u.id = j.utilisateur_id
       WHERE j.racine = @racine AND ${DANS[p]} AND j.action IN (${CONSULTER.map((a) => `'${a}'`).join(',')})
         AND j.utilisateur_id IS NOT NULL AND j.quand >= @depuis
       GROUP BY j.utilisateur_id ORDER BY dernier DESC LIMIT @limite`,
    )
      .all({ ...parametres(racineId, chemin), limite, depuis })
      .map((l) => ({
        compte: { id: l.id, nom: l.nom ?? 'Compte supprimé', identifiant: l.identifiant ?? null },
        dernier: l.dernier,
        fois: l.fois,
        telechargements: l.telechargements,
        chemin: l.chemin !== chemin ? l.chemin : null,
      }));
  }

  /** Totaux de consultation (sans noms). */
  function totaux(racineId, chemin, dossier, utilisateurId) {
    const p = portee(chemin, dossier);
    const t = requete(
      `totaux-${p}`,
      `SELECT COUNT(*) AS fois, COUNT(DISTINCT j.utilisateur_id) AS personnes, MAX(j.quand) AS dernier,
              MAX(CASE WHEN j.utilisateur_id = @moi THEN j.quand END) AS moi
       FROM journal j
       WHERE j.racine = @racine AND ${DANS[p]} AND j.action IN (${CONSULTER.map((a) => `'${a}'`).join(',')})`,
    ).get({ ...parametres(racineId, chemin), moi: utilisateurId });
    return { fois: t.fois, personnes: t.personnes, dernier: t.dernier, moi: t.moi };
  }

  /** Partages qui contiennent l'élément, un de ses parents ou (dossier) un de ses descendants. */
  function partagesSur(racineId, chemin, dossier) {
    const [bas, haut] = bornes(chemin);
    const lignes = requete(
      'partages',
      `SELECT p.*, u.nom AS auteur_nom, MIN(pe.chemin) AS via FROM partages p
       JOIN partage_elements pe ON pe.partage_id = p.id
       JOIN utilisateurs u ON u.id = p.auteur_id
       WHERE pe.racine = @racine
         AND (pe.chemin IN (SELECT value FROM json_each(@parents))
              OR (@dossier = 1 AND pe.chemin >= @bas AND pe.chemin < @haut))
       GROUP BY p.id
       UNION ALL
       SELECT p.*, u.nom AS auteur_nom, p.depot_chemin AS via FROM partages p
       JOIN utilisateurs u ON u.id = p.auteur_id
       WHERE p.type = 'demande' AND p.depot_racine = @racine AND p.depot_chemin = @chemin
       ORDER BY cree_le DESC LIMIT 60`,
    ).all({ racine: racineId, chemin, parents: JSON.stringify(ascendants(chemin)), dossier: dossier ? 1 : 0, bas, haut });
    return lignes.filter((p) => !p.brouillon);
  }

  function decrirePartage(p, moi, chemin) {
    const s = partages.statut(p);
    return {
      id: p.id,
      type: p.type,
      titre: p.titre,
      auteur: { id: p.auteur_id, nom: p.auteur_nom },
      cree: p.cree_le,
      expire: p.expire_le,
      statut: s,
      vues: p.vues,
      telechargements: p.telechargements,
      max: p.max_telechargements,
      depots: p.depots,
      protege: Boolean(p.hash_mdp),
      // Partagé par un dossier parent, ou partage d'un élément du dossier.
      via: p.via === chemin ? null : p.via,
      url: p.auteur_id === moi && s === 'actif' ? partages.urlDe(p) : null,
    };
  }

  /** Visites par les liens publics qui donnent accès à l'élément. */
  function visitesPubliques(ids) {
    if (ids.length === 0) return { fois: 0, dernier: null };
    return requete(
      'publiques',
      `SELECT COUNT(*) AS fois, MAX(quand) AS dernier FROM journal
       WHERE partage_id IN (SELECT value FROM json_each(@ids)) AND action IN (${PUBLIC.map((a) => `'${a}'`).join(',')})`,
    ).get({ ids: JSON.stringify(ids) });
  }

  function historique(racineId, chemin, dossier, { limite, utilisateurId = null }) {
    const p = portee(chemin, dossier);
    return requete(
      `histo-${p}-${utilisateurId === null ? 'tous' : 'moi'}`,
      `SELECT j.id, j.quand, j.action, j.chemin, j.detail, j.utilisateur_id, u.nom FROM journal j
       LEFT JOIN utilisateurs u ON u.id = j.utilisateur_id
       WHERE j.racine = @racine AND ${DANS[p]} AND j.action IN (${ACTIONS_FICHIERS.map((a) => `'${a}'`).join(',')})
       ${utilisateurId === null ? '' : 'AND j.utilisateur_id = @moi'}
       ORDER BY j.quand DESC LIMIT @limite`,
    )
      .all({ ...parametres(racineId, chemin), limite, moi: utilisateurId })
      .map((l) => ({
        id: l.id,
        quand: l.quand,
        action: l.action,
        chemin: l.chemin !== chemin ? l.chemin : null,
        compte: l.utilisateur_id ? { id: l.utilisateur_id, nom: l.nom ?? 'Compte supprimé' } : null,
        detail: lireDetail(l.detail),
      }));
  }

  /** Comptes qui peuvent lire l'élément, avec leurs droits et la règle qui les donne. */
  function acces(racineId, chemin) {
    const liste = [];
    for (const u of comptesActifs.all()) {
      const e = droits.pour(u).effectifs(racineId, chemin);
      if (!e.lire) continue;
      liste.push({
        compte: { id: u.id, nom: u.nom, identifiant: u.identifiant, role: u.role },
        lire: e.lire,
        ecrire: e.ecrire,
        supprimer: e.supprimer,
        partager: e.partager,
        herite: e.herite,
      });
    }
    const poids = (a) => (a.compte.role === 'admin' ? 0 : 1) * 10 - (a.ecrire + a.supprimer + a.partager);
    return liste.sort((a, b) => poids(a) - poids(b) || a.compte.nom.localeCompare(b.compte.nom, 'fr'));
  }

  /** Contenu d'un dossier d'après l'index de recherche (fichiers, sous-dossiers, taille). */
  const contenuIndex = db.prepare(`
    SELECT SUM(dossier = 0) AS fichiers, SUM(dossier = 1) AS dossiers, SUM(CASE WHEN dossier = 0 THEN taille ELSE 0 END) AS taille
    FROM index_fichiers WHERE racine = @racine AND chemin >= @bas AND chemin < @haut
  `);

  async function media(o, nom) {
    const cat = categorie(nom);
    if ((cat === 'video' || cat === 'audio') && medias.disponible) {
      try {
        return { type: cat, ...(await medias.analyser(o.reel, o.stat)) };
      } catch {
        return null;
      }
    }
    if (cat === 'image' && aMiniature(nom)) {
      try {
        const m = await sharp(o.reel, { failOn: 'none', limitInputPixels: 120_000_000 }).metadata();
        // Orientation EXIF 5 à 8 : l'image s'affiche tournée d'un quart de tour.
        const tourne = (m.orientation ?? 1) >= 5;
        return {
          type: 'image',
          largeur: (tourne ? m.height : m.width) ?? null,
          hauteur: (tourne ? m.width : m.height) ?? null,
          format: m.format ?? null,
          espace: m.space ?? null,
          pages: m.pages ?? null,
          transparence: Boolean(m.hasAlpha),
        };
      } catch {
        return null;
      }
    }
    return null;
  }

  /**
   * Détails d'un élément pour la requête. `complet` : fiche détaillée
   * (historique et listes plus longues).
   */
  async function decrire(req, racineId, cheminBrut, { complet = false } = {}) {
    const o = await explorateur.ouvrir(req.droits, racineId, cheminBrut, { exiger: 'visible' });
    const admin = req.droits.admin;
    const moi = req.utilisateur.id;
    const dossier = o.stat.isDirectory();
    const lisible = o.droits.lire;
    const nom = o.chemin === '/' ? o.racine.nom : nomDe(o.chemin);
    const cree = Math.round(o.stat.birthtimeMs);

    const resultat = {
      element: {
        racine: { id: o.racine.id, nom: o.racine.nom, lectureSeule: o.racine.lectureSeule },
        chemin: o.chemin,
        nom,
        dossier,
        taille: dossier ? null : o.stat.size,
        modifie: Math.round(o.stat.mtimeMs),
        cree: cree > 0 ? cree : null,
        categorie: dossier ? 'dossier' : categorie(nom),
        type: dossier ? null : typeEnLigne(nom),
        lien: o.cheminReel !== o.chemin,
      },
      admin,
      droits: { ...o.droits, traverse: !lisible },
      contenu: null,
      media: null,
      acces: null,
      regles: null,
      consultations: null,
      totaux: null,
      partages: [],
      publiques: null,
      historique: null,
    };

    if (dossier && lisible) {
      const [bas, haut] = bornes(o.chemin);
      // Totaux exacts seulement si rien n'est caché plus bas.
      const complets = admin || req.droits.sousArbre(o.racine.id, o.chemin, 'lire');
      const c = complets ? contenuIndex.get({ racine: o.racine.id, bas, haut }) : null;
      let enfants = null;
      try {
        enfants = (await explorateur.lister(req.droits, o.racine.id, o.chemin)).elements.length;
      } catch {
        // Illisible par le système.
      }
      resultat.contenu = {
        enfants,
        fichiers: c?.fichiers ?? null,
        dossiers: c?.dossiers ?? null,
        taille: c?.taille ?? null,
        indexe: index.etat.dernier,
      };
    } else if (!dossier) {
      resultat.media = await media(o, nom);
    }

    if (lisible) {
      const liste = partagesSur(o.racine.id, o.chemin, dossier).filter((p) => admin || p.auteur_id === moi);
      resultat.partages = liste.slice(0, complet ? 60 : 6).map((p) => decrirePartage(p, moi, o.chemin));
      resultat.partagesTotal = liste.length;
      resultat.publiques = visitesPubliques(liste.map((p) => p.id));
      resultat.totaux = totaux(o.racine.id, o.chemin, dossier, moi);
    }

    if (admin) {
      resultat.acces = acces(o.racine.id, o.chemin);
      try {
        resultat.regles = administration.reglesSur(o.racine.id, o.chemin).regles;
      } catch {
        resultat.regles = [];
      }
      resultat.consultations = consultations(o.racine.id, o.chemin, dossier, { limite: complet ? 50 : 6 });
    }

    if (complet && lisible) {
      resultat.historique = historique(o.racine.id, o.chemin, dossier, { limite: 80, utilisateurId: admin ? null : moi });
    }

    return resultat;
  }

  return { decrire };
}
