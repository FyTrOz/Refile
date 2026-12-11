// =============================================================================
// Refile : journal d'activité (qui a consulté, téléchargé ou partagé quoi).
// Consultable par l'administration (lot 4). Purgé au-delà d'un an.
// =============================================================================

const CONSERVATION_MS = 365 * 86_400_000;

export function creerActivite({ db }) {
  const inserer = db.prepare(`
    INSERT INTO journal (quand, utilisateur_id, ip, action, racine, chemin, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const purger = db.prepare('DELETE FROM journal WHERE quand < ?');
  let derniereePurge = 0;

  function noter(req, action, { racine = null, chemin = null, detail = null, utilisateurId } = {}) {
    const maintenant = Date.now();
    inserer.run(
      maintenant,
      utilisateurId ?? req?.utilisateur?.id ?? null,
      req?.ip ?? null,
      action,
      racine,
      chemin,
      detail === null ? null : JSON.stringify(detail),
    );
    if (maintenant - derniereePurge > 86_400_000) {
      derniereePurge = maintenant;
      purger.run(maintenant - CONSERVATION_MS);
    }
  }

  return { noter };
}
