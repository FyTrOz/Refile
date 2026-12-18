// Consulter et modifier un fichier texte par l'API : droits, version (conflit),
// fichiers trop gros, binaires ou non UTF-8, réécriture sur place, journal.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { ajouterDroit, client, creerArbre, creerUtilisateur, demarrer } from './aide.js';
import { MAX_EDITION } from '../src/services/textes.js';

const D = 'documents';
const q = (chemin, extra = '') => `/api/texte?racine=${D}&chemin=${encodeURIComponent(chemin)}${extra}`;

describe('fichiers texte', () => {
  let app;
  let alice;
  const disque = (...s) => path.join(app.tmp, 'docs', ...s);

  before(async () => {
    app = await demarrer();
    await creerUtilisateur(app.db, 'admin', 'admin');
    alice = await creerUtilisateur(app.db, 'alice');
    await creerUtilisateur(app.db, 'bob');
    creerArbre(app.tmp, {
      'docs/serveur/compose.yml': 'services:\n  refile:\n    image: refile\n',
      'docs/serveur/windows.ini': '[a]\r\nb=1\r\nc=2\r\n',
      'docs/serveur/bom.json': '\uFEFF{"a": 1}\n',
      'docs/serveur/latin.txt': 'x',
      'docs/serveur/base.sqlite': 'x',
      'docs/serveur/gros.log': 'x',
      'docs/lecture/notes.md': '# Notes\n',
    });
    fs.writeFileSync(disque('serveur', 'latin.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    fs.writeFileSync(disque('serveur', 'base.sqlite'), Buffer.concat([Buffer.from('SQLite format 3\u0000'), Buffer.alloc(64)]));
    fs.writeFileSync(disque('serveur', 'gros.log'), `${'ligne de journal\n'.repeat(Math.ceil((MAX_EDITION + 4096) / 17))}derniere ligne\n`);
    ajouterDroit(app.db, D, '/serveur', 'utilisateur', alice, { lire: true, ecrire: true });
    ajouterDroit(app.db, D, '/lecture', 'utilisateur', alice, { lire: true });
  });
  after(() => app.fermer());

  test('lire : contenu, version, fins de ligne et BOM', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const r = await a.get(q('/serveur/compose.yml'));
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.sorte, 'texte');
    assert.equal(r.donnees.contenu, 'services:\n  refile:\n    image: refile\n');
    assert.match(r.donnees.version, /^[0-9a-f]{24}$/);
    assert.equal(r.donnees.modifiable, true);
    assert.equal(r.donnees.finLigne, 'lf');

    const w = await a.get(q('/serveur/windows.ini'));
    assert.equal(w.donnees.finLigne, 'crlf');
    assert.equal(w.donnees.contenu, '[a]\nb=1\nc=2\n', 'le client reçoit des \\n');

    const b = await a.get(q('/serveur/bom.json'));
    assert.equal(b.donnees.bom, true);
    assert.equal(b.donnees.contenu, '{"a": 1}\n');
  });

  test('enregistrer : sur place, journal, version suivante', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const avant = fs.statSync(disque('serveur', 'compose.yml'));
    const { donnees } = await a.get(q('/serveur/compose.yml'));
    const nouveau = 'services:\n  refile:\n    image: refile:2\n';
    const r = await a.requete('PUT', '/api/texte', { corps: { racine: D, chemin: '/serveur/compose.yml', contenu: nouveau, version: donnees.version } });
    assert.equal(r.statut, 200, JSON.stringify(r.donnees));
    assert.equal(fs.readFileSync(disque('serveur', 'compose.yml'), 'utf8'), nouveau);
    assert.equal(fs.statSync(disque('serveur', 'compose.yml')).ino, avant.ino, 'même inode');
    assert.notEqual(r.donnees.version, donnees.version);
    const ligne = app.db.prepare("SELECT * FROM journal WHERE action = 'modification' ORDER BY id DESC LIMIT 1").get();
    assert.equal(ligne.chemin, '/serveur/compose.yml');
    assert.equal(ligne.utilisateur_id, alice);

    // Même version renvoyée une seconde fois : conflit, rien d'écrit.
    const encore = await a.requete('PUT', '/api/texte', { corps: { racine: D, chemin: '/serveur/compose.yml', contenu: 'autre\n', version: donnees.version } });
    assert.equal(encore.statut, 409);
    assert.equal(encore.donnees.conflit, true);
    assert.equal(encore.donnees.contenu, nouveau);
    assert.equal(encore.donnees.version, r.donnees.version);
    assert.equal(encore.donnees.par.nom, 'alice');
    assert.equal(fs.readFileSync(disque('serveur', 'compose.yml'), 'utf8'), nouveau);

    // Écraser : renvoyer la version du disque.
    const force = await a.requete('PUT', '/api/texte', { corps: { racine: D, chemin: '/serveur/compose.yml', contenu: 'autre\n', version: encore.donnees.version } });
    assert.equal(force.statut, 200);
    assert.equal(fs.readFileSync(disque('serveur', 'compose.yml'), 'utf8'), 'autre\n');
  });

  test('modifié hors de Refile : conflit sans auteur', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const { donnees } = await a.get(q('/serveur/windows.ini'));
    fs.writeFileSync(disque('serveur', 'windows.ini'), '[a]\r\nb=3\r\n');
    const r = await a.requete('PUT', '/api/texte', { corps: { racine: D, chemin: '/serveur/windows.ini', contenu: 'x', version: donnees.version } });
    assert.equal(r.statut, 409);
    assert.equal(r.donnees.par, null);
    assert.equal(r.donnees.contenu, '[a]\nb=3\n');
  });

  test('droits : lecture seule, invisible, CSRF', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const l = await a.get(q('/lecture/notes.md'));
    assert.equal(l.statut, 200);
    assert.equal(l.donnees.modifiable, false);
    assert.match(l.donnees.raison, /pas le droit/);
    const refus = await a.requete('PUT', '/api/texte', { corps: { racine: D, chemin: '/lecture/notes.md', contenu: 'x', version: l.donnees.version } });
    assert.equal(refus.statut, 403);
    assert.equal(fs.readFileSync(disque('lecture', 'notes.md'), 'utf8'), '# Notes\n');

    const b = client(app.url);
    await b.connecter('bob');
    assert.equal((await b.get(q('/serveur/compose.yml'))).statut, 404);
    const cache = await b.requete('PUT', '/api/texte', { corps: { racine: D, chemin: '/serveur/compose.yml', contenu: 'x', version: 'a'.repeat(24) } });
    assert.equal(cache.statut, 404);

    const sansJeton = await a.requete('PUT', '/api/texte', {
      corps: { racine: D, chemin: '/serveur/compose.yml', contenu: 'x', version: 'a'.repeat(24) },
      entetes: { 'x-csrf-token': 'faux' },
    });
    assert.equal(sansJeton.statut, 403);
  });

  test('binaire, non UTF-8, trop gros', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    const bin = await a.get(q('/serveur/base.sqlite'));
    assert.equal(bin.donnees.sorte, 'binaire');
    assert.equal(bin.donnees.modifiable, false);
    assert.match(bin.donnees.octets.ascii, /^SQLite format 3\./);

    const latin = await a.get(q('/serveur/latin.txt'));
    assert.equal(latin.donnees.encodage, 'windows-1252');
    assert.equal(latin.donnees.contenu, 'café\n');
    assert.equal(latin.donnees.modifiable, false);
    const refus = await a.requete('PUT', '/api/texte', { corps: { racine: D, chemin: '/serveur/latin.txt', contenu: 'x', version: latin.donnees.version } });
    assert.equal(refus.statut, 403, 'un fichier non UTF-8 ne se réécrit pas');

    const debut = await a.get(q('/serveur/gros.log'));
    assert.equal(debut.donnees.sorte, 'extrait');
    assert.equal(debut.donnees.modifiable, false);
    assert.ok(debut.donnees.contenu.startsWith('ligne de journal\n'));
    const fin = await a.get(q('/serveur/gros.log', '&partie=fin'));
    assert.ok(fin.donnees.contenu.endsWith('derniere ligne\n'));
    assert.ok(fin.donnees.contenu.startsWith('ligne de journal\n'), 'pas de ligne coupée');

    const { donnees } = await a.get(q('/serveur/compose.yml'));
    const enorme = await a.requete('PUT', '/api/texte', {
      corps: { racine: D, chemin: '/serveur/compose.yml', contenu: 'x'.repeat(MAX_EDITION + 1), version: donnees.version },
    });
    assert.equal(enorme.statut, 413);
  });
});
