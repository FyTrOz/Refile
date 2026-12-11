// =============================================================================
// Refile : jetons aléatoires, empreintes et chiffrement des secrets stockés.
// =============================================================================

import crypto from 'node:crypto';

/** Jeton aléatoire en base64url. 32 octets par défaut (256 bits), 16 au minimum. */
export function jetonAleatoire(octets = 32) {
  if (octets < 16) throw new Error('Un jeton doit faire au moins 128 bits.');
  return crypto.randomBytes(octets).toString('base64url');
}

export function empreinte(texte) {
  return crypto.createHash('sha256').update(texte).digest('hex');
}

export function signature(secret, texte) {
  return crypto.createHmac('sha256', secret).update(texte).digest('base64url');
}

/** Comparaison en temps constant de deux chaînes. */
export function egaux(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * Chiffrement AES-256-GCM des secrets stockés en base (secret TOTP), avec une
 * clé dérivée de SESSION_SECRET (HKDF). Changer SESSION_SECRET rend ces
 * secrets illisibles : la double authentification serait à refaire.
 */
export function creerChiffreur(secret) {
  const cle = Buffer.from(crypto.hkdfSync('sha256', secret, 'refile', 'chiffrement-secrets-v1', 32));
  return {
    chiffrer(texte) {
      const iv = crypto.randomBytes(12);
      const chiffreur = crypto.createCipheriv('aes-256-gcm', cle, iv);
      const donnees = Buffer.concat([chiffreur.update(texte, 'utf8'), chiffreur.final()]);
      return ['v1', iv.toString('base64url'), chiffreur.getAuthTag().toString('base64url'), donnees.toString('base64url')].join('.');
    },
    dechiffrer(paquet) {
      const [version, iv, tag, donnees] = String(paquet).split('.');
      if (version !== 'v1' || !iv || !tag || donnees === undefined) throw new Error('Secret chiffré illisible.');
      const dechiffreur = crypto.createDecipheriv('aes-256-gcm', cle, Buffer.from(iv, 'base64url'));
      dechiffreur.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([dechiffreur.update(Buffer.from(donnees, 'base64url')), dechiffreur.final()]).toString('utf8');
    },
  };
}
