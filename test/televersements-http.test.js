// Envois tus : création contrôlée (droits, nom, taille, quota), morceaux,
// reprise après coupure, envoi réservé à son auteur, client officiel.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import tus from 'tus-js-client';

import { ajouterDroit, client, creerArbre, creerUtilisateur, demarrer } from './aide.js';

const D = 'documents';
const b64 = (t) => Buffer.from(t, 'utf8').toString('base64');
const meta = ({ racine = D, dossier = '/partage', nom = 'photo.jpg', modifie } = {}) =>
  [`racine ${b64(racine)}`, `dossier ${b64(dossier)}`, `nom ${b64(nom)}`, ...(modifie ? [`modifie ${b64(String(modifie))}`] : [])].join(',');

/** Requête tus avec la session et le jeton CSRF du client. */
function tusRequete(c, methode, chemin, { entetes = {}, octets } = {}) {
  return c.requete(methode, chemin, { entetes: { 'tus-resumable': '1.0.0', ...entetes }, octets, brut: true });
}

async function creerEnvoi(c, taille, options) {
  const r = await tusRequete(c, 'POST', '/api/televersements', { entetes: { 'upload-length': String(taille), 'upload-metadata': meta(options) } });
  return { r, url: r.headers.get('location') };
}

function patch(c, url, offset, octets) {
  return tusRequete(c, 'PATCH', url, {
    entetes: { 'upload-offset': String(offset), 'content-type': 'application/offset+octet-stream' },
    octets,
  });
}

