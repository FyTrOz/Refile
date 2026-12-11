// Appui long au doigt : ouvre le menu contextuel d'une ligne (iOS n'envoie pas
// d'événement contextmenu ; Android en envoie un, qu'on remplace pour n'ouvrir
// le menu qu'une fois). Le clic qui suit l'appui est ignoré.

const DUREE_MS = 480;
const TOLERANCE_PX = 10;

/**
 * Action Svelte sur un conteneur : `rappel(ligne, x, y)` quand un doigt reste
 * posé sur un élément correspondant à `selecteur`.
 * @param {HTMLElement} noeud
 * @param {{ selecteur: string, rappel: (ligne: HTMLElement, x: number, y: number) => void }} options
 */
export function appuiLong(noeud, options) {
  let { selecteur, rappel } = options;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteur;
  let depart = { x: 0, y: 0 };
  let actif = false;
  let declenche = 0;

  const annuler = () => {
    clearTimeout(minuteur);
    actif = false;
  };

  /** @param {PointerEvent} e */
  function surAppui(e) {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    const ligne = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest(selecteur));
    if (!ligne || !noeud.contains(ligne)) return;
    depart = { x: e.clientX, y: e.clientY };
    actif = true;
    clearTimeout(minuteur);
    minuteur = setTimeout(() => {
      if (!actif) return;
      actif = false;
      declenche = Date.now();
      navigator.vibrate?.(12);
      rappel(ligne, depart.x, depart.y);
    }, DUREE_MS);
  }

  /** @param {PointerEvent} e */
  function surMouvement(e) {
    if (actif && Math.hypot(e.clientX - depart.x, e.clientY - depart.y) > TOLERANCE_PX) annuler();
  }

  const recent = () => Date.now() - declenche < 800;

  /** @param {Event} e */
  function surMenu(e) {
    if (actif || recent()) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  /** @param {Event} e */
  function surClic(e) {
    if (recent()) {
      e.preventDefault();
      e.stopPropagation();
      declenche = 0;
    }
  }

  noeud.addEventListener('pointerdown', surAppui);
  noeud.addEventListener('pointermove', surMouvement);
  noeud.addEventListener('pointerup', annuler);
  noeud.addEventListener('pointercancel', annuler);
  noeud.addEventListener('contextmenu', surMenu, true);
  noeud.addEventListener('click', surClic, true);

  return {
    /** @param {{ selecteur: string, rappel: (ligne: HTMLElement, x: number, y: number) => void }} suivantes */
    update(suivantes) {
      ({ selecteur, rappel } = suivantes);
    },
    destroy() {
      annuler();
      noeud.removeEventListener('pointerdown', surAppui);
      noeud.removeEventListener('pointermove', surMouvement);
      noeud.removeEventListener('pointerup', annuler);
      noeud.removeEventListener('pointercancel', annuler);
      noeud.removeEventListener('contextmenu', surMenu, true);
      noeud.removeEventListener('click', surClic, true);
    },
  };
}
