// Explorateur par l'API : droits appliqués à la liste, à la recherche, au
// comptoir et aux contenus ; double authentification TOTP.

import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { generate } from 'otplib';

import { MDP, ajouterDroit, client, creerArbre, creerUtilisateur, demarrer, lierDossier } from './aide.js';

describe('droits appliqués par l’API', () => {
  let app;
  let alice;
  before(async () => {
    app = await demarrer();
    await creerUtilisateur(app.db, 'admin', 'admin');
    alice = await creerUtilisateur(app.db, 'alice');
    creerArbre(app.tmp, {
      'docs/public/rapport.pdf': 'pdf',
      'docs/public/Noël en famille.txt': 'noel',
      'docs/prive/salaires.xlsx': 'secret',
      'docs/famille/2026/Noël/photo.jpg': 'jpg',
      'docs/famille/2025/autre.jpg': 'jpg',
      'medias/film.mkv': 'mkv',
    });
    ajouterDroit(app.db, 'documents', '/public', 'utilisateur', alice, { lire: true });
    ajouterDroit(app.db, 'documents', '/famille/2026/Noël', 'utilisateur', alice, { lire: true });
    // Raccourci interne vers un dossier interdit : ne doit rien ouvrir.
    lierDossier(path.join(app.tmp, 'docs', 'prive'), path.join(app.tmp, 'docs', 'public', 'raccourci'));
    await app.ctx.index.reindexer();
  });
  after(() => app.fermer());

  test('racines : seules celles où l’on peut aller', async () => {
    const c = client(app.url);
    await c.connecter('alice');
    const r = await c.get('/api/racines');
    assert.deepEqual(r.donnees.racines.map((x) => x.id), ['documents']);
    assert.equal(r.donnees.racines[0].droits.lire, false, 'racine traversable, pas lisible');
  });

  test('traversée : seuls les passages vers les dossiers autorisés', async () => {
    const c = client(app.url);
    await c.connecter('alice');
    const racine = await c.get('/api/dossier?racine=documents&chemin=/');
    assert.deepEqual(racine.donnees.elements.map((e) => e.nom).sort(), ['famille', 'public']);
    const famille = await c.get('/api/dossier?racine=documents&chemin=/famille');
    assert.deepEqual(famille.donnees.elements.map((e) => e.nom), ['2026']);
    const noel = await c.get('/api/dossier?racine=documents&chemin=/famille/2026/Noël');
    assert.equal(noel.donnees.droits.lire, true);
    assert.equal(noel.donnees.droits.herite, '/famille/2026/Noël');
    assert.deepEqual(noel.donnees.elements.map((e) => e.nom), ['photo.jpg']);
  });

  test('dossier ou fichier interdit : 404, même par un lien interne', async () => {
    const c = client(app.url);
    await c.connecter('alice');
    for (const url of [
      '/api/dossier?racine=documents&chemin=/prive',
      '/api/contenu?racine=documents&chemin=/prive/salaires.xlsx',
      '/api/dossier?racine=documents&chemin=/famille/2025',
      '/api/contenu?racine=documents&chemin=/public/raccourci/salaires.xlsx',
      '/api/dossier?racine=documents&chemin=/public/raccourci',
      '/api/dossier?racine=medias&chemin=/',
    ]) {
      const r = await c.get(url);
      assert.equal(r.statut, 404, url);
    }
    const liste = await c.get('/api/dossier?racine=documents&chemin=/public');
    assert.ok(!liste.donnees.elements.some((e) => e.nom === 'raccourci'));
  });

  test('recherche : accents ignorés, résultats filtrés par les droits', async () => {
    const admin = client(app.url);
    await admin.connecter('admin');
    const tout = await admin.get('/api/recherche?q=noel');
    assert.ok(tout.donnees.resultats.length >= 2);

    const c = client(app.url);
    await c.connecter('alice');
    const r = await c.get('/api/recherche?q=noel');
    for (const res of r.donnees.resultats) {
      assert.ok(res.chemin.startsWith('/public') || res.chemin.startsWith('/famille/2026/Noël'), res.chemin);
    }
    assert.ok(r.donnees.resultats.some((x) => x.nom === 'Noël en famille.txt'));
    const salaires = await c.get('/api/recherche?q=salaires');
    assert.equal(salaires.donnees.resultats.length, 0);
    const injection = await c.get('/api/recherche?q=' + encodeURIComponent('") OR nom:* --'));
    assert.equal(injection.statut, 200);
  });

  test('comptoir : on ne pose que ce qu’on peut lire, il suit l’utilisateur', async () => {
    const c = client(app.url);
    await c.connecter('alice');
    await c.post('/api/comptoir/vider', {});
    const refus = await c.post('/api/comptoir', { elements: [{ racine: 'documents', chemin: '/prive/salaires.xlsx' }] });
    assert.equal(refus.statut, 404);
    const ok = await c.post('/api/comptoir', {
      elements: [
        { racine: 'documents', chemin: '/public/rapport.pdf' },
        { racine: 'documents', chemin: '/famille/2026/Noël/photo.jpg' },
      ],
    });
    assert.equal(ok.statut, 200);
    assert.deepEqual(ok.donnees.elements.map((e) => [e.nom, e.origine]), [['rapport.pdf', 'public'], ['photo.jpg', 'Noël']]);

    const autreAppareil = client(app.url);
    await autreAppareil.connecter('alice');
    assert.equal((await autreAppareil.get('/api/comptoir')).donnees.elements.length, 2);

    // Droit retiré : l'élément quitte le comptoir.
    app.db.prepare("DELETE FROM droits WHERE chemin = '/public'").run();
    const apres = await c.get('/api/comptoir');
    assert.deepEqual(apres.donnees.elements.map((e) => e.nom), ['photo.jpg']);
    ajouterDroit(app.db, 'documents', '/public', 'utilisateur', alice, { lire: true });

    const retire = await c.post('/api/comptoir/retirer', { elements: [{ racine: 'documents', chemin: '/famille/2026/Noël/photo.jpg' }] });
    assert.equal(retire.donnees.elements.length, 0);
  });

  test('zip refusé si un élément est interdit', async () => {
    const c = client(app.url);
    await c.connecter('alice');
    const r = await c.post('/api/zip', { elements: [{ racine: 'documents', chemin: '/public' }, { racine: 'documents', chemin: '/prive' }] });
    assert.equal(r.statut, 404);
  });
});

