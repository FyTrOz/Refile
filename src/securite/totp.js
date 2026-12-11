// =============================================================================
// Refile : double authentification TOTP (otplib, compatible Google
// Authenticator, Aegis, 2FAS…). Codes à 6 chiffres, pas de 30 s, tolérance
// d'un pas avant et après. Un code accepté ne peut pas resservir.
// =============================================================================

import { generateSecret, generateURI, verify } from 'otplib';

export function nouveauSecret() {
  return generateSecret();
}

export function uriTotp(secret, identifiant, emetteur = 'Refile') {
  return generateURI({ issuer: emetteur, label: identifiant, secret });
}

/**
 * Vérifie un code. Renvoie le pas de temps accepté (à mémoriser pour refuser
 * sa réutilisation), ou null.
 */
export async function verifierCode(secret, code, dernierPas = null) {
  const token = String(code ?? '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(token)) return null;
  const options = { secret, token, epochTolerance: 30 };
  if (Number.isInteger(dernierPas)) options.afterTimeStep = dernierPas;
  const resultat = await verify(options).catch(() => null);
  return resultat?.valid ? resultat.timeStep : null;
}
