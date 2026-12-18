// =============================================================================
// Refile : différences ligne à ligne et fusion à trois voies, pour réunir deux
// versions d'un fichier texte modifiées en même temps (la sienne et la vôtre,
// à partir de la version ouverte). Fonctions pures, testées par node --test.
// =============================================================================

/** Au-delà, la comparaison s'arrête : les deux versions sont trop différentes. */
const DIFFERENCES_MAX = 1000;

/**
 * @typedef {{ a0: number, a1: number, b0: number, b1: number }} Bloc
 * Lignes [a0, a1) de A remplacées par les lignes [b0, b1) de B.
 */

/**
 * Blocs qui changent A en B (algorithme de Myers). Au-delà de DIFFERENCES_MAX
 * lignes changées, un seul bloc couvre tout ce qui diffère : moins fin, jamais faux.
 * @param {string[]} a @param {string[]} b
 * @returns {Bloc[]}
 */
export function differences(a, b) {
  let debut = 0;
  while (debut < a.length && debut < b.length && a[debut] === b[debut]) debut += 1;
  let finA = a.length;
  let finB = b.length;
  while (finA > debut && finB > debut && a[finA - 1] === b[finB - 1]) {
    finA -= 1;
    finB -= 1;
  }
  const n = finA - debut;
  const m = finB - debut;
  if (n === 0 && m === 0) return [];
  if (n === 0 || m === 0) return [{ a0: debut, a1: finA, b0: debut, b1: finB }];

  const max = n + m;
  // k reste dans [-d, d] et d ≤ DIFFERENCES_MAX : V n'a pas besoin d'être plus large.
  const decalage = Math.min(max, DIFFERENCES_MAX) + 1;
  /** @type {Int32Array} */
  let v = new Int32Array(2 * decalage + 1);
  /** @type {Int32Array[]} */
  const traces = [];
  let trouve = false;
  for (let d = 0; d <= max && d <= DIFFERENCES_MAX; d += 1) {
    traces.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[decalage + k - 1] < v[decalage + k + 1]) ? v[decalage + k + 1] : v[decalage + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[debut + x] === b[debut + y]) {
        x += 1;
        y += 1;
      }
      v[decalage + k] = x;
      if (x >= n && y >= m) {
        trouve = true;
        break;
      }
    }
    if (trouve) break;
  }
  if (!trouve) return [{ a0: debut, a1: finA, b0: debut, b1: finB }];

  // Remontée : chaque pas est une ligne supprimée de A ou ajoutée de B.
  /** @type {Array<['-' | '+', number, number]>} */
  const pas = [];
  let x = n;
  let y = m;
  for (let d = traces.length - 1; d > 0; d -= 1) {
    v = traces[d];
    const k = x - y;
    const precedent = k === -d || (k !== d && v[decalage + k - 1] < v[decalage + k + 1]) ? k + 1 : k - 1;
    const xp = v[decalage + precedent];
    const yp = xp - precedent;
    while (x > xp && y > yp) {
      x -= 1;
      y -= 1;
    }
    if (x === xp) pas.push(['+', x, yp]);
    else pas.push(['-', xp, y]);
    x = xp;
    y = yp;
  }
  pas.reverse();

  /** @type {Bloc[]} */
  const blocs = [];
  for (const [sorte, px, py] of pas) {
    const ax = debut + px;
    const by = debut + py;
    const dernier = blocs[blocs.length - 1];
    const a1 = sorte === '-' ? ax + 1 : ax;
    const b1 = sorte === '+' ? by + 1 : by;
    if (dernier && dernier.a1 === ax && dernier.b1 === by) {
      dernier.a1 = a1;
      dernier.b1 = b1;
    } else {
      blocs.push({ a0: ax, a1, b0: by, b1 });
    }
  }
  return blocs;
}

/** @param {string[]} lignes @param {Bloc} bloc */
const lignesDe = (lignes, bloc) => lignes.slice(bloc.b0, bloc.b1);

/**
 * Fusion à trois voies, ligne à ligne. Réussit si vos changements et les siens
 * ne touchent pas les mêmes lignes (ni des lignes voisines) ; deux changements
 * identiques n'en font qu'un.
 * @param {string} base version ouverte au départ
 * @param {string} mien vos modifications
 * @param {string} sien version enregistrée entre-temps
 * @returns {{ texte: string, chevauchements: number }}
 */
export function fusionner(base, mien, sien) {
  const b = base.split('\n');
  const m = mien.split('\n');
  const s = sien.split('\n');
  const dm = differences(b, m);
  const ds = differences(b, s);

  /** @type {Array<{ bloc: Bloc, lignes: string[] }>} */
  const changements = [];
  let chevauchements = 0;
  for (const bloc of dm) changements.push({ bloc, lignes: lignesDe(m, bloc) });
  for (const bloc of ds) {
    const lignes = lignesDe(s, bloc);
    const meme = changements.find((c) => c.bloc.a0 === bloc.a0 && c.bloc.a1 === bloc.a1 && c.lignes.join('\n') === lignes.join('\n'));
    if (meme) continue;
    if (dm.some((c) => c.a0 <= bloc.a1 && bloc.a0 <= c.a1)) chevauchements += 1;
    changements.push({ bloc, lignes });
  }
  if (chevauchements > 0) return { texte: mien, chevauchements };

  changements.sort((x, y) => x.bloc.a0 - y.bloc.a0 || x.bloc.a1 - y.bloc.a1);
  /** @type {string[]} */
  const sortie = [];
  let i = 0;
  for (const { bloc, lignes } of changements) {
    for (; i < bloc.a0; i += 1) sortie.push(b[i]);
    sortie.push(...lignes);
    i = bloc.a1;
  }
  for (; i < b.length; i += 1) sortie.push(b[i]);
  return { texte: sortie.join('\n'), chevauchements: 0 };
}

/**
 * Nombre de lignes touchées entre deux versions (pour « Modifié · 2 lignes »).
 * @param {string} avant @param {string} apres
 */
export function lignesTouchees(avant, apres) {
  return differences(avant.split('\n'), apres.split('\n')).reduce((total, bloc) => total + Math.max(bloc.a1 - bloc.a0, bloc.b1 - bloc.b0), 0);
}