describe('envois tus', () => {
  let app;
  let alice;
  const disque = (...s) => path.join(app.tmp, 'docs', ...s);
  const partiels = () => {
    try {
      return fs.readdirSync(disque('.refile-envois'));
    } catch {
      return [];
    }
  };

  before(async () => {
    app = await demarrer({ REFILE_ENVOI_TAILLE_MAX_MO: '1' });
    await creerUtilisateur(app.db, 'admin', 'admin');
    alice = await creerUtilisateur(app.db, 'alice');
    await creerUtilisateur(app.db, 'bob');
    creerArbre(app.tmp, { 'docs/partage/': null, 'docs/lecture/': null });
    ajouterDroit(app.db, D, '/partage', 'utilisateur', alice, { lire: true, ecrire: true });
    ajouterDroit(app.db, D, '/lecture', 'utilisateur', alice, { lire: true });
  });
  after(() => app.fermer());

  test('création : protocole, droits, nom, taille et quota', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const options = await a.requete('OPTIONS', '/api/televersements', { brut: true });
    assert.equal(options.headers.get('tus-version'), '1.0.0');
    assert.equal(options.headers.get('tus-max-size'), String(1024 * 1024));

    const sansVersion = await a.requete('POST', '/api/televersements', { entetes: { 'upload-length': '3', 'upload-metadata': meta() }, brut: true });
    assert.equal(sansVersion.status, 412);
    assert.equal((await creerEnvoi(a, 3, { dossier: '/lecture' })).r.status, 403);
    assert.equal((await creerEnvoi(a, 3, { racine: 'medias', dossier: '/' })).r.status, 404, 'alice ne voit pas Médias');
    for (const nom of ['a/b.txt', '..', 'CON.txt', '.env', 'x\u0007.txt']) {
      assert.equal((await creerEnvoi(a, 3, { nom })).r.status, 400, nom);
    }
    assert.equal((await creerEnvoi(a, 2 * 1024 * 1024)).r.status, 413, 'au-delà de REFILE_ENVOI_TAILLE_MAX_MO');
    const sansMeta = await tusRequete(a, 'POST', '/api/televersements', { entetes: { 'upload-length': '3', 'upload-metadata': 'nom %%%' } });
    assert.equal(sansMeta.status, 400);

    app.db.prepare('UPDATE utilisateurs SET quota_octets = 10 WHERE id = ?').run(alice);
    assert.equal((await creerEnvoi(a, 11)).r.status, 413);
    const reserve = await creerEnvoi(a, 8);
    assert.equal(reserve.r.status, 201);
    assert.equal((await creerEnvoi(a, 3)).r.status, 413, 'un envoi en cours réserve sa taille');
    assert.equal((await tusRequete(a, 'DELETE', reserve.url)).status, 204);
    app.db.prepare('UPDATE utilisateurs SET quota_octets = NULL WHERE id = ?').run(alice);

    const admin = client(app.url);
    await admin.connecter('admin');
    assert.equal((await creerEnvoi(admin, 3, { racine: 'medias', dossier: '/' })).r.status, 403, 'lecture seule');
    assert.deepEqual(partiels(), []);
  });

  test('par morceaux : offset vérifié, fin dans le dossier, rien d’écrasé', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const quand = Date.UTC(2025, 6, 14, 12, 0, 0);
    const { r, url } = await creerEnvoi(a, 10, { modifie: quand });
    assert.equal(r.status, 201);
    assert.match(url, /^\/api\/televersements\/[A-Za-z0-9_-]{22}$/);
    assert.equal(partiels().length, 1);

    const tete = await tusRequete(a, 'HEAD', url);
    assert.equal(tete.headers.get('upload-offset'), '0');
    assert.equal(tete.headers.get('upload-length'), '10');
    assert.equal((await patch(a, url, 0, Buffer.from('0123'))).headers.get('upload-offset'), '4');
    const decale = await patch(a, url, 0, Buffer.from('0123'));
    assert.equal(decale.status, 409);
    assert.equal(decale.headers.get('upload-offset'), '4');
    const mauvaisType = await tusRequete(a, 'PATCH', url, { entetes: { 'upload-offset': '4', 'content-type': 'text/plain' }, octets: Buffer.from('x') });
    assert.equal(mauvaisType.status, 415);
    assert.equal((await patch(a, url, 4, Buffer.from('45678901234'))).status, 413, 'plus que la taille annoncée');

    const fin = await patch(a, url, 4, Buffer.from('456789'));
    assert.equal(fin.status, 204);
    assert.equal(fin.headers.get('upload-offset'), '10');
    assert.equal(decodeURIComponent(fin.headers.get('refile-chemin')), '/partage/photo.jpg');
    assert.equal(fs.readFileSync(disque('partage', 'photo.jpg'), 'utf8'), '0123456789');
    assert.equal(fs.statSync(disque('partage', 'photo.jpg')).mtimeMs, quand, 'date du fichier d’origine');
    assert.deepEqual(partiels(), []);
    assert.equal((await tusRequete(a, 'HEAD', url)).status, 404, 'terminé : oublié');

    const second = await creerEnvoi(a, 2);
    await patch(a, second.url, 0, Buffer.from('ok'));
    assert.equal(fs.readFileSync(disque('partage', 'photo (2).jpg'), 'utf8'), 'ok');
    assert.equal(fs.readFileSync(disque('partage', 'photo.jpg'), 'utf8'), '0123456789');

    const vide = await creerEnvoi(a, 0, { nom: 'vide.txt' });
    assert.equal(decodeURIComponent(vide.r.headers.get('refile-chemin')), '/partage/vide.txt');
    assert.equal(fs.statSync(disque('partage', 'vide.txt')).size, 0);

    const quota = await a.get('/api/compte/quota');
    assert.equal(quota.donnees.quota.utilise, 12);
    assert.ok(app.ctx.index.chercher('photo').some((x) => x.chemin === '/partage/photo (2).jpg'));
  });

  test('un envoi n’appartient qu’à son auteur', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const { url } = await creerEnvoi(a, 5, { nom: 'privé.txt' });
    const b = client(app.url);
    await b.connecter('bob');
    assert.equal((await tusRequete(b, 'HEAD', url)).status, 404);
    assert.equal((await patch(b, url, 0, Buffer.from('abcde'))).status, 404);
    assert.equal((await tusRequete(b, 'DELETE', url)).status, 404);
    const anonyme = client(app.url);
    assert.equal((await tusRequete(anonyme, 'HEAD', url)).status, 401);
    const sansJeton = await tusRequete(a, 'PATCH', url, {
      entetes: { 'upload-offset': '0', 'content-type': 'application/offset+octet-stream', 'x-csrf-token': 'faux' },
      octets: Buffer.from('abcde'),
    });
    assert.equal(sansJeton.status, 403);
    assert.equal((await tusRequete(a, 'HEAD', url)).headers.get('upload-offset'), '0');
    assert.equal((await tusRequete(a, 'HEAD', '/api/televersements/..%2F..%2Fx')).status, 404);
    assert.equal((await tusRequete(a, 'DELETE', url)).status, 204);
    assert.deepEqual(partiels(), []);
  });

  test('coupure en plein morceau : reprise à l’offset reçu', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const contenu = crypto.randomBytes(600 * 1024);
    const { url } = await creerEnvoi(a, contenu.length, { nom: 'coupure.bin' });

    // Envoie un tiers du morceau, puis coupe la connexion.
    await new Promise((resoudre) => {
      const req = http.request(`${app.url}${url}`, {
        method: 'PATCH',
        headers: {
          cookie: [...a.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          'x-csrf-token': a.csrf,
          'tus-resumable': '1.0.0',
          'upload-offset': '0',
          'content-type': 'application/offset+octet-stream',
          'content-length': String(contenu.length),
        },
      });
      req.on('error', () => resoudre());
      req.write(contenu.subarray(0, 200 * 1024), () => setTimeout(() => {
        req.destroy();
        resoudre();
      }, 150));
    });
    // Le serveur enregistre ce qui est arrivé, puis libère l'envoi (423 tant qu'il écrit).
    for (let i = 0; i < 40; i += 1) {
      const essai = await patch(a, url, 0, Buffer.alloc(0));
      if (essai.status !== 423) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const offset = Number((await tusRequete(a, 'HEAD', url)).headers.get('upload-offset'));
    assert.ok(offset > 0 && offset <= 200 * 1024, `offset reçu : ${offset}`);
    const fin = await patch(a, url, offset, contenu.subarray(offset));
    assert.equal(fin.status, 204);
    assert.ok(fs.readFileSync(disque('partage', 'coupure.bin')).equals(contenu), 'fichier identique');
  });

  test('client officiel tus-js-client, par morceaux de 64 Ko', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const contenu = crypto.randomBytes(300 * 1024 + 17);
    const chemin = await new Promise((resoudre, rejeter) => {
      const envoi = new tus.Upload(contenu, {
        endpoint: `${app.url}/api/televersements`,
        chunkSize: 64 * 1024,
        retryDelays: null,
        metadata: { racine: D, dossier: '/partage', nom: 'tus-js.bin' },
        headers: { cookie: [...a.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'x-csrf-token': a.csrf },
        onError: rejeter,
        onSuccess: ({ lastResponse }) => resoudre(decodeURIComponent(lastResponse.getHeader('Refile-Chemin'))),
      });
      envoi.start();
    });
    assert.equal(chemin, '/partage/tus-js.bin');
    assert.ok(fs.readFileSync(disque('partage', 'tus-js.bin')).equals(contenu));
  });

  test('ménage : envois abandonnés depuis 24 h', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const { url } = await creerEnvoi(a, 5, { nom: 'oublié.txt' });
    const id = url.split('/').pop();
    assert.ok(partiels().includes(`${id}.part`));
    app.db.prepare('UPDATE televersements SET maj_le = ? WHERE id = ?').run(Date.now() - 25 * 3600_000, id);
    assert.equal(await app.ctx.televersements.purger(), 1);
    assert.ok(!partiels().includes(`${id}.part`));
    assert.equal((await tusRequete(a, 'HEAD', url)).status, 404);
  });
});
