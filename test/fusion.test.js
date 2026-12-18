// Différences ligne à ligne et fusion à trois voies (module du client).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { differences, fusionner, lignesTouchees } from '../client/src/lib/fusion.js';

/** Applique des blocs à A pour retrouver B. */
function appliquer(a, b, blocs) {
  const sortie = [];
  let i = 0;
  for (const bloc of blocs) {
    sortie.push(...a.slice(i, bloc.a0), ...b.slice(bloc.b0, bloc.b1));
    i = bloc.a1;
  }
  return [...sortie, ...a.slice(i)];
}

test('différences : les blocs refont B à partir de A', () => {
  const cas = [
    [[], []],
    [['a'], []],
    [[], ['a']],
    [['a', 'b', 'c'], ['a', 'b', 'c']],
    [['a', 'b', 'c'], ['a', 'x', 'c']],
    [['a', 'b', 'c', 'd'], ['b', 'c', 'e', 'd', 'f']],
    ['abcabba'.split(''), 'cbabac'.split('')],
    [['1', '2', '3', '4', '5', '6'], ['0', '1', '3', '4', 'x', '6', '7']],
  ];
  for (const [a, b] of cas) {
    const blocs = differences(a, b);
    assert.deepEqual(appliquer(a, b, blocs), b, `${a.join('')} → ${b.join('')}`);
  }
  assert.deepEqual(differences(['a', 'b', 'c'], ['a', 'x', 'c']), [{ a0: 1, a1: 2, b0: 1, b1: 2 }]);
});

test('différences : trop de changements, un seul bloc', () => {
  const a = Array.from({ length: 3000 }, (_, i) => `a${i}`);
  const b = Array.from({ length: 3000 }, (_, i) => `b${i}`);
  assert.deepEqual(appliquer(a, b, differences(a, b)), b, 'remplacement complet : un seul bloc');
  const entrelace = Array.from({ length: 6000 }, (_, i) => (i % 2 ? `a${i}` : `z${i}`));
  const autre = Array.from({ length: 6000 }, (_, i) => (i % 3 ? `a${i}` : `y${i}`));
  const blocs = differences(entrelace, autre);
  assert.equal(blocs.length, 1);
  assert.deepEqual(appliquer(entrelace, autre, blocs), autre);
});

test('fusion : changements à des endroits différents, réunis', () => {
  const base = 'services:\n  refile:\n    image: refile\n    ports:\n      - 3053:3000\n    volumes:\n      - /data\n';
  const mien = base.replace('3053:3000', '3054:3000');
  const sien = base.replace('image: refile', 'image: refile:2').concat('    restart: always\n');
  const r = fusionner(base, mien, sien);
  assert.equal(r.chevauchements, 0);
  assert.equal(r.texte, base.replace('3053:3000', '3054:3000').replace('image: refile', 'image: refile:2').concat('    restart: always\n'));
});

test('fusion : même ligne touchée des deux côtés, chevauchement', () => {
  const base = 'a\nb\nc\n';
  const r = fusionner(base, 'a\nB\nc\n', 'a\nβ\nc\n');
  assert.equal(r.chevauchements, 1);
  assert.equal(r.texte, 'a\nB\nc\n', 'la vôtre reste intacte');
  assert.equal(fusionner(base, 'a\nB\nc\n', 'a\nB\nc\n').chevauchements, 0, 'changement identique');
});

test('lignes touchées', () => {
  assert.equal(lignesTouchees('a\nb\nc', 'a\nx\nc\nd'), 2);
  assert.equal(lignesTouchees('a', 'a'), 0);
});
