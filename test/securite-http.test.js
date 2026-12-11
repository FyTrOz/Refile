// Sécurité de l'API : en-têtes, cookies, CSRF, connexion, installation,
// traversée par l'API, contenus jamais interprétés.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { MDP, client, creerArbre, creerUtilisateur, demarrer, lierDossier } from './aide.js';

describe('installation', () => {
  let app;
  before(async () => {
    app = await demarrer({ REFILE_DERRIERE_PROXY: '1' });
  });
  after(() => app.fermer());

  test('hors réseau local, le code d’installation est exigé', async () => {
    const c = client(app.url);
    const s = await c.get('/api/session', { entetes: { 'x-forwarded-for': '203.0.113.9' } });
    assert.equal(s.donnees.installation, true);
    assert.equal(s.donnees.installationLocale, false);
    const r = await c.post('/api/installation', { identifiant: 'admin', mot_de_passe: MDP }, { entetes: { 'x-forwarded-for': '203.0.113.9' } });
    assert.equal(r.statut, 403);
    assert.equal(r.donnees.code, true);
    const mauvais = await c.post('/api/installation', { identifiant: 'admin', mot_de_passe: MDP, code: 'FAUXCODE' }, { entetes: { 'x-forwarded-for': '203.0.113.9' } });
    assert.equal(mauvais.statut, 403);
  });

  test('avec le bon code, le premier compte devient admin, puis plus jamais', async () => {
    const c = client(app.url);
    await c.get('/api/session', { entetes: { 'x-forwarded-for': '203.0.113.9' } });
    const faible = await c.post('/api/installation', { identifiant: 'admin', mot_de_passe: 'court', code: app.ctx.codeInstallation }, { entetes: { 'x-forwarded-for': '203.0.113.9' } });
    assert.equal(faible.statut, 400);
    const r = await c.post(
      '/api/installation',
      { identifiant: 'admin', nom: 'Camille', mot_de_passe: MDP, code: app.ctx.codeInstallation.toLowerCase() },
      { entetes: { 'x-forwarded-for': '203.0.113.9' } },
    );
    assert.equal(r.statut, 201);
    assert.equal(r.donnees.utilisateur.role, 'admin');
    assert.equal(r.donnees.utilisateur.nom, 'Camille');

    const intrus = client(app.url);
    await intrus.get('/api/session');
    const encore = await intrus.post('/api/installation', { identifiant: 'pirate', mot_de_passe: MDP });
    assert.equal(encore.statut, 409);
  });
});

