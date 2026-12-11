// =============================================================================
// Refile : en-têtes de sécurité (helmet) et CSP stricte.
//
// Aucun script ni style en ligne : tout vient de fichiers servis par Refile.
// Les styles dynamiques passent par le CSSOM (element.style), que la CSP
// n'interdit pas. Les contenus de fichiers reçoivent en plus une CSP
// « sandbox » : même ouverts directement, ils ne peuvent rien exécuter.
// =============================================================================

import helmet from 'helmet';

export function entetes(config) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        mediaSrc: ["'self'", 'blob:'],
        workerSrc: ["'self'", 'blob:'],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(config.cookiesSecure ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    strictTransportSecurity: config.cookiesSecure ? { maxAge: 31_536_000 } : false,
    referrerPolicy: { policy: 'same-origin' },
    crossOriginEmbedderPolicy: false,
  });
}

/** En-têtes d'un contenu de fichier : jamais interprété par le navigateur. */
export function entetesContenu(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox",
  );
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}
