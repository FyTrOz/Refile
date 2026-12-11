<script>
  import { tick } from 'svelte';
  import { ui } from '../lib/etat.svelte.js';
  import Icone from './Icone.svelte';

  /** @type {HTMLElement | undefined} */
  let menu = $state();
  let x = $state(0);
  let y = $state(0);
  let ox = $state(0);
  let oy = $state(0);

  // Placement dans la fenêtre, puis focus sur la première entrée.
  $effect(() => {
    const m = ui.menu;
    if (!m) return;
    x = m.x;
    y = m.y;
    tick().then(() => {
      if (!menu) return;
      const largeur = menu.offsetWidth;
      const hauteur = menu.offsetHeight;
      const px = Math.max(8, Math.min(m.x, innerWidth - largeur - 8));
      const py = m.y + hauteur > innerHeight - 8 ? Math.max(8, m.y - hauteur) : m.y;
      x = px;
      y = py;
      ox = m.x - px;
      oy = m.y > py ? hauteur : 0;
      /** @type {HTMLElement | null} */ (menu.querySelector('[role="menuitem"]:not([aria-disabled="true"])'))?.focus();
    });
  });

  let largeurFenetre = innerWidth;
  function redimension() {
    // Sur téléphone, la barre d'adresse change la hauteur : seule la largeur compte.
    if (innerWidth !== largeurFenetre && ui.menu) fermer(false);
    largeurFenetre = innerWidth;
  }

  function fermer(rendreFocus = true) {
    const origine = ui.menu?.origine;
    ui.menu = null;
    if (rendreFocus && origine?.isConnected) origine.focus({ preventScroll: true });
  }

  /** @param {import('../lib/etat.svelte.js').EntreeMenu} e */
  function choisir(e) {
    if (e === '-' || e.desactive) return;
    fermer();
    e.faire();
  }

  /** @param {KeyboardEvent} e */
  function touche(e) {
    const items = /** @type {HTMLElement[]} */ ([...(menu?.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])') ?? [])]);
    const i = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(i + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      fermer();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      fermer();
    }
  }

  /** @param {PointerEvent} e */
  function dehors(e) {
    if (ui.menu && menu && !menu.contains(/** @type {Node} */ (e.target))) fermer(false);
  }
</script>

<svelte:window onpointerdown={dehors} onresize={redimension} onblur={() => ui.menu && fermer(false)} />

{#if ui.menu}
  <div class="menu-voile" aria-hidden="true"></div>
  <div
    class="menu"
    role="menu"
    tabindex="-1"
    aria-label={ui.menu.titre ?? 'Actions'}
    bind:this={menu}
    style:left="{x}px"
    style:top="{y}px"
    style:--ox="{ox}px"
    style:--oy="{oy}px"
    onkeydown={touche}
  >
    {#if ui.menu.titre}<div class="menu-titre" role="presentation">{ui.menu.titre}</div>{/if}
    {#each ui.menu.entrees as e, i (i)}
      {#if e === '-'}
        <div role="separator"></div>
      {:else}
        <button role="menuitem" tabindex="-1" class:danger={e.danger} aria-disabled={e.desactive ? 'true' : undefined} onclick={() => choisir(e)}>
          <Icone nom={e.i} /><span>{e.t}</span>{#if e.k}<kbd>{e.k}</kbd>{/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}
