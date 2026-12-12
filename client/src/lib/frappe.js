// Navigation par lettre dans la liste, comme l'Explorateur Windows : une touche
// va au premier nom qui commence par elle, la répéter fait défiler les suivants,
// taper plusieurs lettres d'affilée cherche le début du nom.

/** Au-delà de ce silence (ms), la frappe suivante commence une nouvelle recherche. */
export const DELAI_FRAPPE = 1000;

/** Sans accents ni majuscules : « e » trouve « Été ». @param {string} texte */
const aplatir = (texte) => texte.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Vrai si la touche écrit un caractère utilisable ici (espace, / et ? ont déjà un rôle). @param {string} touche */
export const estFrappe = (touche) => [...touche].length === 1 && !/[\s/?]/.test(touche);

/** Garde la frappe en cours et renvoie, à chaque touche, l'élément à atteindre. */
export function creerFrappe() {
  let tampon = '';
  let derniere = -Infinity;

  /**
   * @param {string} touche
   * @param {string[]} noms dans l'ordre affiché
   * @param {{ focus: number, choisi: boolean, instant: number }} etat `choisi` : l'élément
   *   qui a le focus est déjà sélectionné, la recherche commence donc après lui
   * @returns {number} indice trouvé, ou -1
   */
  return function frapper(touche, noms, { focus, choisi, instant }) {
    const lettre = aplatir(touche);
    if (!lettre || noms.length === 0) return -1;
    const suite = instant - derniere <= DELAI_FRAPPE;
    derniere = instant;
    tampon = suite ? tampon + lettre : lettre;

    const repetee = tampon === lettre.repeat(tampon.length / lettre.length);
    const debut = repetee ? lettre : tampon;
    // Une même lettre avance d'un cran ; un mot qui se précise peut rester sur place.
    const depart = repetee && choisi ? focus + 1 : focus;
    for (let k = 0; k < noms.length; k += 1) {
      const i = (depart + k) % noms.length;
      if (aplatir(noms[i]).startsWith(debut)) return i;
    }
    return -1;
  };
}
