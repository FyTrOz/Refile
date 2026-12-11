// =============================================================================
// Refile : mots de passe (argon2id, paramètres par défaut de la bibliothèque :
// 64 Mio, 3 passes, 4 voies).
// =============================================================================

import argon2 from 'argon2';

export const LONGUEUR_MIN = 10;
const LONGUEUR_MAX = 256;

// Empreinte d'un mot de passe jetable : vérifiée quand l'identifiant est
// inconnu, pour que la réponse prenne le même temps (pas d'énumération).
let empreinteLeurre = null;

export function validerMotDePasse(mdp) {
  if (typeof mdp !== 'string' || mdp.length < LONGUEUR_MIN) {
    return `Le mot de passe doit faire au moins ${LONGUEUR_MIN} caractères.`;
  }
  if (mdp.length > LONGUEUR_MAX) return `Le mot de passe ne peut pas dépasser ${LONGUEUR_MAX} caractères.`;
  return null;
}

export function hacher(mdp) {
  return argon2.hash(mdp, { type: argon2.argon2id });
}

export async function verifier(hash, mdp) {
  if (typeof mdp !== 'string' || mdp.length > LONGUEUR_MAX) return false;
  if (!hash) {
    empreinteLeurre ??= await hacher('refile-leurre-temps-constant');
    await argon2.verify(empreinteLeurre, mdp).catch(() => false);
    return false;
  }
  return argon2.verify(hash, mdp).catch(() => false);
}
