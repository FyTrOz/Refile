// Donner accès depuis la fiche de détails, à n'importe quelle profondeur :
// une règle posée sur un fichier enfoui l'ouvre à ce compte (les dossiers qui
// y mènent ne montrent que ce chemin), la fiche la liste et la retire ; un
// utilisateur qui peut partager refile ce même fichier par un lien nominatif.
// La liste des liens de l'auteur donne aussi la date de révocation.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { ajouterDroit, client, creerArbre, creerUtilisateur, demarrer } from './aide.js';

const D = 'documents';
const PROFOND = '/appdata/qbittorrent2/config/categories.json';

describe('donner accès à un élément profond', () => {
  let app;
  let admin;
  let alice;
  let bob;
  let aliceId;
  let bobId;

  before(async () => {
    app = await demarrer();
    await creerUtilisateur(app.db, 'admin', 'admin');
    aliceId = await creerUtilisateur(app.db, 'alice');
    bobId = await creerUtilisateur(app.db, 'bob');
    creerArbre(app.tmp, {
      'docs/appdata/qbittorrent2/config/categories.json': '{"films":{}}',
      'docs/appdata/qbittorrent2/config/qBittorrent.conf': 'secret',
      'docs/appdata/autre/a.txt': 'a',
    });
    admin = client(app.url);
    await admin.connecter('admin');
    alice = client(app.url);
    await alice.connecter('alice');
    bob = client(app.url);
    await bob.connecter('bob');
  });
  after(() => app.fermer());

  const details = (c, chemin) => c.get(`/api/details?racine=${D}&chemin=${encodeURIComponent(chemin)}&complet=1`);
  const dossier = (c, chemin) => c.get(`/api/dossier?racine=${D}&chemin=${encodeURIComponent(chemin)}`);

  test("l'administrateur pose une règle sur un fichier enfoui : il s'ouvre, et lui seul", async () => {
    assert.equal((await details(alice, PROFOND)).statut, 404, 'rien avant la règle');

    const r = await admin.requete('PUT', '/api/admin/droits', {
      corps: { racine: D, chemin: PROFOND, sujet: { type: 'utilisateur', id: aliceId }, lire: true, ecrire: false, supprimer: false, partager: true },
    });
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.chemin, PROFOND);

    // La fiche de l'administrateur montre la règle posée ici et le compte dans « Qui y a accès ».
    const fiche = await details(admin, PROFOND);
    const regle = fiche.donnees.regles.find((x) => x.sujet.id === aliceId);
    assert.ok(regle, 'règle listée');
    assert.equal(regle.herite, false);
    assert.ok(fiche.donnees.acces.some((a) => a.compte.id === aliceId && a.lire && a.partager));

    // Alice lit le fichier et suit le chemin, sans voir ses voisins.
    const sienne = await details(alice, PROFOND);
    assert.equal(sienne.statut, 200);
    assert.equal(sienne.donnees.droits.lire, true);
    assert.equal(sienne.donnees.droits.herite, PROFOND);
    assert.deepEqual((await dossier(alice, '/appdata')).donnees.elements.map((e) => e.nom), ['qbittorrent2']);
    assert.deepEqual((await dossier(alice, '/appdata/qbittorrent2/config')).donnees.elements.map((e) => e.nom), ['categories.json']);
    assert.equal((await alice.get(`/api/contenu?racine=${D}&chemin=${encodeURIComponent(PROFOND)}`)).statut, 200);
    assert.notEqual((await alice.get(`/api/contenu?racine=${D}&chemin=${encodeURIComponent('/appdata/qbittorrent2/config/qBittorrent.conf')}`)).statut, 200);
    assert.equal((await details(bob, PROFOND)).statut, 404, 'Bob ne voit toujours rien');

    // Retirer la règle depuis la fiche referme l'accès.
    const retrait = await admin.requete('DELETE', `/api/admin/droits/${regle.id}`);
    assert.equal(retrait.statut, 200);
    assert.equal((await details(alice, PROFOND)).statut, 404);
  });

  test('qui peut partager refile un fichier profond à un compte, puis le retrouve dans ses liens', async () => {
    ajouterDroit(app.db, D, '/appdata', 'utilisateur', aliceId, { lire: true, partager: true });
    const r = await alice.post('/api/partages', { elements: [{ racine: D, chemin: PROFOND }], pour: [{ type: 'utilisateur', id: bobId }] });
    assert.equal(r.statut, 201);
    const p = r.donnees.partage;
    assert.deepEqual(p.elements.map((e) => e.chemin), [PROFOND]);
    assert.deepEqual(p.comptes.map((c) => c.id), [bobId]);

    const recus = await bob.get('/api/partages/recus');
    assert.ok(JSON.stringify(recus.donnees).includes('categories.json'), 'dans « Partagés avec moi »');

    // La liste des liens donne de quoi afficher le détail, révocation comprise.
    const avant = Date.now();
    assert.equal((await alice.requete('DELETE', `/api/partages/${p.id}`)).statut, 200);
    const liste = (await alice.get('/api/partages')).donnees.partages;
    const revoque = liste.find((x) => x.id === p.id);
    assert.equal(revoque.statut, 'revoque');
    assert.ok(revoque.revoque >= avant, 'date de révocation');
    for (const cle of ['url', 'cree', 'expire', 'max', 'telechargements', 'vues', 'protege', 'apercu', 'emails', 'comptes', 'elements']) {
      assert.ok(cle in revoque, cle);
    }
  });
});
