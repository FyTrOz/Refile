// Pages publiques (/r lien, /t transfert, /d File-moi) : l'adresse d'un partage
// renvoie public.html et tous les fichiers qu'elle demande sont servis, la page
// prévoit un message lisible si l'interface ne démarre pas (au lieu d'une page
// noire), l'API dit pourquoi un lien est fermé, et un aperçu vidéo dans la page
// reçoit bien des plages d'octets.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, before, describe, test } from 'node:test';

import express from 'express';

import { RACINE_PROJET, chargerConfig } from '../src/config.js';
import { entetes } from '../src/securite/entetes.js';
import { servirInterface } from '../src/statique.js';
import { ajouterDroit, client, creerArbre, creerUtilisateur, demarrer, dossierTemporaire } from './aide.js';

const JETON = 'Ab3_dE-6gH9jK2mN5pQ8sT';
const SCRIPT_VITE = '/assets/public-Xy12AbCd.js';
const STYLE_VITE = '/assets/Toasts-Zz34EfGh.css';

/**
 * Interface compilée factice, à la manière de Vite : le vrai client/public.html
 * dont le point d'entrée pointe vers un fichier à empreinte de assets/, et les
 * vrais fichiers de client/public/ (theme.js, secours-public.js).
 */
function compilerFactice(dossier) {
  const source = fs.readFileSync(path.join(RACINE_PROJET, 'client', 'public.html'), 'utf8');
  assert.match(source, /<script type="module" src="\/src\/public\.js"><\/script>/, 'point d’entrée attendu dans public.html');
  const publique = source.replace(
    '<script type="module" src="/src/public.js"></script>',
    `<script type="module" crossorigin src="${SCRIPT_VITE}"></script><link rel="stylesheet" crossorigin href="${STYLE_VITE}">`,
  );
  const fichiers = {
    'index.html': '<!DOCTYPE html><title>Re:File</title><div id="app" data-ecran="application"></div>',
    'public.html': publique,
    [SCRIPT_VITE.slice(1)]: 'export {};',
    [STYLE_VITE.slice(1)]: 'body{}',
  };
  creerArbre(dossier, fichiers);
  for (const nom of fs.readdirSync(path.join(RACINE_PROJET, 'client', 'public'))) {
    fs.copyFileSync(path.join(RACINE_PROJET, 'client', 'public', nom), path.join(dossier, nom));
  }
  // Version précompressée, comme au build : c'est elle que reçoivent les navigateurs.
  fs.writeFileSync(path.join(dossier, 'public.html.br'), zlib.brotliCompressSync(Buffer.from(publique)));
  return publique;
}

