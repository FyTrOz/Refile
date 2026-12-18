// =============================================================================
// Refile : service de l'interface compilée (dist/client).
//
// Les fichiers de Vite portent une empreinte dans leur nom (assets/) : cache
// d'un an, immuable. index.html est revalidé à chaque visite. Les versions
// précompressées au build (.br, .gz) sont servies quand le navigateur les
// accepte. Les adresses sont cherchées dans une table construite au
// démarrage : aucun chemin du client n'atteint le disque.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function parcourir(dossier, base = dossier, liste = []) {
  for (const entree of fs.readdirSync(dossier, { withFileTypes: true })) {
    const absolu = path.join(dossier, entree.name);
    if (entree.isDirectory()) parcourir(absolu, base, liste);
    else if (entree.isFile()) liste.push(absolu);
  }
  return liste;
}

/** Middleware qui sert l'interface, ou null si elle n'est pas compilée. */
export function servirInterface(dossier) {
  const index = path.join(dossier, 'index.html');
  if (!fs.existsSync(index)) return null;

  const fichiers = new Map();
  const tous = new Set(parcourir(dossier));
  for (const absolu of tous) {
    if (absolu.endsWith('.br') || absolu.endsWith('.gz')) continue;
    const url = `/${path.relative(dossier, absolu).split(path.sep).join('/')}`;
    fichiers.set(url, {
      fichier: absolu,
      br: tous.has(`${absolu}.br`),
      gz: tous.has(`${absolu}.gz`),
      type: TYPES[path.extname(absolu).toLowerCase()] ?? 'application/octet-stream',
      immuable: url.startsWith('/assets/'),
    });
  }
  const accueil = fichiers.get('/index.html');
  // Pages publiques d'un partage : /r/<jeton> (lien), /t/<jeton> (transfert), /d/<jeton> (demande).
  const publique = fichiers.get('/public.html');
  const PAGE_PUBLIQUE = /^\/[rtd]\/[A-Za-z0-9_-]{22}\/?$/;

  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let entree = fichiers.get(req.path);
    if (!entree && publique && PAGE_PUBLIQUE.test(req.path)) {
      entree = publique;
      // Le jeton est dans l'adresse : jamais transmis à un autre site, jamais
      // indexé. « same-origin » comme le reste de l'application : les fichiers
      // de l'interface et l'API sont demandés exactement comme pour index.html.
      res.setHeader('Referrer-Policy', 'same-origin');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    if (!entree) {
      // Fichier d'une ancienne version : 404 franc. Toute autre adresse est
      // une page de l'application (/f/photos/2026…), servie par index.html.
      if (req.path.startsWith('/assets/') || path.extname(req.path) !== '') return next();
      entree = accueil;
    }
    const accepte = String(req.get('accept-encoding') ?? '');
    let fichier = entree.fichier;
    let encodage = null;
    if (entree.br && /\bbr\b/.test(accepte)) {
      fichier += '.br';
      encodage = 'br';
    } else if (entree.gz && /\bgzip\b/.test(accepte)) {
      fichier += '.gz';
      encodage = 'gzip';
    }
    res.setHeader('Content-Type', entree.type);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Cache-Control', entree.immuable ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (encodage) res.setHeader('Content-Encoding', encodage);
    return res.sendFile(fichier, { dotfiles: 'allow', cacheControl: false }, (erreur) => {
      if (erreur && !res.headersSent) next(erreur);
    });
  };
}
