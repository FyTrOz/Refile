// Lasso : sélection par zone à la souris, comme dans l'explorateur Windows.
// Glisser au clic droit n'importe où dans la liste, ou au clic gauche depuis le
// vide (entre ou sous les éléments : un élément saisi au clic gauche part en
// glisser-déposer vers le comptoir ou un dossier). Ctrl ou Maj ajoute à la
// sélection, Échap rend la sélection de départ. Rien au doigt : l'appui long
// s'en charge (appui-long.js).
//
// La liste est virtualisée : les éléments hors de l'écran n'existent pas dans
// le DOM. Les éléments touchés se calculent donc sur la géométrie de la liste
// (rangées de hauteur fixe, colonnes de largeur fixe), en coordonnées du contenu
// de la zone qui défile.

/** Déplacement minimal avant de dessiner le lasso : en deçà, c'est un clic. */
export const SEUIL_PX = 4;
/** Bande, au bord haut ou bas de la zone, où la liste défile d'elle-même. */
export const BORD_PX = 28;
/** Défilement automatique maximal, en pixels par image. */
export const VITESSE_MAX = 28;
/** Délai pendant lequel le clic ou le menu qui suit un lasso est ignoré. */
const BLOCAGE_MS = 400;

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ gauche: number, haut: number, droite: number, bas: number }} Rectangle
 * @typedef {object} Geometrie
 * @property {number} haut Début de la première rangée.
 * @property {number} pas D'une rangée à la suivante (écart compris).
 * @property {number} hauteur Hauteur d'un élément.
 * @property {number} gauche Début de la première colonne.
 * @property {number} largeur Largeur d'un élément.
 * @property {number} pasColonne D'une colonne à la suivante (écart compris).
 * @property {number} colonnes Nombre de colonnes.
 * @property {number} total Nombre d'éléments.
 * @typedef {{ r0: number, r1: number, c0: number, c1: number }} Plage
 */

/**
 * Rectangle entre deux points, quel que soit le sens du glisser.
 * @param {Point} a
 * @param {Point} b
 * @returns {Rectangle}
 */
export function rectangle(a, b) {
  return { gauche: Math.min(a.x, b.x), haut: Math.min(a.y, b.y), droite: Math.max(a.x, b.x), bas: Math.max(a.y, b.y) };
}

/**
 * Rangées et colonnes touchées par le rectangle (bornes comprises), ou null.
 * Un élément est touché si son rectangle croise celui du lasso ; les écarts
 * entre éléments ne touchent rien.
 * @param {Rectangle} r
 * @param {Geometrie} g
 * @returns {Plage | null}
 */
export function plageTouchee(r, g) {
  if (g.total <= 0 || g.pas <= 0 || g.colonnes < 1 || g.pasColonne <= 0) return null;
  const rangees = Math.ceil(g.total / g.colonnes);
  const r0 = Math.max(0, Math.floor((r.haut - g.haut - g.hauteur) / g.pas) + 1);
  const r1 = Math.min(rangees - 1, Math.ceil((r.bas - g.haut) / g.pas) - 1);
  const c0 = Math.max(0, Math.floor((r.gauche - g.gauche - g.largeur) / g.pasColonne) + 1);
  const c1 = Math.min(g.colonnes - 1, Math.ceil((r.droite - g.gauche) / g.pasColonne) - 1);
  if (r0 > r1 || c0 > c1) return null;
  return { r0, r1, c0, c1 };
}

/**
 * Indices des éléments d'une plage, dans l'ordre de la liste.
 * @param {Plage | null} p
 * @param {number} colonnes
 * @param {number} total
 */
export function indicesDePlage(p, colonnes, total) {
  /** @type {number[]} */
  const indices = [];
  if (!p) return indices;
  for (let r = p.r0; r <= p.r1; r += 1) {
    for (let c = p.c0; c <= p.c1; c += 1) {
      const i = r * colonnes + c;
      if (i < total) indices.push(i);
    }
  }
  return indices;
}

/**
 * @param {Plage | null} a
 * @param {Plage | null} b
 */
export const memePlage = (a, b) => a === b || (!!a && !!b && a.r0 === b.r0 && a.r1 === b.r1 && a.c0 === b.c0 && a.c1 === b.c1);

/**
 * Vitesse du défilement automatique (pixels par image) : négative vers le haut,
 * nulle loin des bords, plus forte à mesure que le pointeur s'en éloigne.
 * @param {number} y Position du pointeur.
 * @param {number} haut Bord haut visible de la zone.
 * @param {number} bas Bord bas visible de la zone.
 */
export function vitesseBord(y, haut, bas, bord = BORD_PX, max = VITESSE_MAX) {
  if (y < haut + bord) return -Math.min(max, Math.max(2, Math.round((haut + bord - y) / 4)));
  if (y > bas - bord) return Math.min(max, Math.max(2, Math.round((y - (bas - bord)) / 4)));
  return 0;
}

/**
 * Rend `selection` égale à `voulue` en ne touchant que les différences
 * (une sélection réactive ne prévient alors que les éléments concernés).
 * @param {Set<string>} selection
 * @param {Set<string>} voulue
 */
