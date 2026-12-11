// =============================================================================
// Refile : mon compte (mot de passe, double authentification TOTP).
// =============================================================================

import { Router } from 'express';

import { hacher, validerMotDePasse, verifier } from '../securite/mots-de-passe.js';
import { exigerConnexion } from '../securite/session.js';
import { nouveauSecret, uriTotp, verifierCode } from '../securite/totp.js';
import { profil } from './auth.js';

export function routesCompte(ctx) {
  const { db, sessions, activite, chiffreur, quotas } = ctx;
  const routes = Router();
  routes.use(exigerConnexion);

  const lireComplet = db.prepare('SELECT * FROM utilisateurs WHERE id = ?');
  const changerMdp = db.prepare('UPDATE utilisateurs SET hash_mdp = ?, mdp_provisoire = 0 WHERE id = ?');
  const preparerTotp = db.prepare('UPDATE utilisateurs SET totp_secret_chiffre = ?, totp_actif = 0 WHERE id = ?');
  const activerTotp = db.prepare('UPDATE utilisateurs SET totp_actif = 1, totp_dernier_pas = ? WHERE id = ?');
  const retirerTotp = db.prepare(
    'UPDATE utilisateurs SET totp_secret_chiffre = NULL, totp_actif = 0, totp_dernier_pas = NULL WHERE id = ?',
  );

  routes.get('/quota', (req, res) => {
    res.json({ quota: quotas.etat(req.utilisateur.id) });
  });

  routes.post('/mot-de-passe', async (req, res) => {
    const { actuel, nouveau } = req.body ?? {};
    const moi = lireComplet.get(req.utilisateur.id);
    if (!(await verifier(moi.hash_mdp, actuel))) {
      return res.status(400).json({ erreur: 'Mot de passe actuel incorrect.', champ: 'actuel' });
    }
    const probleme = validerMotDePasse(nouveau);
    if (probleme) return res.status(400).json({ erreur: probleme, champ: 'nouveau' });
    changerMdp.run(await hacher(nouveau), moi.id);
    sessions.fermerAutres(req);
    activite.noter(req, 'mot_de_passe_change');
    return res.json({ ok: true });
  });

  /** Étape 1 : un nouveau secret, pas encore actif tant qu'un code n'a pas été validé. */
  routes.post('/totp/preparer', (req, res) => {
    const moi = lireComplet.get(req.utilisateur.id);
    if (moi.totp_actif) return res.status(409).json({ erreur: 'La double authentification est déjà active.' });
    const secret = nouveauSecret();
    preparerTotp.run(chiffreur.chiffrer(secret), moi.id);
    res.json({ secret, uri: uriTotp(secret, moi.identifiant) });
  });

  /** Étape 2 : un premier code valide active la double authentification. */
  routes.post('/totp/activer', async (req, res) => {
    const moi = lireComplet.get(req.utilisateur.id);
    if (moi.totp_actif) return res.status(409).json({ erreur: 'La double authentification est déjà active.' });
    if (!moi.totp_secret_chiffre) return res.status(400).json({ erreur: 'Commencez par afficher le QR code.' });
    const pas = await verifierCode(chiffreur.dechiffrer(moi.totp_secret_chiffre), req.body?.code);
    if (pas === null) return res.status(400).json({ erreur: 'Code incorrect. Vérifiez l’heure de votre téléphone.', champ: 'code' });
    activerTotp.run(pas, moi.id);
    sessions.fermerAutres(req);
    activite.noter(req, 'totp_active');
    res.json({ utilisateur: profil({ ...moi, totp_actif: 1 }) });
  });

  routes.post('/totp/desactiver', async (req, res) => {
    const moi = lireComplet.get(req.utilisateur.id);
    if (!(await verifier(moi.hash_mdp, req.body?.mot_de_passe))) {
      return res.status(400).json({ erreur: 'Mot de passe incorrect.', champ: 'mot_de_passe' });
    }
    retirerTotp.run(moi.id);
    activite.noter(req, 'totp_desactive');
    res.json({ utilisateur: profil({ ...moi, totp_actif: 0 }) });
  });

  return routes;
}