describe('double authentification', () => {
  let app;
  before(async () => {
    app = await demarrer();
    await creerUtilisateur(app.db, 'bob');
  });
  after(() => app.fermer());

  test('activation, connexion avec code, code rejoué refusé, désactivation', async () => {
    const c = client(app.url);
    await c.connecter('bob');
    const prep = await c.post('/api/compte/totp/preparer', {});
    assert.equal(prep.statut, 200);
    assert.match(prep.donnees.uri, /^otpauth:\/\/totp\//);
    const secret = prep.donnees.secret;
    const enBase = app.db.prepare("SELECT totp_secret_chiffre FROM utilisateurs WHERE identifiant = 'bob'").get();
    assert.ok(!enBase.totp_secret_chiffre.includes(secret), 'secret chiffré en base');

    assert.equal((await c.post('/api/compte/totp/activer', { code: '000000' })).statut, 400);
    const code = await generate({ secret });
    const act = await c.post('/api/compte/totp/activer', { code });
    assert.equal(act.statut, 200);
    assert.equal(act.donnees.utilisateur.totp, true);

    const d = client(app.url);
    const sansCode = await d.connecter('bob');
    assert.equal(sansCode.statut, 401);
    assert.equal(sansCode.donnees.totp, true);
    const rejoue = await d.post('/api/connexion', { identifiant: 'bob', mot_de_passe: MDP, code });
    assert.equal(rejoue.statut, 401, 'le code déjà utilisé à l’activation est refusé');

    // Code du pas suivant (accepté grâce à la tolérance d'un pas).
    const suivant = await generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 });
    const ok = await d.post('/api/connexion', { identifiant: 'bob', mot_de_passe: MDP, code: suivant });
    assert.equal(ok.statut, 200);

    const off = await d.post('/api/compte/totp/desactiver', { mot_de_passe: MDP });
    assert.equal(off.donnees.utilisateur.totp, false);
  });

  test('changement de mot de passe : ancien vérifié, autres sessions fermées', async () => {
    const a = client(app.url);
    const b = client(app.url);
    await a.connecter('bob');
    await b.connecter('bob');
    const faux = await a.post('/api/compte/mot-de-passe', { actuel: 'pas-le-bon-mdp', nouveau: 'nouveau-mot-de-passe' });
    assert.equal(faux.statut, 400);
    const ok = await a.post('/api/compte/mot-de-passe', { actuel: MDP, nouveau: 'nouveau-mot-de-passe' });
    assert.equal(ok.statut, 200);
    assert.equal((await b.get('/api/racines')).statut, 401, 'l’autre session est fermée');
    assert.equal((await a.get('/api/racines')).statut, 200, 'la session courante reste ouverte');
  });
});
