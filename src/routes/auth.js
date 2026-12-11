// =============================================================================
// Refile : session, connexion, déconnexion, installation (premier compte admin).
// =============================================================================

import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';

import { egaux } from '../securite/jetons.js';
import { hacher, validerMotDePasse, verifier } from '../securite/mots-de-passe.js';
import { adresseLocale } from '../securite/reseau.js';
import { verifierCode } from '../securite/totp.js';

const IDENTIFIANT = /^[\p{L}\p{N}._@-]{2,64}$/u;

function limiteur(limit, minutes) {
  return rateLimit({
    windowMs: minutes * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { erreur: 'Trop de requêtes. Patientez quelques minutes avant de réessayer.' },
  });
}

/** Ce que le client sait de l'utilisateur connecté. */
export function profil(utilisateur) {
  return {
    id: utilisateur.id,
    identifiant: utilisateur.identifiant,
    nom: utilisateur.nom,
    email: utilisateur.email ?? null,
    role: utilisateur.role,
    totp: Boolean(utilisateur.totp_actif),
    mdpProvisoire: Boolean(utilisateur.mdp_provisoire),
  };
}

export function routesAuth(ctx) {
  const { db, config, sessions, activite, chiffreur } = ctx;
  const routes = Router();

  const compterUtilisateurs = db.prepare('SELECT COUNT(*) AS n FROM utilisateurs');
  const parIdentifiant = db.prepare('SELECT * FROM utilisateurs WHERE identifiant = ?');
  const lireTentative = db.prepare('SELECT * FROM tentatives WHERE cle = ?');
  const ecrireTentative = db.prepare(`
    INSERT INTO tentatives (cle, echecs, premiere, bloque_jusqua) VALUES (?, ?, ?, ?)
    ON CONFLICT (cle) DO UPDATE SET echecs = excluded.echecs, premiere = excluded.premiere, bloque_jusqua = excluded.bloque_jusqua
  `);
  const effacerTentative = db.prepare('DELETE FROM tentatives WHERE cle = ?');
  const noterConnexion = db.prepare('UPDATE utilisateurs SET derniere_connexion = ? WHERE id = ?');
  const noterPasTotp = db.prepare('UPDATE utilisateurs SET totp_dernier_pas = ? WHERE id = ?');
  const creerAdmin = db.prepare(`
    INSERT INTO utilisateurs (identifiant, nom, email, hash_mdp, role, cree_le) VALUES (?, ?, ?, ?, 'admin', ?)
  `);

  const blocageMs = config.connexion.blocageMinutes * 60_000;

  function installationRequise() {
    return compterUtilisateurs.get().n === 0;
  }

  /** Minutes restantes de blocage pour un identifiant, ou 0. */
  function blocage(cle) {
    const t = lireTentative.get(cle);
    if (!t?.bloque_jusqua || t.bloque_jusqua <= Date.now()) return 0;
    return Math.ceil((t.bloque_jusqua - Date.now()) / 60_000);
  }

  function noterEchec(cle) {
    const maintenant = Date.now();
    const t = lireTentative.get(cle);
    const fenetreEchue = !t || maintenant - t.premiere > blocageMs;
    const echecs = fenetreEchue ? 1 : t.echecs + 1;
    const premiere = fenetreEchue ? maintenant : t.premiere;
    const bloque = echecs >= config.connexion.essais ? maintenant + blocageMs : null;
    ecrireTentative.run(cle, echecs, premiere, bloque);
  }

  function etatSession(req) {
    return {
      utilisateur: req.utilisateur ? profil(req.utilisateur) : null,
      csrf: sessions.jetonCsrf(req),
      installation: req.utilisateur ? false : installationRequise(),
      installationLocale: adresseLocale(req.ip),
      serveur: config.nomServeur,
      version: config.version,
      ...(req.utilisateur
        ? {
            envoi: { morceau: config.envoi.morceauOctets, tailleMax: config.envoi.tailleMax },
            quota: ctx.quotas.etat(req.utilisateur.id),
            medias: ctx.medias.disponible,
          }
        : {}),
    };
  }

  routes.get('/session', (req, res) => {
    sessions.assurerVisiteur(req, res);
    res.json(etatSession(req));
  });

  routes.post('/connexion', limiteur(30, 15), async (req, res) => {
    const { identifiant, mot_de_passe: mdp, code, rester } = req.body ?? {};
    if (typeof identifiant !== 'string' || typeof mdp !== 'string' || identifiant.length > 64 || mdp.length > 256) {
      return res.status(400).json({ erreur: 'Identifiant et mot de passe requis.' });
    }
    const cle = `id:${identifiant.trim().toLowerCase()}`;
    const minutes = blocage(cle);
    if (minutes > 0) {
      return res.status(429).json({ erreur: `Trop d'essais. Réessayez dans ${minutes} min.`, bloque: minutes });
    }

    const utilisateur = parIdentifiant.get(identifiant.trim());
    const valide = await verifier(utilisateur?.hash_mdp, mdp);
    if (!valide || !utilisateur.actif) {
      noterEchec(cle);
      activite.noter(req, 'connexion_refusee', { detail: { identifiant: identifiant.slice(0, 64) } });
      const restant = blocage(cle);
      return res.status(401).json({
        erreur: restant > 0 ? `Trop d'essais. Réessayez dans ${restant} min.` : 'Identifiant ou mot de passe incorrect.',
        ...(restant > 0 ? { bloque: restant } : {}),
      });
    }

    if (utilisateur.totp_actif) {
      if (code === undefined || code === null || code === '') {
        return res.status(401).json({ erreur: 'Saisissez le code de votre application d’authentification.', totp: true });
      }
      let secret;
      try {
        secret = chiffreur.dechiffrer(utilisateur.totp_secret_chiffre);
      } catch {
        secret = null;
      }
      const pas = secret ? await verifierCode(secret, code, utilisateur.totp_dernier_pas) : null;
      if (pas === null) {
        noterEchec(cle);
        activite.noter(req, 'connexion_refusee', { utilisateurId: utilisateur.id, detail: { totp: true } });
        const restant = blocage(cle);
        return res.status(401).json({
          erreur: restant > 0 ? `Trop d'essais. Réessayez dans ${restant} min.` : 'Code incorrect ou déjà utilisé.',
          totp: true,
          ...(restant > 0 ? { bloque: restant } : {}),
        });
      }
      noterPasTotp.run(pas, utilisateur.id);
    }

    effacerTentative.run(cle);
    noterConnexion.run(Date.now(), utilisateur.id);
    sessions.ouvrir(req, res, utilisateur.id, rester !== false);
    req.utilisateur = utilisateur;
    activite.noter(req, 'connexion');
    return res.json(etatSession(req));
  });

  routes.post('/deconnexion', (req, res) => {
    if (req.utilisateur) activite.noter(req, 'deconnexion');
    sessions.fermer(req, res);
    sessions.assurerVisiteur(req, res);
    res.json(etatSession(req));
  });

  routes.post('/installation', limiteur(10, 15), async (req, res) => {
    if (!installationRequise()) return res.status(409).json({ erreur: 'Refile est déjà installé.' });
    const { identifiant, nom, email, mot_de_passe: mdp, code } = req.body ?? {};

    const autorise =
      adresseLocale(req.ip) || (typeof code === 'string' && code !== '' && egaux(code.trim().toUpperCase(), ctx.codeInstallation));
    if (!autorise) {
      return res.status(403).json({
        erreur: 'Hors du réseau local, saisissez le code d’installation affiché dans les journaux du conteneur.',
        code: true,
      });
    }
    if (typeof identifiant !== 'string' || !IDENTIFIANT.test(identifiant.trim())) {
      return res.status(400).json({ erreur: 'Identifiant : 2 à 64 lettres, chiffres, points, tirets ou @.', champ: 'identifiant' });
    }
    const nomPropre = typeof nom === 'string' && nom.trim() ? nom.trim().slice(0, 80) : identifiant.trim();
    const emailPropre = typeof email === 'string' && email.trim() ? email.trim().slice(0, 200) : null;
    if (emailPropre && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPropre)) {
      return res.status(400).json({ erreur: 'Adresse e-mail invalide.', champ: 'email' });
    }
    const probleme = validerMotDePasse(mdp);
    if (probleme) return res.status(400).json({ erreur: probleme, champ: 'mot_de_passe' });

    const hash = await hacher(mdp);
    // Deux installations simultanées : seule la première passe.
    const creer = db.transaction(() => {
      if (!installationRequise()) return null;
      return creerAdmin.run(identifiant.trim(), nomPropre, emailPropre, hash, Date.now()).lastInsertRowid;
    });
    const id = creer();
    if (id === null) return res.status(409).json({ erreur: 'Refile est déjà installé.' });

    const utilisateur = parIdentifiant.get(identifiant.trim());
    sessions.ouvrir(req, res, Number(id), true);
    req.utilisateur = utilisateur;
    activite.noter(req, 'installation');
    return res.status(201).json(etatSession(req));
  });

  return routes;
}
