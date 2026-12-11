// =============================================================================
// Refile : moteur de droits.
//
//   - Admin : tous les droits.
//   - Sinon, la règle la plus proche du chemin l'emporte (chemin le plus long) ;
//     au même niveau, la règle de l'utilisateur prime sur celles de ses
//     groupes, et les règles de plusieurs groupes s'additionnent (OU).
//   - Écrire, supprimer et partager impliquent lire.
//   - Une racine en lecture seule plafonne écrire et supprimer, admin compris.
//   - Un invité ne partage jamais publiquement.
//   - Traversée : un dossier sans « lire » reste visible (noms seulement) s'il
//     mène à un sous-dossier autorisé.
// =============================================================================

import { estInterne, segmentsDe } from '../securite/chemins.js';

const AUCUN = Object.freeze({ lire: false, ecrire: false, supprimer: false, partager: false, herite: null });

/** Préfixes d'un chemin, du plus profond au plus court : /a/b, /a, /. */
function prefixes(chemin) {
  const segments = segmentsDe(chemin);
  const liste = [];
  for (let i = segments.length; i > 0; i -= 1) liste.push(`/${segments.slice(0, i).join('/')}`);
  liste.push('/');
  return liste;
}

/** Vrai si `descendant` est strictement sous `chemin`. */
function estSous(chemin, descendant) {
  if (chemin === '/') return descendant !== '/';
  return descendant.startsWith(`${chemin}/`);
}

function normaliser(regle) {
  const lire = Boolean(regle.lire || regle.ecrire || regle.supprimer || regle.partager);
  return { lire, ecrire: Boolean(regle.ecrire), supprimer: Boolean(regle.supprimer), partager: Boolean(regle.partager) };
}

export function creerDroits({ db, racines }) {
  const reglesDe = db.prepare(`
    SELECT racine, chemin, sujet_type, lire, ecrire, supprimer, partager FROM droits
    WHERE (sujet_type = 'utilisateur' AND sujet_id = ?)
       OR (sujet_type = 'groupe' AND sujet_id IN (SELECT groupe_id FROM membres WHERE utilisateur_id = ?))
  `);

  /** Calcul des droits d'un utilisateur, avec ses règles chargées une fois (une requête = un appel). */
  function pour(utilisateur) {
    const admin = utilisateur.role === 'admin';
    const invite = utilisateur.role === 'invite';

    // racine → chemin → { utilisateur: règle | null, groupes: [règles] }
    const parRacine = new Map();
    if (!admin) {
      for (const regle of reglesDe.all(utilisateur.id, utilisateur.id)) {
        // Règles d'un élément à la corbeille : en attente d'une restauration, sans effet.
        if (estInterne(segmentsDe(regle.chemin)[0])) continue;
        if (!parRacine.has(regle.racine)) parRacine.set(regle.racine, new Map());
        const niveaux = parRacine.get(regle.racine);
        if (!niveaux.has(regle.chemin)) niveaux.set(regle.chemin, { utilisateur: null, groupes: [] });
        const niveau = niveaux.get(regle.chemin);
        if (regle.sujet_type === 'utilisateur') niveau.utilisateur = normaliser(regle);
        else niveau.groupes.push(normaliser(regle));
      }
    }

    const memo = new Map();
    let ancres = null;

    function plafonner(racineId, droits) {
      let racine;
      try {
        racine = racines.get(racineId);
      } catch {
        return AUCUN;
      }
      const resultat = { ...droits };
      if (racine.lectureSeule) {
        resultat.ecrire = false;
        resultat.supprimer = false;
      }
      if (invite) resultat.partager = false;
      return resultat;
    }

    /** Droits effectifs sur un chemin, avec le chemin de la règle appliquée (`herite`). */
    function effectifs(racineId, chemin) {
      const cle = `${racineId}\u0000${chemin}`;
      if (memo.has(cle)) return memo.get(cle);
      let resultat = AUCUN;
      if (admin) {
        resultat = plafonner(racineId, { lire: true, ecrire: true, supprimer: true, partager: true, herite: null });
      } else {
        const niveaux = parRacine.get(racineId);
        if (niveaux) {
          for (const prefixe of prefixes(chemin)) {
            const niveau = niveaux.get(prefixe);
            if (!niveau) continue;
            let droits;
            if (niveau.utilisateur) {
              droits = niveau.utilisateur;
            } else {
              droits = niveau.groupes.reduce(
                (acc, g) => ({
                  lire: acc.lire || g.lire,
                  ecrire: acc.ecrire || g.ecrire,
                  supprimer: acc.supprimer || g.supprimer,
                  partager: acc.partager || g.partager,
                }),
                { lire: false, ecrire: false, supprimer: false, partager: false },
              );
            }
            resultat = plafonner(racineId, { ...droits, herite: prefixe });
            break;
          }
        }
      }
      memo.set(cle, resultat);
      return resultat;
    }

    /** Chemins des règles qui donnent effectivement « lire » (points d'arrivée de la traversée). */
    function ancresLecture() {
      if (ancres) return ancres;
      ancres = new Map();
      for (const [racineId, niveaux] of parRacine) {
        const liste = [...niveaux.keys()].filter((chemin) => effectifs(racineId, chemin).lire);
        if (liste.length > 0) ancres.set(racineId, liste);
      }
      return ancres;
    }

    function peutLire(racineId, chemin) {
      return effectifs(racineId, chemin).lire;
    }

    /** Le dossier peut être affiché : lisible, ou sur le chemin d'un sous-dossier lisible. */
    function visible(racineId, chemin) {
      if (peutLire(racineId, chemin)) return true;
      if (admin) return false;
      return (ancresLecture().get(racineId) ?? []).some((ancre) => estSous(chemin, ancre));
    }

    /**
     * Pour un dossier non lisible mais traversable : les noms des sous-dossiers
     * qui mènent à un dossier autorisé.
     */
    function passages(racineId, chemin) {
      const noms = new Set();
      const profondeur = segmentsDe(chemin).length;
      for (const ancre of ancresLecture().get(racineId) ?? []) {
        if (estSous(chemin, ancre)) noms.add(segmentsDe(ancre)[profondeur]);
      }
      return noms;
    }

    /** Un enfant d'un dossier lisible peut être masqué par une règle plus profonde. */
    function enfantVisible(racineId, cheminEnfant) {
      if (admin) return true;
      const niveaux = parRacine.get(racineId);
      // Aucune règle à ce niveau ni dessous : l'enfant hérite du parent.
      const regleDessous = niveaux && [...niveaux.keys()].some((c) => c === cheminEnfant || estSous(cheminEnfant, c));
      if (!regleDessous) return peutLire(racineId, cheminEnfant);
      return visible(racineId, cheminEnfant);
    }

    /**
     * Le droit vaut sur le chemin ET sur tout son contenu : aucune règle plus
     * profonde ne le retire. Exigé pour retirer un dossier de sa place
     * (corbeille, déplacement), qui emporte tout ce qu'il contient.
     */
    function sousArbre(racineId, chemin, droit) {
      if (!effectifs(racineId, chemin)[droit]) return false;
      const niveaux = parRacine.get(racineId);
      if (admin || !niveaux) return true;
      for (const c of niveaux.keys()) {
        if (estSous(chemin, c) && !effectifs(racineId, c)[droit]) return false;
      }
      return true;
    }

    return { admin, invite, effectifs, peutLire, visible, passages, enfantVisible, sousArbre };
  }

  return { pour };
}
