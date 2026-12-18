// Lasso de sélection : calculs du module du client, sans navigateur.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BORD_PX, VITESSE_MAX, indicesDePlage, memePlage, plageTouchee, rectangle, synchroniser, vitesseBord } from '../client/src/lib/lasso.js';

// Vue liste : rangées de 52 px séparées d'1 px, à partir de y = 6, sur 600 px de large.
const LISTE = { haut: 6, pas: 53, hauteur: 52, gauche: 14, largeur: 600, pasColonne: 600, colonnes: 1, total: 10 };
// Vue grille : 4 colonnes de 160 px séparées de 14 px, rangées de 186 px séparées de 14 px.
const GRILLE = { haut: 14, pas: 200, hauteur: 186, gauche: 22, largeur: 160, pasColonne: 174, colonnes: 4, total: 10 };

/** @param {object} g @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 */
const touches = (g, x1, y1, x2, y2) => {
  const geo = /** @type {any} */ (g);
  return indicesDePlage(plageTouchee(rectangle({ x: x1, y: y1 }, { x: x2, y: y2 }), geo), geo.colonnes, geo.total);
};

test('rectangle : même résultat dans tous les sens du glisser', () => {
  const attendu = { gauche: 10, haut: 20, droite: 50, bas: 80 };
  assert.deepEqual(rectangle({ x: 10, y: 20 }, { x: 50, y: 80 }), attendu);
  assert.deepEqual(rectangle({ x: 50, y: 80 }, { x: 10, y: 20 }), attendu);
  assert.deepEqual(rectangle({ x: 10, y: 80 }, { x: 50, y: 20 }), attendu);
});

test('liste : les rangées croisées sont sélectionnées', () => {
  assert.deepEqual(touches(LISTE, 100, 10, 140, 20), [0]);
  assert.deepEqual(touches(LISTE, 100, 30, 140, 70), [0, 1]);
  assert.deepEqual(touches(LISTE, 100, 30, 140, 170), [0, 1, 2, 3]);
  // De bas en haut, même résultat.
  assert.deepEqual(touches(LISTE, 140, 170, 100, 30), [0, 1, 2, 3]);
});

test("liste : l'écart entre deux rangées ne touche rien", () => {
  // Rangée 0 : 6 à 58 ; écart : 58 à 59 ; rangée 1 : 59 à 111.
  assert.deepEqual(touches(LISTE, 100, 58, 140, 59), []);
  assert.deepEqual(touches(LISTE, 100, 57, 140, 59), [0]);
  assert.deepEqual(touches(LISTE, 100, 58, 140, 60), [1]);
});

test('liste : au-dessus, en dessous ou à côté, rien', () => {
  assert.deepEqual(touches(LISTE, 100, 0, 140, 5), []);
  assert.deepEqual(touches(LISTE, 100, 600, 140, 900), []);
  assert.deepEqual(touches(LISTE, 0, 10, 13, 400), []);
  assert.deepEqual(touches(LISTE, 615, 10, 700, 400), []);
});

test('liste : un lasso qui dépasse la fin s\'arrête au dernier élément', () => {
  assert.deepEqual(touches(LISTE, 100, 450, 140, 5000), [8, 9]);
});

test('grille : rangées et colonnes croisées, dans l\'ordre de la liste', () => {
  // Colonnes : 22-182, 196-356, 370-530, 544-704.
  assert.deepEqual(touches(GRILLE, 30, 20, 40, 30), [0]);
  assert.deepEqual(touches(GRILLE, 150, 20, 200, 30), [0, 1]);
  assert.deepEqual(touches(GRILLE, 150, 150, 380, 250), [0, 1, 2, 4, 5, 6]);
  // Entre deux colonnes (182 à 196) : rien.
  assert.deepEqual(touches(GRILLE, 184, 20, 194, 400), []);
});

test('grille : la dernière rangée incomplète ne crée pas d\'indices fantômes', () => {
  // 10 éléments sur 4 colonnes : la rangée 2 contient 8 et 9.
  assert.deepEqual(touches(GRILLE, 30, 420, 700, 500), [8, 9]);
});

test('plage vide ou géométrie absurde : null', () => {
  const r = rectangle({ x: 0, y: 0 }, { x: 100, y: 100 });
  assert.equal(plageTouchee(r, { ...LISTE, total: 0 }), null);
  assert.equal(plageTouchee(r, { ...LISTE, pas: 0 }), null);
  assert.deepEqual(indicesDePlage(null, 1, 10), []);
});

test('memePlage', () => {
  assert.ok(memePlage(null, null));
  assert.ok(memePlage({ r0: 0, r1: 2, c0: 0, c1: 0 }, { r0: 0, r1: 2, c0: 0, c1: 0 }));
  assert.ok(!memePlage({ r0: 0, r1: 2, c0: 0, c1: 0 }, { r0: 0, r1: 3, c0: 0, c1: 0 }));
  assert.ok(!memePlage(null, { r0: 0, r1: 0, c0: 0, c1: 0 }));
});

test('défilement automatique : nul au centre, plus rapide loin du bord, plafonné', () => {
  assert.equal(vitesseBord(300, 100, 600), 0);
  assert.ok(vitesseBord(100 + BORD_PX - 1, 100, 600) < 0);
  assert.ok(vitesseBord(600 - BORD_PX + 1, 100, 600) > 0);
  assert.ok(vitesseBord(50, 100, 600) < vitesseBord(110, 100, 600));
  assert.equal(vitesseBord(-5000, 100, 600), -VITESSE_MAX);
  assert.equal(vitesseBord(5000, 100, 600), VITESSE_MAX);
});

test('synchroniser : ne touche que les différences', () => {
  const operations = [];
  const selection = new Set(['a', 'b', 'c']);
  const espion = {
    has: (/** @type {string} */ c) => selection.has(c),
    add(/** @type {string} */ c) {
      operations.push(`+${c}`);
      return selection.add(c);
    },
    delete(/** @type {string} */ c) {
      operations.push(`-${c}`);
      return selection.delete(c);
    },
    [Symbol.iterator]: () => selection[Symbol.iterator](),
  };
  synchroniser(/** @type {any} */ (espion), new Set(['b', 'c', 'd']));
  assert.deepEqual([...selection].sort(), ['b', 'c', 'd']);
  assert.deepEqual(operations, ['-a', '+d']);
});
