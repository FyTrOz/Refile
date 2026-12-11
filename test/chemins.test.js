// Confinement des chemins : traversée, liens symboliques, noms malveillants.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import {
  ErreurChemin,
  Racines,
  estDans,
  normaliserChemin,
  resoudre,
  validerNomCreation,
  validerSegment,
} from '../src/securite/chemins.js';
import { creerArbre, dossierTemporaire, lierDossier, lierFichier } from './aide.js';

function refuse(fn, statut) {
  assert.throws(fn, (e) => e instanceof ErreurChemin && (statut === undefined || e.statut === statut));
}

describe('normaliserChemin', () => {
  test('accepte et normalise les chemins relatifs', () => {
    assert.equal(normaliserChemin(''), '/');
    assert.equal(normaliserChemin(undefined), '/');
    assert.equal(normaliserChemin('/'), '/');
    assert.equal(normaliserChemin('a/b/'), '/a/b');
    assert.equal(normaliserChemin('//a///b'), '/a/b');
    assert.equal(normaliserChemin('/Noël en famille/photo 1.jpg'), '/Noël en famille/photo 1.jpg');
    assert.equal(normaliserChemin('/..foo/bar..'), '/..foo/bar..');
  });

  test('refuse la remontée de dossier sous toutes ses formes', () => {
    for (const brut of ['..', '/..', '/a/../../etc', '../etc/passwd', 'a/./b', '/a/..', './a']) {
      refuse(() => normaliserChemin(brut));
    }
  });

  test('refuse les séparateurs Windows, octets nuls et caractères de contrôle', () => {
    for (const brut of ['a\\..\\b', '\\\\serveur\\partage', 'a\u0000.txt', 'a\nb', 'a\u001bb', 'a\u007fb']) {
      refuse(() => normaliserChemin(brut));
    }
  });

  test("refuse les types inattendus et l'accès direct à la corbeille", () => {
    refuse(() => normaliserChemin(['a']));
    refuse(() => normaliserChemin({ chemin: '/a' }));
    refuse(() => normaliserChemin('/.refile-corbeille/x'), 404);
    refuse(() => normaliserChemin('/.REFILE-CORBEILLE'), 404);
    refuse(() => normaliserChemin(`/${'a'.repeat(5000)}`));
  });

  test('un chemin « absolu » du client reste relatif à la racine', () => {
    assert.equal(normaliserChemin('/etc/passwd'), '/etc/passwd');
  });
});

describe('noms', () => {
  test('validerSegment refuse les noms dangereux', () => {
    for (const nom of ['', '.', '..', 'a/b', 'a\\b', 'a\u0000', 'x'.repeat(256)]) refuse(() => validerSegment(nom));
    assert.equal(validerSegment('rapport final.pdf'), 'rapport final.pdf');
  });

  test('validerNomCreation refuse les noms réservés ou invalides sous Windows', () => {
    for (const nom of ['CON', 'con.txt', 'AUX', 'nul.tar.gz', 'COM1', 'lpt9.log', 'a<b', 'a:b', 'a"b', 'a|b', 'a?b', 'a*b', 'fin.', 'fin ', ' debut', '.refile-corbeille']) {
      refuse(() => validerNomCreation(nom));
    }
    assert.equal(validerNomCreation('Console.txt'), 'Console.txt');
    assert.equal(validerNomCreation('Noël'), 'Noël');
  });
});

describe('estDans', () => {
  const base = path.resolve('/srv/racine');
  test('distingue un vrai sous-chemin d’un voisin au nom proche', () => {
    assert.ok(estDans(base, base));
    assert.ok(estDans(base, path.join(base, 'a', 'b')));
    assert.ok(estDans(base, path.join(base, '..foo')));
    assert.ok(!estDans(base, path.resolve('/srv/racine-voisine')));
    assert.ok(!estDans(base, path.resolve('/srv')));
    assert.ok(!estDans(base, path.resolve('/etc/passwd')));
  });
});

describe('resoudre (disque réel)', () => {
  let tmp;
  let racine;
  let fichierLie = false;

  before(async () => {
    tmp = dossierTemporaire();
    creerArbre(tmp, {
      'racine/public/a.txt': 'a',
      'racine/prive/b.txt': 'b',
      'racine/.refile-corbeille/jete.txt': 'x',
      'dehors/secret.txt': 'secret',
    });
    lierDossier(path.join(tmp, 'dehors'), path.join(tmp, 'racine', 'evasion'));
    lierDossier(path.join(tmp, 'racine', 'prive'), path.join(tmp, 'racine', 'public', 'raccourci'));
    lierDossier(path.join(tmp, 'racine', '.refile-corbeille'), path.join(tmp, 'racine', 'vers-corbeille'));
    fichierLie = lierFichier(path.join(tmp, 'dehors', 'secret.txt'), path.join(tmp, 'racine', 'secret-lie.txt'));
    const racines = await new Racines([{ id: 'r', nom: 'R', chemin: path.join(tmp, 'racine'), lectureSeule: false }]).initialiser();
    racine = racines.get('r');
  });

  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  test('résout un fichier normal', async () => {
    const { reel, cheminReel } = await resoudre(racine, '/public/a.txt');
    assert.equal(fs.readFileSync(reel, 'utf8'), 'a');
    assert.equal(cheminReel, '/public/a.txt');
  });

  test('refuse un lien symbolique de dossier qui sort de la racine', async () => {
    await assert.rejects(resoudre(racine, '/evasion/secret.txt'), (e) => e.statut === 403);
    await assert.rejects(resoudre(racine, '/evasion'), (e) => e.statut === 403);
  });

  test('refuse un lien symbolique de fichier qui sort de la racine', async (t) => {
    if (!fichierLie) t.skip('liens symboliques de fichier non autorisés sur ce système');
    else await assert.rejects(resoudre(racine, '/secret-lie.txt'), (e) => e.statut === 403);
  });

  test('un lien interne expose son chemin réel (pour vérifier les droits)', async () => {
    const { cheminReel } = await resoudre(racine, '/public/raccourci/b.txt');
    assert.equal(cheminReel, '/prive/b.txt');
  });

  test('la corbeille reste inaccessible, même par un lien', async () => {
    await assert.rejects(resoudre(racine, '/vers-corbeille/jete.txt'), (e) => e.statut === 404);
  });

  test('un fichier absent répond 404', async () => {
    await assert.rejects(resoudre(racine, '/nulle-part.txt'), (e) => e.statut === 404);
    await assert.rejects(resoudre(racine, '/public/a.txt/plus-loin'), (e) => e.statut === 404);
  });

  test('une racine inconnue ou indisponible est refusée', async () => {
    const racines = await new Racines([{ id: 'x', nom: 'X', chemin: path.join(tmp, 'absente'), lectureSeule: true }]).initialiser();
    refuse(() => racines.get('x'), 503);
    refuse(() => racines.get('inconnue'), 404);
    refuse(() => racines.get('__proto__'), 404);
  });
});
