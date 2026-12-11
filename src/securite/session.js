// =============================================================================
// Refile : sessions par cookie et protection CSRF.
//
// Session : cookie « refile_session » HttpOnly, SameSite=Lax, Secure en HTTPS,
// contenant un jeton aléatoire de 256 bits. La base n'en garde que
// l'empreinte SHA-256 : une copie de la base ne permet pas d'usurper une session.
//
// CSRF : jeton de synchronisation = HMAC(SESSION_SECRET, jeton de session).
// Avant connexion, il est lié à un cookie « refile_visiteur ». Toute requête
// qui modifie quelque chose doit le renvoyer (en-tête X-CSRF-Token, ou champ
// _csrf d'un formulaire), et les requêtes venues d'un autre site
// (Sec-Fetch-Site: cross-site) sont refusées.
// =============================================================================

import { egaux, empreinte, jetonAleatoire, signature } from './jetons.js';

export const COOKIE_SESSION = 'refile_session';
export const COOKIE_VISITEUR = 'refile_visiteur';
const METHODES_SURES = new Set(['GET', 'HEAD', 'OPTIONS']);
const DUREE_SESSION_COURTE_MS = 12 * 3600_000;

export function lireCookies(req) {
  const cookies = {};
  for (const morceau of (req.headers.cookie ?? '').split(';')) {
    const i = morceau.indexOf('=');
    if (i < 0) continue;
    const nom = morceau.slice(0, i).trim();
    try {
      cookies[nom] = decodeURIComponent(morceau.slice(i + 1).trim());
    } catch {
      // Cookie mal formé : ignoré.
    }
  }
  return cookies;
}

export function creerSessions({ db, config }) {
  const inserer = db.prepare(`
    INSERT INTO sessions (id_hash, utilisateur_id, cree_le, expire_le, persistante, ip, agent)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const lire = db.prepare(`
    SELECT u.id, u.identifiant, u.nom, u.email, u.role, u.totp_actif, u.quota_octets, u.mdp_provisoire, s.expire_le
    FROM sessions s JOIN utilisateurs u ON u.id = s.utilisateur_id
    WHERE s.id_hash = ? AND s.expire_le > ? AND u.actif = 1
  `);
  const supprimer = db.prepare('DELETE FROM sessions WHERE id_hash = ?');
  const supprimerAutres = db.prepare('DELETE FROM sessions WHERE utilisateur_id = ? AND id_hash <> ?');
  const purger = db.prepare('DELETE FROM sessions WHERE expire_le <= ?');

  function poserCookie(res, nom, valeur, maxAgeSec) {
    const attributs = [`${nom}=${encodeURIComponent(valeur)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
    if (maxAgeSec !== undefined) attributs.push(`Max-Age=${maxAgeSec}`);
    if (config.cookiesSecure) attributs.push('Secure');
    res.append('Set-Cookie', attributs.join('; '));
  }

  /** Ouvre une session. `persistante` : cookie gardé SESSION_DUREE_JOURS, sinon le temps du navigateur (12 h max). */
  function ouvrir(req, res, utilisateurId, persistante) {
    purger.run(Date.now());
    const jeton = jetonAleatoire(32);
    const dureeMs = persistante ? config.sessionDureeJours * 86_400_000 : DUREE_SESSION_COURTE_MS;
    inserer.run(
      empreinte(jeton),
      utilisateurId,
      Date.now(),
      Date.now() + dureeMs,
      persistante ? 1 : 0,
      req.ip ?? null,
      String(req.get('user-agent') ?? '').slice(0, 300),
    );
    poserCookie(res, COOKIE_SESSION, jeton, persistante ? Math.floor(dureeMs / 1000) : undefined);
    poserCookie(res, COOKIE_VISITEUR, '', 0);
    req.jetonSession = jeton;
    return jeton;
  }

  function fermer(req, res) {
    if (req.jetonSession) supprimer.run(empreinte(req.jetonSession));
    poserCookie(res, COOKIE_SESSION, '', 0);
    req.jetonSession = null;
    req.utilisateur = null;
  }

  /** Ferme toutes les autres sessions de l'utilisateur (changement de mot de passe, 2FA). */
  function fermerAutres(req) {
    if (req.utilisateur && req.jetonSession) supprimerAutres.run(req.utilisateur.id, empreinte(req.jetonSession));
  }

  /** Middleware : charge req.utilisateur si la session est valide. */
  function charger(req, res, next) {
    const cookies = lireCookies(req);
    req.cookies = cookies;
    const jeton = cookies[COOKIE_SESSION];
    req.utilisateur = null;
    req.jetonSession = null;
    if (jeton && jeton.length <= 100) {
      const ligne = lire.get(empreinte(jeton), Date.now());
      if (ligne) {
        const { expire_le: expire, ...utilisateur } = ligne;
        req.utilisateur = utilisateur;
        req.jetonSession = jeton;
        req.sessionExpire = expire;
      }
    }
    next();
  }

  /** Cookie visiteur (avant connexion) : base du jeton CSRF des formulaires publics. */
  function assurerVisiteur(req, res) {
    if (req.jetonSession) return;
    const existant = req.cookies?.[COOKIE_VISITEUR];
    if (existant && existant.length >= 22 && existant.length <= 100) return;
    const jeton = jetonAleatoire(32);
    poserCookie(res, COOKIE_VISITEUR, jeton);
    req.cookies[COOKIE_VISITEUR] = jeton;
  }

  function jetonCsrf(req) {
    const base = req.jetonSession ?? req.cookies?.[COOKIE_VISITEUR];
    return base ? signature(config.sessionSecret, `csrf|${base}`) : null;
  }

  /** Middleware : refuse les requêtes modifiantes sans jeton CSRF valide. */
  function verifierCsrf(req, res, next) {
    if (METHODES_SURES.has(req.method)) return next();
    if (req.get('sec-fetch-site') === 'cross-site') {
      return res.status(403).json({ erreur: 'Requête refusée : elle vient d’un autre site.' });
    }
    const fourni = req.get('x-csrf-token') ?? (typeof req.body?._csrf === 'string' ? req.body._csrf : null);
    const attendu = jetonCsrf(req);
    if (!attendu || !egaux(fourni, attendu)) {
      return res.status(403).json({ erreur: 'Jeton de sécurité invalide : rechargez la page.', csrf: true });
    }
    return next();
  }

  return { ouvrir, fermer, fermerAutres, charger, assurerVisiteur, jetonCsrf, verifierCsrf };
}

/** Middleware : connexion obligatoire. */
export function exigerConnexion(req, res, next) {
  if (!req.utilisateur) return res.status(401).json({ erreur: 'Connectez-vous pour continuer.', reconnexion: true });
  return next();
}