export function synchroniser(selection, voulue) {
  for (const cle of [...selection]) if (!voulue.has(cle)) selection.delete(cle);
  for (const cle of voulue) if (!selection.has(cle)) selection.add(cle);
}

/** @param {number} n @param {number} min @param {number} max */
const borner = (n, min, max) => Math.max(min, Math.min(max, n));

/**
 * @typedef {object} OptionsLasso
 * @property {() => boolean} actif Le lasso peut-il commencer (liste affichée) ?
 * @property {() => Geometrie | null} geometrie Relue à chaque mouvement du lasso.
 * @property {(ajout: boolean) => void} commencer Le lasso apparaît (ajout : Ctrl ou Maj).
 * @property {(indices: number[]) => void} changer Éléments touchés, à chaque changement.
 * @property {(indices: number[]) => void} terminer Bouton relâché.
 * @property {() => void} annuler Échap : la sélection de départ revient.
 * @property {(r: Rectangle | null) => void} dessiner Rectangle à afficher (coordonnées du contenu de la zone).
 */

/**
 * Action Svelte sur la zone qui défile. Elle doit être positionnée : le
 * rectangle s'y place en absolu et défile avec le contenu.
 * @param {HTMLElement} zone
 * @param {OptionsLasso} options
 */
export function lasso(zone, options) {
  let opts = options;
  /**
   * @type {{ bouton: number, id: number, depart: Point, pointeur: Point, client: Point, ajout: boolean,
   *   actif: boolean, geo: Geometrie | null, plage: Plage | null, indices: number[],
   *   menu: { cible: Element, init: MouseEventInit } | null } | null}
   */
  let geste = null;
  let image = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteurBlocage;
  /** @type {(() => void) | null} */
  let retirerBlocage = null;

  /** Point du contenu de la zone : origine au coin du contenu, défilement compris. */
  function versContenu(/** @type {Point} */ p) {
    const r = zone.getBoundingClientRect();
    return { x: p.x - r.left - zone.clientLeft + zone.scrollLeft, y: p.y - r.top - zone.clientTop + zone.scrollTop };
  }

  /** @param {PointerEvent} e */
  function surAppui(e) {
    debloquer();
    if (geste || e.pointerType !== 'mouse' || (e.button !== 0 && e.button !== 2) || !opts.actif()) return;
    const cible = /** @type {Element} */ (e.target);
    // Les barres de défilement appartiennent à la zone, pas à son contenu.
    const r = zone.getBoundingClientRect();
    if (e.clientX - r.left - zone.clientLeft >= zone.clientWidth || e.clientY - r.top - zone.clientTop >= zone.clientHeight) return;
    if (cible.closest?.('input, textarea, select, button, a, [contenteditable="true"]')) return;
    if (e.button === 0 && cible.closest?.('.el')) return;
    const client = { x: e.clientX, y: e.clientY };
    geste = {
      bouton: e.button,
      id: e.pointerId,
      depart: versContenu(client),
      pointeur: client,
      client,
      ajout: e.ctrlKey || e.metaKey || e.shiftKey,
      actif: false,
      geo: null,
      plage: null,
      indices: [],
      menu: null,
    };
    window.addEventListener('pointermove', surMouvement, true);
    window.addEventListener('pointerup', surRelache, true);
    window.addEventListener('pointercancel', surRelache, true);
    window.addEventListener('contextmenu', surMenu, true);
    window.addEventListener('selectstart', bloquerTexte, true);
    window.addEventListener('keydown', surTouche, true);
    window.addEventListener('blur', terminer);
    zone.addEventListener('scroll', actualiser);
  }

  /** @param {PointerEvent} e */
  function surMouvement(e) {
    if (!geste || e.pointerId !== geste.id) return;
    geste.pointeur = { x: e.clientX, y: e.clientY };
    // Bouton relâché sans pointerup (un autre bouton reste enfoncé).
    if (!(e.buttons & (geste.bouton === 2 ? 2 : 1))) {
      terminer();
      return;
    }
    if (!geste.actif) {
      if (Math.hypot(e.clientX - geste.client.x, e.clientY - geste.client.y) < SEUIL_PX) return;
      demarrer();
    }
    actualiser();
  }

  function demarrer() {
    if (!geste) return;
    geste.actif = true;
    geste.menu = null;
    try {
      zone.setPointerCapture(geste.id);
    } catch {
      // Pointeur déjà relâché : le pointerup suivant terminera le lasso.
    }
    opts.commencer(geste.ajout);
    image = requestAnimationFrame(defiler);
  }

  function actualiser() {
    if (!geste?.actif) return;
    const p = versContenu(geste.pointeur);
    // Le rectangle reste dans le contenu : il n'agrandit jamais la zone qui défile.
    p.x = borner(p.x, 0, zone.scrollWidth);
    p.y = borner(p.y, 0, zone.scrollHeight);
    const r = rectangle(geste.depart, p);
    opts.dessiner(r);
    // Géométrie relue à chaque fois : la fenêtre ou le contenu ont pu changer.
    const ancienne = geste.geo;
    const geo = opts.geometrie();
    geste.geo = geo;
    if (!geo) return;
    const plage = plageTouchee(r, geo);
    if (memePlage(plage, geste.plage) && ancienne?.colonnes === geo.colonnes && ancienne?.total === geo.total) return;
    geste.plage = plage;
    geste.indices = indicesDePlage(plage, geo.colonnes, geo.total);
    opts.changer(geste.indices);
  }

  /** Défilement automatique près des bords (la molette, elle, passe par l'événement scroll). */
  function defiler() {
    if (!geste?.actif) return;
    const r = zone.getBoundingClientRect();
    const haut = r.top + zone.clientTop;
    const v = vitesseBord(geste.pointeur.y, haut, haut + zone.clientHeight);
    if (v !== 0) {
      const avant = zone.scrollTop;
      zone.scrollTop = avant + v;
      if (zone.scrollTop !== avant) actualiser();
    }
    image = requestAnimationFrame(defiler);
  }

  /** @param {PointerEvent} e */
  function surRelache(e) {
    if (geste && e.pointerId === geste.id) terminer();
  }

  function terminer() {
    const g = geste;
    if (!g) return;
    nettoyer();
    if (g.actif) {
      opts.dessiner(null);
      opts.terminer(g.indices);
      bloquerSuite(g.bouton);
    } else if (g.menu && g.menu.cible.isConnected) {
      // Simple clic droit sur un élément (macOS, Linux) : son menu, différé, s'ouvre maintenant.
      g.menu.cible.dispatchEvent(new MouseEvent('contextmenu', g.menu.init));
    }
  }

  /** @param {KeyboardEvent} e */
  function surTouche(e) {
    if (e.key !== 'Escape' || !geste?.actif) return;
    e.preventDefault();
    e.stopPropagation();
    const bouton = geste.bouton;
    nettoyer();
    opts.dessiner(null);
    opts.annuler();
    bloquerSuite(bouton);
  }

  /**
   * Menu contextuel pendant le geste. Pendant un lasso : bloqué. Pendant l'appui
   * (macOS, Linux l'envoient à l'appui, Windows au relâchement) : sur un élément,
   * il attend le relâchement pour savoir si c'est un clic ou un lasso ; ailleurs,
   * le menu du navigateur s'ouvre comme avant et le lasso n'aura pas lieu.
   * @param {MouseEvent} e
   */
  function surMenu(e) {
    if (!geste) return;
    if (geste.actif) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const cible = /** @type {Element} */ (e.target);
    if (geste.bouton === 2 && cible.closest?.('.el') && zone.contains(cible)) {
      e.preventDefault();
      e.stopPropagation();
      geste.menu = {
        cible,
        init: {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          button: 2,
          clientX: e.clientX,
          clientY: e.clientY,
          screenX: e.screenX,
          screenY: e.screenY,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          metaKey: e.metaKey,
        },
      };
      return;
    }
    nettoyer();
  }

  /** @param {Event} e */
  function bloquerTexte(e) {
    e.preventDefault();
  }

  function nettoyer() {
    if (geste?.actif && zone.hasPointerCapture?.(geste.id)) zone.releasePointerCapture(geste.id);
    geste = null;
    cancelAnimationFrame(image);
    window.removeEventListener('pointermove', surMouvement, true);
    window.removeEventListener('pointerup', surRelache, true);
    window.removeEventListener('pointercancel', surRelache, true);
    window.removeEventListener('contextmenu', surMenu, true);
    window.removeEventListener('selectstart', bloquerTexte, true);
    window.removeEventListener('keydown', surTouche, true);
    window.removeEventListener('blur', terminer);
    zone.removeEventListener('scroll', actualiser);
  }

  /**
   * Le clic (bouton gauche) ou le menu contextuel (bouton droit) qui suit le
   * relâchement d'un lasso ne doit rien faire : ni désélection, ni menu.
   * @param {number} bouton
   */
  function bloquerSuite(bouton) {
    debloquer();
    const type = bouton === 2 ? 'contextmenu' : 'click';
    /** @param {Event} e */
    const bloquer = (e) => {
      e.preventDefault();
      e.stopPropagation();
      debloquer();
    };
    window.addEventListener(type, bloquer, true);
    // Un nouvel appui, où que ce soit, est un autre geste : on le laisse faire.
    window.addEventListener('pointerdown', debloquer, true);
    retirerBlocage = () => {
      window.removeEventListener(type, bloquer, true);
      window.removeEventListener('pointerdown', debloquer, true);
    };
    minuteurBlocage = setTimeout(debloquer, BLOCAGE_MS);
  }

  function debloquer() {
    clearTimeout(minuteurBlocage);
    retirerBlocage?.();
    retirerBlocage = null;
  }

  zone.addEventListener('pointerdown', surAppui);

  return {
    /** @param {OptionsLasso} suivantes */
    update(suivantes) {
      opts = suivantes;
    },
    destroy() {
      const g = geste;
      nettoyer();
      debloquer();
      if (g?.actif) opts.terminer(g.indices);
      zone.removeEventListener('pointerdown', surAppui);
    },
  };
}