describe('API', () => {
  let app;
  before(async () => {
    app = await demarrer();
    await creerUtilisateur(app.db, 'admin', 'admin');
    await creerUtilisateur(app.db, 'alice', 'utilisateur');
    creerArbre(app.tmp, {
      'docs/page.html': '<script>alert(1)</script>',
      'docs/image.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      'docs/notes.txt': 'abcdefghijklmnopqrstuvwxyz',
      'docs/programme.exe': 'MZ',
      'docs/.cache/x': 'cache',
      'docs/.refile-corbeille/jete.txt': 'jeté',
      'docs/Projets/Lumen/brief.md': '# Brief',
      'docs/Projets/Lumen/logo.png': 'png',
      'secret/motdepasse.txt': 'ne doit jamais sortir',
    });
    lierDossier(path.join(app.tmp, 'secret'), path.join(app.tmp, 'docs', 'evasion'));
  });
  after(() => app.fermer());

  test('en-têtes de sécurité et CSP stricte', async () => {
    const r = await client(app.url).get('/api/session');
    const csp = r.entetes.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.doesNotMatch(csp, /'unsafe-eval'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(r.entetes.get('x-content-type-options'), 'nosniff');
    assert.equal(r.entetes.get('x-powered-by'), null);
    assert.equal(r.entetes.get('cache-control'), 'no-store');
  });

  test('cookie de session HttpOnly, SameSite=Lax, jeton de 256 bits', async () => {
    const c = client(app.url);
    await c.get('/api/session');
    const r = await c.post('/api/connexion', { identifiant: 'alice', mot_de_passe: MDP }, { brut: true });
    assert.equal(r.status, 200);
    const cookie = r.headers.getSetCookie().find((l) => l.startsWith('refile_session='));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Path=\//);
    const jeton = cookie.split(';')[0].split('=')[1];
    assert.ok(Buffer.from(jeton, 'base64url').length >= 32);
  });

  test('cookie Secure quand l’adresse publique est en HTTPS', async () => {
    const autre = await demarrer({ REFILE_URL_PUBLIQUE: 'https://refile.exemple.fr' });
    try {
      const r = await client(autre.url).get('/api/session', { brut: true });
      assert.match(r.headers.getSetCookie()[0], /Secure/);
      assert.match(r.headers.get('strict-transport-security'), /max-age=31536000/);
    } finally {
      await autre.fermer();
    }
  });

  test('CSRF : sans jeton, avec un faux jeton ou depuis un autre site, refusé', async () => {
    const c = client(app.url);
    await c.connecter('alice');
    const sans = await c.post('/api/comptoir/vider', {}, { entetes: { 'x-csrf-token': '' } });
    assert.equal(sans.statut, 403);
    const faux = await c.post('/api/comptoir/vider', {}, { entetes: { 'x-csrf-token': 'AAAA' } });
    assert.equal(faux.statut, 403);
    const autreSite = await c.post('/api/comptoir/vider', {}, { entetes: { 'sec-fetch-site': 'cross-site' } });
    assert.equal(autreSite.statut, 403);
    const ok = await c.post('/api/comptoir/vider', {});
    assert.equal(ok.statut, 200);
  });

  test('connexion : même message pour un identifiant inconnu, blocage après 5 échecs', async () => {
    const c = client(app.url);
    await c.get('/api/session');
    const inconnu = await c.post('/api/connexion', { identifiant: 'personne', mot_de_passe: 'x'.repeat(12) });
    const mauvais = await c.post('/api/connexion', { identifiant: 'admin', mot_de_passe: 'x'.repeat(12) });
    assert.equal(inconnu.statut, 401);
    assert.equal(inconnu.donnees.erreur, mauvais.donnees.erreur);
    for (let i = 0; i < 3; i += 1) await c.post('/api/connexion', { identifiant: 'admin', mot_de_passe: 'x'.repeat(12) });
    const cinquieme = await c.post('/api/connexion', { identifiant: 'admin', mot_de_passe: 'x'.repeat(12) });
    assert.ok(cinquieme.donnees.bloque > 0);
    const bon = await c.post('/api/connexion', { identifiant: 'admin', mot_de_passe: MDP });
    assert.equal(bon.statut, 429, 'même le bon mot de passe est refusé pendant le blocage');
    app.db.prepare('DELETE FROM tentatives').run();
  });

  test('les routes de fichiers exigent une connexion', async () => {
    const r = await client(app.url).get('/api/dossier?racine=documents&chemin=/');
    assert.equal(r.statut, 401);
  });

  test('traversée par l’API : refusée', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    const essais = [
      '/api/dossier?racine=documents&chemin=..',
      '/api/dossier?racine=documents&chemin=/../..',
      '/api/dossier?racine=documents&chemin=%2e%2e%2f%2e%2e',
      '/api/dossier?racine=documents&chemin=..%5C..%5C',
      '/api/contenu?racine=documents&chemin=/Projets/../../secret/motdepasse.txt',
      '/api/contenu?racine=documents&chemin=/notes.txt%00.png',
      '/api/contenu?racine=documents&chemin=/evasion/motdepasse.txt',
      '/api/dossier?racine=documents&chemin=/evasion',
      '/api/contenu?racine=documents&chemin=/.refile-corbeille/jete.txt',
      '/api/contenu?racine=../documents&chemin=/notes.txt',
      '/api/contenu?racine=documents&chemin=/notes.txt&chemin=/x',
    ];
    for (const url of essais) {
      const r = await c.get(url);
      assert.ok([400, 403, 404].includes(r.statut), `${url} → ${r.statut}`);
      assert.doesNotMatch(String(typeof r.donnees === 'string' ? r.donnees : JSON.stringify(r.donnees)), /jamais sortir/);
    }
  });

  test('liste : fichiers cachés, corbeille et liens sortants n’apparaissent pas', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    const r = await c.get('/api/dossier?racine=documents&chemin=/');
    assert.equal(r.statut, 200);
    const noms = r.donnees.elements.map((e) => e.nom).sort();
    assert.deepEqual(noms, ['image.svg', 'notes.txt', 'page.html', 'programme.exe', 'Projets'].sort());
    const projets = r.donnees.elements.find((e) => e.nom === 'Projets');
    assert.equal(projets.dossier, true);
    assert.equal(projets.enfants, 1);
  });

  test('un fichier HTML est servi en texte brut, dans un bac à sable', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    const r = await c.get('/api/contenu?racine=documents&chemin=/page.html', { brut: true });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-security-policy'), /sandbox/);
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  });

  test('SVG et exécutables partent en téléchargement, jamais affichés', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    for (const nom of ['image.svg', 'programme.exe']) {
      const r = await c.get(`/api/contenu?racine=documents&chemin=/${nom}`, { brut: true });
      assert.equal(r.headers.get('content-type'), 'application/octet-stream');
      assert.match(r.headers.get('content-disposition'), /^attachment;/);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    }
    const force = await c.get('/api/contenu?racine=documents&chemin=/notes.txt&telecharger=1', { brut: true });
    assert.match(force.headers.get('content-disposition'), /^attachment; filename="notes.txt"/);
  });

  test('requêtes Range pour le streaming', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    const r = await c.get('/api/contenu?racine=documents&chemin=/notes.txt', { brut: true, entetes: { range: 'bytes=2-5' } });
    assert.equal(r.status, 206);
    assert.equal(await r.text(), 'cdef');
    assert.equal(r.headers.get('content-range'), 'bytes 2-5/26');
  });

  test('zip : adresse à usage unique, liée à la session, contenu filtré', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    const p = await c.post('/api/zip', { elements: [{ racine: 'documents', chemin: '/Projets' }, { racine: 'documents', chemin: '/notes.txt' }] });
    assert.equal(p.statut, 200);
    const ticket = p.donnees.url.split('/').at(-1);
    assert.ok(Buffer.from(ticket, 'base64url').length >= 16);

    const voleur = client(app.url);
    await voleur.connecter('alice');
    assert.equal((await voleur.get(p.donnees.url, { brut: true })).status, 410);

    const r = await c.get(p.donnees.url, { brut: true });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/zip');
    const noms = (await import('./aide.js')).entreesZip(Buffer.from(await r.arrayBuffer()));
    assert.deepEqual(noms.sort(), ['Projets/', 'Projets/Lumen/', 'Projets/Lumen/brief.md', 'Projets/Lumen/logo.png', 'notes.txt'].sort());
    assert.equal((await c.get(p.donnees.url, { brut: true })).status, 410, 'deuxième usage refusé');
  });

  test('zip d’un dossier contenant un lien sortant : le lien est ignoré', async () => {
    const c = client(app.url);
    await c.connecter('admin');
    const p = await c.post('/api/zip', { elements: [{ racine: 'documents', chemin: '/' }] });
    const r = await c.get(p.donnees.url, { brut: true });
    const tampon = Buffer.from(await r.arrayBuffer());
    const noms = (await import('./aide.js')).entreesZip(tampon);
    assert.ok(noms.every((n) => !n.includes('evasion') && !n.includes('corbeille') && !n.includes('.cache')));
    assert.ok(!tampon.includes(Buffer.from('ne doit jamais sortir')));
  });

  test('fichiers temporaires de test bien en place', () => {
    assert.ok(fs.existsSync(path.join(app.tmp, 'secret', 'motdepasse.txt')));
  });
});
