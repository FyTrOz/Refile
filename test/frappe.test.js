// Navigation par lettre dans la liste (module du client, sans navigateur).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DELAI_FRAPPE, creerFrappe, estFrappe } from '../client/src/lib/frappe.js';

const NOMS = ['Archives', 'Musique', 'Été 2025', 'alpha.txt', 'arbre.png', 'mode.txt', 'Moto.jpg', '2024.zip'];

/** Enchaîne des frappes comme la liste : chaque résultat devient l'élément choisi. */
function simuler(noms = NOMS, focus = 0, choisi = false) {
  const frapper = creerFrappe();
  let instant = 0;
  return (touche, attente = 100) => {
    instant += attente;
    const i = frapper(touche, noms, { focus, choisi, instant });
    if (i >= 0) {
      focus = i;
      choisi = true;
    }
    return i;
  };
}

test('une lettre va au premier nom, y compris celui qui a le focus sans être choisi', () => {
  assert.equal(simuler()('a'), 0);
  assert.equal(simuler()('m'), 1);
});

test('la même lettre fait défiler puis revient au début, vite ou lentement', () => {
  for (const attente of [100, DELAI_FRAPPE + 500]) {
    const taper = simuler();
    assert.deepEqual([taper('a', attente), taper('a', attente), taper('a', attente), taper('a', attente)], [0, 3, 4, 0]);
  }
});

test('plusieurs lettres rapides cherchent le début du nom', () => {
  const taper = simuler();
  assert.deepEqual([taper('m'), taper('o'), taper('t')], [1, 5, 6]);
});

test('après une pause, la recherche repart de zéro', () => {
  const taper = simuler();
  assert.equal(taper('m'), 1);
  assert.equal(taper('a', DELAI_FRAPPE + 1), 3);
});

test('accents, majuscules et chiffres', () => {
  assert.equal(simuler()('e'), 2);
  assert.equal(simuler()('É'), 2);
  assert.equal(simuler()('2'), 7);
});

test('rien ne bouge sans correspondance ou dans un dossier vide', () => {
  assert.equal(simuler()('z'), -1);
  assert.equal(simuler([])('a'), -1);
});

test('seul un élément correspond : il reste choisi', () => {
  const taper = simuler();
  assert.deepEqual([taper('2'), taper('2')], [7, 7]);
});

test('touches prises en compte', () => {
  for (const t of ['a', 'É', '7', '_', '.']) assert.equal(estFrappe(t), true, t);
  for (const t of [' ', '/', '?', 'Enter', 'F2', 'Dead', 'ArrowUp']) assert.equal(estFrappe(t), false, t);
});
