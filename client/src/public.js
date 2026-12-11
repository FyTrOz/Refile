// Refile : pages publiques (lien /r, transfert /t, demande File-moi /d).
// Bundle séparé de l'application : pas d'explorateur, pas de session.

import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/cascadia-mono/wght.css';
import './styles/app.css';
import './styles/complements.css';

import { mount } from 'svelte';
import PagePublique from './public/PagePublique.svelte';

const cible = /** @type {HTMLElement} */ (document.getElementById('app'));
mount(PagePublique, { target: cible });
