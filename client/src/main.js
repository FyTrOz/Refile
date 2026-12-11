// Refile : point d'entrée de l'interface.

import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/cascadia-mono/wght.css';
import './styles/app.css';
import './styles/complements.css';

import { mount } from 'svelte';
import App from './App.svelte';

const cible = /** @type {HTMLElement} */ (document.getElementById('app'));
mount(App, { target: cible });
