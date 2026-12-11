// Moteur de droits : héritage, priorités, plafonds, traversée.

import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import { ouvrirBase } from '../src/base/connexion.js';
import { creerDroits } from '../src/services/droits.js';
import { ajouterDroit } from './aide.js';

const RACINES = {
  get(id) {
    const r = { photos: { id: 'photos', lectureSeule: false }, medias: { id: 'medias', lectureSeule: true } }[id];
    if (!r) throw new Error('inconnue');
    return r;
  },
};

let db;
let moteur;
let alice;
let invite;
let admin;

function utilisateur(identifiant, role) {
  const r = db
    .prepare("INSERT INTO utilisateurs (identifiant, nom, hash_mdp, role, cree_le) VALUES (?, ?, 'x', ?, 0)")
    .run(identifiant, identifiant, role);
  return { id: Number(r.lastInsertRowid), role };
}

function groupe(nom, ...membres) {
  const id = Number(db.prepare('INSERT INTO groupes (nom) VALUES (?)').run(nom).lastInsertRowid);
  for (const m of membres) db.prepare('INSERT INTO membres (groupe_id, utilisateur_id) VALUES (?, ?)').run(id, m.id);
  return id;
}

beforeEach(() => {
  db = ouvrirBase(':memory:');
  moteur = creerDroits({ db, racines: RACINES });
  alice = utilisateur('alice', 'utilisateur');
  invite = utilisateur('ivan', 'invite');
  admin = utilisateur('root', 'admin');
});

describe('droits effectifs', () => {
  test('sans règle, rien', () => {
    const d = moteur.pour(alice).effectifs('photos', '/2026');
    assert.deepEqual({ ...d }, { lire: false, ecrire: false, supprimer: false, partager: false, herite: null });
  });

  test('une règle vaut pour tout le sous-arbre et indique d’où elle vient', () => {
    ajouterDroit(db, 'photos', '/2026', 'utilisateur', alice.id, { lire: true, ecrire: true });
    const d = moteur.pour(alice).effectifs('photos', '/2026/Noël/img.jpg');
    assert.equal(d.lire, true);
    assert.equal(d.ecrire, true);
    assert.equal(d.supprimer, false);
    assert.equal(d.herite, '/2026');
    assert.equal(moteur.pour(alice).peutLire('photos', '/2025'), false);
  });

  test('la règle la plus profonde l’emporte, même plus restrictive', () => {
    ajouterDroit(db, 'photos', '/', 'utilisateur', alice.id, { lire: true, ecrire: true });
    ajouterDroit(db, 'photos', '/prive', 'utilisateur', alice.id, { lire: false });
    const d = moteur.pour(alice);
    assert.equal(d.peutLire('photos', '/public'), true);
    assert.equal(d.peutLire('photos', '/prive'), false);
    assert.equal(d.peutLire('photos', '/prive/sous/dossier'), false);
  });

  test('le préfixe se compare par segment, pas par caractère', () => {
    ajouterDroit(db, 'photos', '/2026', 'utilisateur', alice.id, { lire: true });
    assert.equal(moteur.pour(alice).peutLire('photos', '/2026-bis'), false);
  });

  test('au même niveau, la règle utilisateur prime sur le groupe', () => {
    const famille = groupe('famille', alice);
    ajouterDroit(db, 'photos', '/2026', 'groupe', famille, { lire: true, ecrire: true });
    ajouterDroit(db, 'photos', '/2026', 'utilisateur', alice.id, { lire: true });
    const d = moteur.pour(alice).effectifs('photos', '/2026');
    assert.equal(d.ecrire, false);
  });

  test('les groupes s’additionnent', () => {
    const g1 = groupe('g1', alice);
    const g2 = groupe('g2', alice);
    ajouterDroit(db, 'photos', '/x', 'groupe', g1, { lire: true });
    ajouterDroit(db, 'photos', '/x', 'groupe', g2, { supprimer: true });
    const d = moteur.pour(alice).effectifs('photos', '/x');
    assert.equal(d.lire, true);
    assert.equal(d.supprimer, true);
    assert.equal(d.ecrire, false);
  });

  test('écrire, supprimer et partager impliquent lire', () => {
    ajouterDroit(db, 'photos', '/depot', 'utilisateur', alice.id, { ecrire: true });
    assert.equal(moteur.pour(alice).peutLire('photos', '/depot'), true);
  });

  test('une racine en lecture seule plafonne écrire et supprimer, admin compris', () => {
    ajouterDroit(db, 'medias', '/', 'utilisateur', alice.id, { lire: true, ecrire: true, supprimer: true, partager: true });
    const d = moteur.pour(alice).effectifs('medias', '/films');
    assert.deepEqual([d.lire, d.ecrire, d.supprimer, d.partager], [true, false, false, true]);
    const a = moteur.pour(admin).effectifs('medias', '/films');
    assert.deepEqual([a.lire, a.ecrire, a.supprimer], [true, false, false]);
    assert.equal(moteur.pour(admin).effectifs('photos', '/x').supprimer, true);
  });

  test('un invité ne partage jamais publiquement', () => {
    ajouterDroit(db, 'photos', '/', 'utilisateur', invite.id, { lire: true, partager: true });
    assert.equal(moteur.pour(invite).effectifs('photos', '/a').partager, false);
  });

  test('les règles d’un autre utilisateur ne comptent pas', () => {
    ajouterDroit(db, 'photos', '/', 'utilisateur', invite.id, { lire: true });
    assert.equal(moteur.pour(alice).peutLire('photos', '/'), false);
  });

  test('racine inconnue : aucun droit, même admin', () => {
    assert.equal(moteur.pour(admin).peutLire('inconnue', '/'), false);
  });
});

