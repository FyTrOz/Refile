// =============================================================================
// Refile : quotas d'envoi.
//
// Le quota borne ce qu'un compte ajoute sur le serveur : fichiers envoyés et
// copies, encore présents (corbeille comprise), fichiers de ses transferts
// pas encore effacés, plus les envois en cours.
//   - quota_octets du compte s'il est défini (réglé par l'administration) ;
//   - sinon REFILE_QUOTA_DEFAUT_GO pour les comptes non administrateurs ;
//   - sinon illimité.
// =============================================================================

import { ErreurChemin, estInterne, segmentsDe } from '../securite/chemins.js';
import { tailleLisible } from './disque.js';

export function creerQuotas({ db, config }) {
  const compte = db.prepare('SELECT role, quota_octets FROM utilisateurs WHERE id = ?');
  const ajoutes = db.prepare('SELECT COALESCE(SUM(taille), 0) AS n FROM envois WHERE utilisateur_id = ?');
  const enCours = db.prepare('SELECT COALESCE(SUM(taille), 0) AS n FROM televersements WHERE utilisateur_id = ?');
  const transferts = db.prepare(`
    SELECT COALESCE(SUM(f.taille), 0) AS n FROM transfert_fichiers f JOIN partages p ON p.id = f.partage_id
    WHERE p.auteur_id = ? AND p.purge_le IS NULL
  `);
  const inserer = db.prepare('INSERT INTO envois (utilisateur_id, racine, chemin, taille, quand) VALUES (?, ?, ?, ?, ?)');
  const lignesDe = db.prepare('SELECT id, chemin FROM envois WHERE racine = ?');
  const indexe = db.prepare('SELECT 1 FROM index_fichiers WHERE racine = ? AND chemin = ?');
  const retirerLigne = db.prepare('DELETE FROM envois WHERE id = ?');

  /** Limite du compte en octets, ou null (illimité). */
  function limite(utilisateurId) {
    const u = compte.get(utilisateurId);
    if (!u) return 0;
    if (u.quota_octets !== null) return u.quota_octets;
    return u.role === 'admin' ? null : config.quotaDefaut;
  }

  function etat(utilisateurId) {
    return {
      limite: limite(utilisateurId),
      utilise: ajoutes.get(utilisateurId).n + transferts.get(utilisateurId).n + enCours.get(utilisateurId).n,
    };
  }

  /** Refuse (413) si `octets` de plus dépasseraient le quota. */
  function verifier(utilisateurId, octets) {
    const { limite: max, utilise } = etat(utilisateurId);
    if (max === null || utilise + octets <= max) return;
    const reste = Math.max(0, max - utilise);
    throw new ErreurChemin(
      `Quota dépassé : il vous reste ${tailleLisible(reste)} sur ${tailleLisible(max)}, il en faudrait ${tailleLisible(octets)}.`,
      413,
    );
  }

  function noter(utilisateurId, racineId, chemin, taille) {
    inserer.run(utilisateurId, racineId, chemin, taille, Date.now());
  }

  /**
   * Après un parcours complet : oublie ce qui a disparu du disque (supprimé
   * hors de Refile). Les éléments à la corbeille ne sont pas indexés : gardés.
   */
  const reconcilier = db.transaction((racineIds) => {
    for (const racineId of racineIds) {
      for (const ligne of lignesDe.all(racineId)) {
        if (estInterne(segmentsDe(ligne.chemin)[0])) continue;
        if (!indexe.get(racineId, ligne.chemin)) retirerLigne.run(ligne.id);
      }
    }
  });

  return { limite, etat, verifier, noter, reconcilier };
}