describe('page publique servie avec ses fichiers', () => {
  let tmp;
  let serveur;
  let base;

  before(async () => {
    tmp = dossierTemporaire();
    compilerFactice(path.join(tmp, 'dist'));
    // Même assemblage que src/app.js : en-têtes de sécurité, puis l'interface.
    const config = chargerConfig({ NODE_ENV: 'test', REFILE_URL_PUBLIQUE: 'https://refile.exemple.fr', REFILE_RACINES: '' });
    const app = express();
    app.use(entetes(config));
    app.use(servirInterface(path.join(tmp, 'dist')));
    app.use((req, res) => res.status(404).type('text/plain').send('Introuvable.'));
    serveur = await new Promise((resoudre) => {
      const s = app.listen(0, '127.0.0.1', () => resoudre(s));
    });
    base = `http://127.0.0.1:${serveur.address().port}`;
  });
  after(async () => {
    await new Promise((r) => {
      serveur.closeAllConnections?.();
      serveur.close(r);
    });
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  test('/r, /t et /d renvoient public.html, jamais l’application', async () => {
    for (const adresse of [`/r/${JETON}`, `/t/${JETON}`, `/d/${JETON}/`]) {
      const r = await fetch(base + adresse, { headers: { 'accept-encoding': 'br, gzip' } });
      assert.equal(r.status, 200, adresse);
      assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
      assert.equal(r.headers.get('content-encoding'), 'br');
      assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
      // Comme l'application : le jeton ne part jamais vers un autre site.
      assert.equal(r.headers.get('referrer-policy'), 'same-origin');
      const csp = r.headers.get('content-security-policy');
      assert.match(csp, /script-src 'self'/);
      assert.doesNotMatch(csp, /unsafe-inline/);
      const html = await r.text();
      assert.ok(html.includes(SCRIPT_VITE), adresse);
      assert.ok(!html.includes('data-ecran="application"'), adresse);
    }
    // Adresse mal formée : l'application (qui renverra vers l'accueil), pas la page publique.
    const faux = await (await fetch(`${base}/r/court`)).text();
    assert.ok(faux.includes('data-ecran="application"'));
  });

  test('chaque fichier demandé par la page est servi avec le bon type', async () => {
    const html = await (await fetch(`${base}/r/${JETON}`)).text();
    const locaux = [...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]);
    for (const attendu of ['/theme.js', '/secours-public.js', SCRIPT_VITE, STYLE_VITE]) assert.ok(locaux.includes(attendu), attendu);
    for (const adresse of locaux) {
      const r = await fetch(base + adresse);
      assert.equal(r.status, 200, adresse);
      const type = r.headers.get('content-type');
      if (adresse.endsWith('.js')) assert.equal(type, 'text/javascript; charset=utf-8', adresse);
      if (adresse.endsWith('.css')) assert.equal(type, 'text/css; charset=utf-8', adresse);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', adresse);
    }
    // Un fichier d'une autre version : 404 franc, jamais du HTML à la place d'un script.
    const absent = await fetch(`${base}/assets/public-Ancien00.js`);
    assert.equal(absent.status, 404);
    assert.doesNotMatch(absent.headers.get('content-type'), /html/);
  });

  test('un message de secours remplace la page noire si l’interface ne démarre pas', async () => {
    const html = await (await fetch(`${base}/r/${JETON}`)).text();
    assert.match(html, /<section id="dest-secours"[^>]* hidden>/, 'secours présent et caché au départ');
    assert.match(html, /<noscript>/);
    // Le secours est chargé avant le module, en script classique (pas de script en ligne : CSP).
    assert.ok(html.indexOf('/secours-public.js') < html.indexOf(SCRIPT_VITE));
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'aucun script en ligne');
    // Il doit tourner sur les navigateurs où le module échoue : pas de syntaxe récente.
    const secours = fs.readFileSync(path.join(RACINE_PROJET, 'client', 'public', 'secours-public.js'), 'utf8');
    const code = secours.replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /=>|\blet\b|\bconst\b|`|\?\.|,\s*\)/);
    assert.match(code, /getElementById\('dest-secours'\)/);
  });
});

describe('page publique : partage fermé et aperçu dans la page', () => {
  let app;
  let a;
  const D = 'documents';
  const jetonDe = (url) => url.split('/').at(-1);

  before(async () => {
    app = await demarrer({ REFILE_DEBIT_PUBLIC: '100000' });
    const alice = await creerUtilisateur(app.db, 'alice');
    creerArbre(app.tmp, { 'docs/films/episode.mp4': Buffer.alloc(4096, 7), 'docs/films/notes.txt': 'notes' });
    ajouterDroit(app.db, D, '/films', 'utilisateur', alice, { lire: true, partager: true });
    a = client(app.url);
    await a.connecter('alice');
  });
  after(() => app.fermer());

  async function lien(chemin) {
    const r = await a.post('/api/partages', { elements: [{ racine: D, chemin }] });
    assert.equal(r.statut, 201, JSON.stringify(r.donnees));
    return r.donnees.partage;
  }

  test('lien révoqué ou expiré : statut et message clairs', async () => {
    const p = await lien('/films/notes.txt');
    const j = jetonDe(p.url);
    await a.requete('DELETE', `/api/partages/${p.id}`);
    const v = client(app.url);
    const page = await v.get(`/api/public/${j}`);
    assert.equal(page.statut, 200);
    assert.equal(page.donnees.partage.statut, 'revoque');
    assert.equal(page.donnees.partage.titre, 'notes.txt');
    assert.equal(page.donnees.partage.elements, undefined, 'rien du contenu d’un lien révoqué');
    const fichier = await v.get(`/api/public/${j}/fichier?e=0`);
    assert.equal(fichier.statut, 410);
    assert.equal(fichier.donnees.erreur, 'Ce lien a été révoqué.');

    const q = await lien('/films/notes.txt');
    app.db.prepare('UPDATE partages SET expire_le = ? WHERE id = ?').run(Date.now() - 1, q.id);
    assert.equal((await v.get(`/api/public/${jetonDe(q.url)}/fichier?e=0`)).donnees.erreur, 'Ce lien a expiré.');
  });

  test('vidéo lue dans la page : en ligne, par plages, sans compter de téléchargement', async () => {
    const p = await lien('/films/episode.mp4');
    const j = jetonDe(p.url);
    const v = client(app.url);
    await v.get(`/api/public/${j}`);
    const r = await v.requete('GET', `/api/public/${j}/fichier?e=0`, { entetes: { range: 'bytes=1024-2047' }, brut: true });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-type'), 'video/mp4');
    assert.match(r.headers.get('content-disposition'), /^inline/);
    assert.equal((await r.arrayBuffer()).byteLength, 1024);
    assert.equal((await v.get(`/api/public/${j}`)).donnees.partage.telechargements, 0);
  });
});
