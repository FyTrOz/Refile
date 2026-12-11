// Vol en arc (repris de la maquette) : une étiquette part d'un élément et
// rejoint une cible en suivant une courbe de Bézier. Transform et opacité
// seulement ; un simple fondu si l'utilisateur préfère moins de mouvement.
// Tout passe par le CSSOM et l'API Web Animations : compatible avec la CSP.

import { mouvementReduit } from './etat.svelte.js';

/**
 * @param {Element | null | undefined} depuis
 * @param {Element | null | undefined} vers
 * @param {{ nom: string, vignette?: Element | null, retard?: number, echelle?: number, hauteur?: number, duree?: number }} options
 */
export function voler(depuis, vers, { nom, vignette = null, retard = 0, echelle = 0.7, hauteur = 150, duree = 640 }) {
  if (!depuis || !vers) return;
  const a = depuis.getBoundingClientRect();
  const b = vers.getBoundingClientRect();
  if (!a.width || !b.width) return;

  const v = document.createElement('div');
  v.className = 'volant';
  v.setAttribute('aria-hidden', 'true');
  if (vignette) {
    // Copie de la vignette : la teinte passe par le CSSOM (pas d'attribut style copié).
    const vg = document.createElement('span');
    vg.className = vignette.className;
    const teinte = /** @type {HTMLElement} */ (vignette).style?.getPropertyValue('--h');
    if (teinte) vg.style.setProperty('--h', teinte);
    const icone = vignette.querySelector('svg.ico');
    if (icone) vg.append(icone.cloneNode(true));
    v.append(vg);
  }
  const t = document.createElement('span');
  t.textContent = nom;
  v.append(t);
  v.style.left = `${a.left}px`;
  v.style.top = `${a.top}px`;
  document.body.append(v);

  const w = v.offsetWidth;
  const h = v.offsetHeight;
  const dx = b.left + b.width / 2 - (a.left + w / 2);
  const dy = b.top + b.height / 2 - (a.top + h / 2);
  const fin = () => v.remove();

  if (mouvementReduit()) {
    v.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], { duration: 300 }).onfinish = fin;
    return;
  }
  const cy = Math.min(0, dy) - hauteur;
  /** @type {Keyframe[]} */
  const images = [];
  for (let i = 0; i <= 16; i += 1) {
    const p = i / 16;
    const q = 1 - p;
    const x = dx * p;
    const y = 2 * q * p * cy + p * p * dy;
    const r = -14 * Math.sin(p * Math.PI);
    const s = 1 + (echelle - 1) * p + 0.12 * Math.sin(p * Math.PI);
    images.push({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${r.toFixed(1)}deg) scale(${s.toFixed(3)})`, opacity: p > 0.92 ? 0 : 1 });
  }
  const anim = v.animate(images, { duration: duree, delay: retard, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' });
  anim.onfinish = fin;
  anim.oncancel = fin;
}

/** Cible du comptoir : la poignée de la feuille sur mobile, sinon le plateau. */
export function cibleComptoir() {
  const poignee = document.querySelector('.feuille-poignee');
  if (poignee && poignee.getBoundingClientRect().width > 0 && getComputedStyle(poignee).display !== 'none') return poignee;
  return document.querySelector('.comptoir .plateau');
}
