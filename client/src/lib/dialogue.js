// Action Svelte pour les <dialog> natifs : ouverture modale, fermeture animée,
// Échap et clic sur le fond qui ferment. Le navigateur rend le focus à
// l'élément qui l'avait avant l'ouverture.

import { mouvementReduit } from './etat.svelte.js';

/**
 * @param {HTMLDialogElement} noeud
 * @param {{ ouvert: boolean, fermer: () => void }} options
 */
export function dialogue(noeud, options) {
  let { fermer } = options;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteur;

  function appliquer(/** @type {boolean} */ ouvert) {
    clearTimeout(minuteur);
    if (ouvert && !noeud.open) {
      noeud.classList.remove('ferme');
      noeud.showModal();
    } else if (!ouvert && noeud.open) {
      if (mouvementReduit()) {
        noeud.close();
        return;
      }
      noeud.classList.add('ferme');
      minuteur = setTimeout(() => {
        noeud.classList.remove('ferme');
        noeud.close();
      }, 190);
    }
  }

  /** @param {Event} e */
  const surAnnulation = (e) => {
    e.preventDefault();
    fermer();
  };
  /** @param {MouseEvent} e */
  const surClic = (e) => {
    if (e.target === noeud) fermer();
  };

  noeud.addEventListener('cancel', surAnnulation);
  noeud.addEventListener('click', surClic);
  appliquer(options.ouvert);

  return {
    /** @param {{ ouvert: boolean, fermer: () => void }} suivantes */
    update(suivantes) {
      fermer = suivantes.fermer;
      appliquer(suivantes.ouvert);
    },
    destroy() {
      clearTimeout(minuteur);
      noeud.removeEventListener('cancel', surAnnulation);
      noeud.removeEventListener('click', surClic);
      if (noeud.open) noeud.close();
    },
  };
}
