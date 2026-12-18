// Bloqueurs de publicité : leurs listes masquent tout élément dont l'id ou la
// classe ressemble à un emplacement publicitaire. En français, « pub » veut dire
// publicité : Liste FR (activée par défaut dans uBlock Origin pour un navigateur
// en français) contient la règle générique « ###pub-main », qui masquait tout le
// contenu des pages publiques (<main id="pub-main">) : en-tête et pied visibles,
// rien entre les deux, même en navigation privée.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { RACINE_PROJET } from '../src/config.js';

const CLIENT = path.join(RACINE_PROJET, 'client');

/** Extraits réels de règles génériques (Liste FR, EasyList), qui ne visent aucun site en particulier. */
const REGLES = ['###pub-main', '###pub-banner', '###pub-bottom', '###pub-center', '##.pub300', '##.pub_ads', '###ad-banner', '##.ad-banner', '##.sponsor'];

/** Forme des noms que ces listes visent : préfixe publicitaire suivi d'un séparateur ou d'un chiffre. */
const PUBLICITAIRE = /^(pub|pubs|publicite|ad|ads|advert|advertisement|banner|banniere|sponsor|sponsored|promo)([-_0-9]|$)/i;

function fichiers(dossier) {
  return fs.readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) return fichiers(p);
    return /\.(svelte|html|js)$/.test(e.name) ? [p] : [];
  });
}

/** Ids et classes écrits dans le balisage : id="x", class="a b", class:x, getElementById('x'), classList. */
function noms(texte) {
  const trouves = [];
  for (const m of texte.matchAll(/\bid="([^"{}]+)"/g)) trouves.push({ type: '#', nom: m[1] });
  for (const m of texte.matchAll(/\bclass="([^"]+)"/g)) {
    for (const c of m[1].replace(/\{[^}]*\}/g, ' ').split(/\s+/).filter(Boolean)) trouves.push({ type: '.', nom: c });
  }
  for (const m of texte.matchAll(/\bclass:([A-Za-z0-9_-]+)/g)) trouves.push({ type: '.', nom: m[1] });
  for (const m of texte.matchAll(/getElementById\('([^']+)'\)/g)) trouves.push({ type: '#', nom: m[1] });
  return trouves;
}

const sources = [path.join(CLIENT, 'public.html'), path.join(CLIENT, 'index.html'), ...fichiers(path.join(CLIENT, 'src')), ...fichiers(path.join(CLIENT, 'public'))];

describe('bloqueurs de publicité', () => {
  test('la forme reconnue couvre bien les règles réelles', () => {
    for (const r of REGLES) assert.match(r.replace(/^##[#.]/, ''), PUBLICITAIRE, r);
  });

  test("aucun id ni aucune classe de l'interface n'a un nom de publicité", () => {
    const fautes = [];
    for (const f of sources) {
      for (const { type, nom } of noms(fs.readFileSync(f, 'utf8'))) {
        if (PUBLICITAIRE.test(nom) || REGLES.includes(`##${type}${nom}`)) fautes.push(`${type}${nom} (${path.relative(RACINE_PROJET, f)})`);
      }
    }
    assert.deepEqual(fautes, []);
  });

  test('le contenu des pages publiques est dans un <main> que les listes ne masquent pas', () => {
    const page = fs.readFileSync(path.join(CLIENT, 'src', 'public', 'PagePublique.svelte'), 'utf8');
    const main = page.match(/<main\b[^>]*>/)?.[0];
    assert.ok(main, '<main> présent');
    assert.doesNotMatch(main, /pub-main/);
    for (const { nom } of noms(main)) assert.doesNotMatch(nom, PUBLICITAIRE);
  });
});
