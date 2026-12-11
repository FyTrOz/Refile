// Miniatures : WebP généré par sharp, mis en cache, soumis aux droits ; un
// fichier image illisible répond proprement sans faire tomber le serveur.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import sharp from 'sharp';

import { ajouterDroit, client, creerArbre, creerUtilisateur, demarrer } from './aide.js';

describe('miniatures', () => {
  let app;
  before(async () => {
    app = await demarrer();
    await creerUtilisateur(app.db, 'admin', 'admin');
    const alice = await creerUtilisateur(app.db, 'alice');
    const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#2f7d78' } })
      .jpeg()
      .toBuffer();
    creerArbre(app.tmp, {
      'docs/public/vue.jpg': photo,
      'docs/public/casse.png': 'ce n’est pas une image',
      'docs/public/notes.txt': 'texte',
      'docs/prive/secret.jpg': photo,
    });
    ajouterDroit(app.db, 'documents', '/public', 'utilisateur', alice, { lire: true });
  });
  after(() => app.fermer());

  test('WebP réduit, mis en cache, en-têtes sûrs', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    const adresse = '/api/miniature?racine=documents&chemin=/public/vue.jpg&taille=256';
    const r = await c.get(adresse, { brut: true });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/webp');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('cache-control'), /private/);
    const image = Buffer.from(await r.arrayBuffer());
    const meta = await sharp(image).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, 256);
    assert.equal(meta.height, 171);

    const cache = path.join(app.ctx.config.dossierMiniatures);
    const fichiers = fs.readdirSync(cache, { recursive: true }).filter((f) => String(f).endsWith('.webp'));
    assert.equal(fichiers.length, 1, 'une miniature sur disque');
    const encore = await c.get(adresse, { brut: true });
    assert.equal(encore.status, 200);
    assert.deepEqual(Buffer.from(await encore.arrayBuffer()), image, 'servie depuis le cache');
  });

  test('taille inconnue : largeur par défaut', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    const r = await c.get('/api/miniature?racine=documents&chemin=/public/vue.jpg&taille=5000', { brut: true });
    assert.equal(r.status, 200);
    assert.equal((await sharp(Buffer.from(await r.arrayBuffer())).metadata()).width, 256);
  });

  test('pas de miniature pour un fichier non image, ni pour une image corrompue', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    assert.equal((await c.get('/api/miniature?racine=documents&chemin=/public/notes.txt')).statut, 404);
    assert.equal((await c.get('/api/miniature?racine=documents&chemin=/public/casse.png')).statut, 415);
    assert.equal((await c.get('/api/sante')).statut, 200, 'le serveur tient');
  });

  test('droits : interdit répond 404, sans session 401', async () => {
    const c = client(app.url);
    await c.connecter('alice');
    assert.equal((await c.get('/api/miniature?racine=documents&chemin=/prive/secret.jpg')).statut, 404);
    assert.equal((await c.get('/api/miniature?racine=documents&chemin=/public/vue.jpg')).statut, 200);
    const anonyme = client(app.url);
    assert.equal((await anonyme.get('/api/miniature?racine=documents&chemin=/public/vue.jpg')).statut, 401);
  });
});