describe('traversée', () => {
  test('les dossiers menant à un dossier autorisé restent visibles, sans être lisibles', () => {
    ajouterDroit(db, 'photos', '/2026/Noël en famille', 'utilisateur', alice.id, { lire: true });
    const d = moteur.pour(alice);
    assert.equal(d.visible('photos', '/'), true);
    assert.equal(d.peutLire('photos', '/'), false);
    assert.equal(d.visible('photos', '/2026'), true);
    assert.equal(d.visible('photos', '/2025'), false);
    assert.deepEqual([...d.passages('photos', '/')], ['2026']);
    assert.deepEqual([...d.passages('photos', '/2026')], ['Noël en famille']);
  });

  test('une règle sans lecture ne crée pas de passage', () => {
    ajouterDroit(db, 'photos', '/a/b', 'utilisateur', alice.id, { lire: false });
    assert.equal(moteur.pour(alice).visible('photos', '/a'), false);
  });

  test('un sous-dossier interdit est masqué dans un dossier lisible', () => {
    ajouterDroit(db, 'photos', '/', 'utilisateur', alice.id, { lire: true });
    ajouterDroit(db, 'photos', '/prive', 'utilisateur', alice.id, { lire: false });
    const d = moteur.pour(alice);
    assert.equal(d.enfantVisible('photos', '/public'), true);
    assert.equal(d.enfantVisible('photos', '/prive'), false);
  });
});

describe('droits sur un sous-arbre (déplacer, corbeille)', () => {
  test('une règle plus profonde qui retire le droit bloque tout le dossier', () => {
    const famille = groupe('famille', alice);
    ajouterDroit(db, 'photos', '/2026', 'utilisateur', alice.id, { lire: true, supprimer: true });
    ajouterDroit(db, 'photos', '/2026/privé', 'groupe', famille, { lire: true });
    const d = moteur.pour(alice);
    assert.equal(d.effectifs('photos', '/2026').supprimer, true);
    assert.equal(d.sousArbre('photos', '/2026', 'supprimer'), false, '/2026/privé ne se supprime pas');
    assert.equal(d.sousArbre('photos', '/2026/autre', 'supprimer'), true);
    assert.equal(d.sousArbre('photos', '/2026/privé', 'lire'), true);
  });

  test('admin : tout, sauf sur une racine en lecture seule', () => {
    const d = moteur.pour(admin);
    assert.equal(d.sousArbre('photos', '/x', 'supprimer'), true);
    assert.equal(d.sousArbre('medias', '/x', 'supprimer'), false);
  });

  test('les règles d’un élément à la corbeille sont sans effet', () => {
    ajouterDroit(db, 'photos', '/.refile-corbeille/3/projet', 'utilisateur', alice.id, { lire: true });
    const d = moteur.pour(alice);
    assert.equal(d.visible('photos', '/'), false, 'la racine ne devient pas visible');
    assert.equal(d.peutLire('photos', '/.refile-corbeille/3/projet'), false);
  });
});
