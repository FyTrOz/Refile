// Refile : pages publiques (lien /r, transfert /t, demande File-moi /d).
// Bundle séparé de l'application : pas d'explorateur, pas de session.

import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/cascadia-mono/wght.css';
import './styles/app.css';
import './styles/complements.css';

import { mount } from 'svelte';
import PagePublique from './public/PagePublique.svelte';

const cible = /** @type {HTMLElement} */ (document.getElementById('app'));
// Message de secours de public.html (voir /secours-public.js) : retiré une fois
// l'interface affichée, montré tout de suite si elle plante au démarrage.
const secours = document.getElementById('dest-secours');
try {
  mount(PagePublique, { target: cible });
  secours?.remove();
} catch (erreur) {
  console.error(erreur);
  const detail = document.getElementById('dest-secours-detail');
  if (detail) {
    detail.textContent = `Détail technique : ${/** @type {Error} */ (erreur)?.message ?? erreur}`;
    detail.hidden = false;
  }
  if (secours) {
    cible.hidden = true;
    secours.hidden = false;
  }
}
