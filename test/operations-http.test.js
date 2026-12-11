// Actions sur les fichiers par l'API : créer, renommer, déplacer, copier,
// corbeille. Droits exigés, règles qui suivent les éléments, rien d'écrasé,
// dossiers internes inaccessibles.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { ajouterDroit, client, creerArbre, creerUtilisateur, demarrer, lierDossier } from './aide.js';

const D = 'documents';

describe('actions sur les fichiers', () => {
  let app;
  let alice;
  let bob;
  const disque = (...segments) => path.join(app.tmp, 'docs', ...segments);
  const regles = (chemin) =>
    app.db.prepare('SELECT sujet_id, lire, ecrire FROM droits WHERE racine = ? AND chemin = ? ORDER BY sujet_id').all(D, chemin);

  before(async () => {
    app = await demarrer();
    await creerUtilisateur(app.db, 'admin', 'admin');
    alice = await creerUtilisateur(app.db, 'alice');
    bob = await creerUtilisateur(app.db, 'bob');
    creerArbre(app.tmp, {
      'docs/partage/a.txt': 'aaa',
      'docs/partage/sous/b.txt': 'bbb',
      'docs/partage/protege/secret.txt': 'secret',
      'docs/partage/mixte/ok.txt': 'ok',
      'docs/partage/mixte/cache/x.txt': 'x',
      'docs/lecture/c.txt': 'c',
      'docs/autre/d.txt': 'd',
      'medias/film.mkv': 'mkv',
    });
    ajouterDroit(app.db, D, '/partage', 'utilisateur', alice, { lire: true, ecrire: true, supprimer: true });
    ajouterDroit(app.db, D, '/partage/protege', 'utilisateur', alice, { lire: true });
    ajouterDroit(app.db, D, '/partage/mixte/cache', 'utilisateur', alice, {});
    ajouterDroit(app.db, D, '/lecture', 'utilisateur', alice, { lire: true });
    ajouterDroit(app.db, D, '/partage', 'utilisateur', bob, { lire: true });
    ajouterDroit(app.db, D, '/partage/sous', 'utilisateur', bob, { lire: true, ecrire: true });
    lierDossier(disque('autre'), disque('partage', 'lien'));
  });
  after(() => app.fermer());

  test('créer un dossier : droits, noms refusés, lecture seule', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const r = await a.post('/api/dossier/creer', { racine: D, chemin: '/partage', nom: 'Nouveau' });
    assert.equal(r.statut, 201);
    assert.equal(r.donnees.element.chemin, '/partage/Nouveau');
    assert.ok(fs.statSync(disque('partage', 'Nouveau')).isDirectory());
    assert.equal((await a.post('/api/dossier/creer', { racine: D, chemin: '/partage', nom: 'nouveau' })).statut, 409, 'casse ignorée');
    const libre = await a.post('/api/dossier/creer', { racine: D, chemin: '/partage', nom: 'Nouveau', libre: true });
    assert.equal(libre.donnees.element.nom, 'Nouveau (2)');

    for (const nom of ['..', 'a/b', 'a\\b', 'CON', 'fin.', ' espace', 'a:b', '.refile-corbeille', '.cache', 'x\u0000y']) {
      assert.equal((await a.post('/api/dossier/creer', { racine: D, chemin: '/partage', nom })).statut, 400, nom);
    }
    assert.equal((await a.post('/api/dossier/creer', { racine: D, chemin: '/lecture', nom: 'n' })).statut, 403, 'lecture seule pour alice');
    assert.equal((await a.post('/api/dossier/creer', { racine: D, chemin: '/autre', nom: 'n' })).statut, 404, 'invisible');
    assert.equal((await a.post('/api/dossier/creer', { racine: D, chemin: '/partage/../autre', nom: 'n' })).statut, 400);

    const admin = client(app.url);
    await admin.connecter('admin');
    const ro = await admin.post('/api/dossier/creer', { racine: 'medias', chemin: '/', nom: 'n' });
    assert.equal(ro.statut, 403, 'racine en lecture seule, même pour l’admin');
    assert.match(ro.donnees.erreur, /lecture seule/);
    const sansJeton = await admin.post('/api/dossier/creer', { racine: D, chemin: '/', nom: 'n' }, { entetes: { 'x-csrf-token': 'faux' } });
    assert.equal(sansJeton.statut, 403);
    assert.equal(fs.existsSync(disque('n')), false);
  });

  test('renommer : conflit refusé, règles et comptoir suivent', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    await a.post('/api/comptoir', { elements: [{ racine: D, chemin: '/partage/sous/b.txt' }] });
    const r = await a.post('/api/renommer', { racine: D, chemin: '/partage/sous', nom: 'dessous' });
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.element.chemin, '/partage/dessous');
    assert.equal(r.donnees.element.ancien, '/partage/sous');
    assert.ok(fs.existsSync(disque('partage', 'dessous', 'b.txt')));
    assert.deepEqual(regles('/partage/sous'), []);
    assert.deepEqual(regles('/partage/dessous'), [{ sujet_id: bob, lire: 1, ecrire: 1 }], 'la règle de bob a suivi');
    const comptoir = await a.get('/api/comptoir');
    assert.deepEqual(comptoir.donnees.elements.map((e) => e.chemin), ['/partage/dessous/b.txt']);
    assert.deepEqual(app.ctx.index.chercher('bbb').length, 0);
    assert.ok(app.ctx.index.chercher('dessous').some((x) => x.chemin === '/partage/dessous'), 'index à jour');

    assert.equal((await a.post('/api/renommer', { racine: D, chemin: '/partage/a.txt', nom: 'Dessous' })).statut, 409);
    assert.equal((await a.post('/api/renommer', { racine: D, chemin: '/partage/a.txt', nom: '../a.txt' })).statut, 400);
    assert.equal((await a.post('/api/renommer', { racine: D, chemin: '/', nom: 'x' })).statut, 400);
    assert.equal((await a.post('/api/renommer', { racine: D, chemin: '/lecture/c.txt', nom: 'z.txt' })).statut, 403);

    const b = client(app.url);
    await b.connecter('bob');
    assert.equal((await b.post('/api/renommer', { racine: D, chemin: '/partage/a.txt', nom: 'z.txt' })).statut, 403, 'bob ne fait que lire');
  });

  test('déplacer : « supprimer » sur tout le contenu, « écrire » à l’arrivée', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const protege = await a.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/protege' }], destination: { racine: D, chemin: '/partage/dessous' } });
    assert.equal(protege.statut, 403, 'une règle plus profonde retire « supprimer »');
    const mixte = await a.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/mixte' }], destination: { racine: D, chemin: '/partage/dessous' } });
    assert.equal(mixte.statut, 403, 'contient un dossier qu’alice ne voit pas');
    const versLecture = await a.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/a.txt' }], destination: { racine: D, chemin: '/lecture' } });
    assert.equal(versLecture.statut, 403);

    const ok = await a.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/a.txt' }], destination: { racine: D, chemin: '/partage/dessous' } });
    assert.equal(ok.statut, 200);
    assert.equal(ok.donnees.resultats[0].chemin, '/partage/dessous/a.txt');
    assert.equal(fs.existsSync(disque('partage', 'a.txt')), false);
    // « Annuler » : retour à l'emplacement d'origine, avec son nom.
    const retour = await a.post('/api/deplacer', {
      elements: [{ racine: D, chemin: '/partage/dessous/a.txt', nom: 'a.txt' }],
      destination: { racine: D, chemin: '/partage' },
    });
    assert.equal(retour.donnees.resultats[0].chemin, '/partage/a.txt');

    fs.writeFileSync(disque('partage', 'b.txt'), 'autre b');
    const conflit = await a.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/b.txt' }], destination: { racine: D, chemin: '/partage/dessous' } });
    assert.equal(conflit.donnees.resultats[0].nom, 'b (2).txt', 'rien n’est écrasé');
    assert.equal(fs.readFileSync(disque('partage', 'dessous', 'b.txt'), 'utf8'), 'bbb');

    const memeEndroit = await a.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/a.txt' }], destination: { racine: D, chemin: '/partage' } });
    assert.equal(memeEndroit.donnees.ignores.length, 1);
    const dansLuiMeme = await a.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/dessous' }], destination: { racine: D, chemin: '/partage/dessous' } });
    assert.equal(dansLuiMeme.statut, 400);
    const lien = await a.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/lien' }], destination: { racine: D, chemin: '/partage/dessous' } });
    assert.equal(lien.statut, 404, 'lien vers un dossier invisible pour alice');

    const admin = client(app.url);
    await admin.connecter('admin');
    const lienAdmin = await admin.post('/api/deplacer', { elements: [{ racine: D, chemin: '/partage/lien' }], destination: { racine: D, chemin: '/' } });
    assert.equal(lienAdmin.statut, 200);
    assert.ok(fs.lstatSync(disque('lien')).isSymbolicLink(), 'le lien est déplacé, pas sa cible');
    assert.ok(fs.existsSync(disque('autre', 'd.txt')));
    const versMedias = await admin.post('/api/deplacer', { elements: [{ racine: D, chemin: '/autre/d.txt' }], destination: { racine: 'medias', chemin: '/' } });
    assert.equal(versMedias.statut, 403);
  });

  test('copier : seul le lisible est copié, quota vérifié', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const r = await a.post('/api/copier', { elements: [{ racine: D, chemin: '/partage/mixte' }], destination: { racine: D, chemin: '/partage/dessous' } });
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.resultats[0].chemin, '/partage/dessous/mixte');
    assert.ok(fs.existsSync(disque('partage', 'dessous', 'mixte', 'ok.txt')));
    assert.equal(fs.existsSync(disque('partage', 'dessous', 'mixte', 'cache')), false, 'le dossier invisible n’est pas copié');
    const encore = await a.post('/api/copier', { elements: [{ racine: D, chemin: '/partage/a.txt' }], destination: { racine: D, chemin: '/partage' } });
    assert.equal(encore.donnees.resultats[0].nom, 'a (2).txt');
    assert.equal((await a.post('/api/copier', { elements: [{ racine: D, chemin: '/partage/dessous' }], destination: { racine: D, chemin: '/partage/dessous/mixte' } })).statut, 400);
    assert.equal((await a.post('/api/copier', { elements: [{ racine: D, chemin: '/autre/d.txt' }], destination: { racine: D, chemin: '/partage' } })).statut, 404);

    const quota = await a.get('/api/compte/quota');
    assert.equal(quota.donnees.quota.utilise, 5, 'ok.txt (2) + a.txt (3)');
    app.db.prepare('UPDATE utilisateurs SET quota_octets = 6 WHERE id = ?').run(alice);
    const depasse = await a.post('/api/copier', { elements: [{ racine: D, chemin: '/partage/a.txt' }], destination: { racine: D, chemin: '/partage' } });
    assert.equal(depasse.statut, 413);
    assert.match(depasse.donnees.erreur, /Quota dépassé/);
    app.db.prepare('UPDATE utilisateurs SET quota_octets = NULL WHERE id = ?').run(alice);
  });

  test('corbeille : invisible, restaurée avec ses règles, puis supprimée', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const r = await a.post('/api/corbeille', {
      elements: [
        { racine: D, chemin: '/partage/dessous' },
        { racine: D, chemin: '/partage/dessous/b.txt' },
      ],
    });
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.supprimes.length, 1, 'le contenu part avec son dossier');
    const id = r.donnees.supprimes[0].id;
    assert.equal(fs.existsSync(disque('partage', 'dessous')), false);
    assert.ok(fs.existsSync(disque('.refile-corbeille', String(id), 'dessous', 'b.txt')));
    assert.deepEqual(regles(`/.refile-corbeille/${id}/dessous`).length, 1, 'la règle attend la restauration');
    assert.equal(app.ctx.index.chercher('dessous').length, 0);

    for (const chemin of ['/.refile-corbeille', `/.refile-corbeille/${id}/dessous/b.txt`, '/.REFILE-CORBEILLE', '/.refile-envois']) {
      assert.equal((await a.get(`/api/dossier?racine=${D}&chemin=${encodeURIComponent(chemin)}`)).statut, 404, chemin);
      assert.equal((await a.get(`/api/contenu?racine=${D}&chemin=${encodeURIComponent(chemin)}`)).statut, 404, chemin);
    }
    const admin = client(app.url);
    await admin.connecter('admin');
    const racine = await admin.get(`/api/dossier?racine=${D}&chemin=/`);
    assert.ok(!racine.donnees.elements.some((e) => e.nom.startsWith('.refile')), 'jamais listée');

    const liste = await a.get('/api/corbeille');
    assert.deepEqual(liste.donnees.elements.map((e) => [e.id, e.chemin]), [[id, '/partage/dessous']]);
    const b = client(app.url);
    await b.connecter('bob');
    assert.deepEqual((await b.get('/api/corbeille')).donnees.elements, [], 'bob ne pouvait pas supprimer');
    assert.equal((await b.post('/api/corbeille/restaurer', { ids: [id] })).statut, 404);

    const restaure = await a.post('/api/corbeille/restaurer', { ids: [id] });
    assert.equal(restaure.statut, 200);
    assert.equal(restaure.donnees.restaures[0].chemin, '/partage/dessous');
    assert.ok(fs.existsSync(disque('partage', 'dessous', 'b.txt')));
    assert.deepEqual(regles('/partage/dessous'), [{ sujet_id: bob, lire: 1, ecrire: 1 }]);
    assert.equal(fs.existsSync(disque('.refile-corbeille', String(id))), false);

    assert.equal((await a.post('/api/corbeille', { elements: [{ racine: D, chemin: '/partage/protege' }] })).statut, 403);
    assert.equal((await a.post('/api/corbeille', { elements: [{ racine: D, chemin: '/lecture/c.txt' }] })).statut, 403);

    // Le dossier d'origine a disparu : il est recréé.
    const fichier = (await a.post('/api/corbeille', { elements: [{ racine: D, chemin: '/partage/dessous/b.txt' }] })).donnees.supprimes[0].id;
    const dossier = (await a.post('/api/corbeille', { elements: [{ racine: D, chemin: '/partage/dessous' }] })).donnees.supprimes[0].id;
    const recree = await a.post('/api/corbeille/restaurer', { ids: [fichier] });
    assert.equal(recree.donnees.restaures[0].chemin, '/partage/dessous/b.txt');
    assert.equal(fs.readFileSync(disque('partage', 'dessous', 'b.txt'), 'utf8'), 'bbb');

    const efface = await a.post('/api/corbeille/supprimer', { ids: [dossier] });
    assert.deepEqual(efface.donnees.supprimes, [dossier]);
    assert.equal(fs.existsSync(disque('.refile-corbeille', String(dossier))), false);
    assert.deepEqual(regles(`/.refile-corbeille/${dossier}/dessous`), [], 'ses règles disparaissent avec lui');
    assert.equal((await a.post('/api/corbeille/supprimer', { ids: ['1'] })).statut, 400);
  });

  test('purge : la corbeille se vide après REFILE_CORBEILLE_JOURS', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const id = (await a.post('/api/corbeille', { elements: [{ racine: D, chemin: '/partage/a (2).txt' }] })).donnees.supprimes[0].id;
    app.db.prepare('UPDATE corbeille SET supprime_le = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, id);
    assert.equal(await app.ctx.operations.purgerCorbeille(), 1);
    assert.equal(fs.existsSync(disque('.refile-corbeille', String(id))), false);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM corbeille WHERE id = ?').get(id).n, 0);
  });
});
