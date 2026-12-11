<script>
  import { tick } from 'svelte';

  import { api } from '../lib/api.js';
  import { dialogue } from '../lib/dialogue.js';
  import { ui } from '../lib/etat.svelte.js';
  import { cleDe, ex, joindre } from '../lib/explorateur.svelte.js';
  import Icone from './Icone.svelte';

  /**
   * Arbre des dossiers (racines, puis sous-dossiers chargés à la demande).
   * `ecrire` : connu une fois le dossier lu ; avant, celui du parent.
   * @typedef {{ cle: string, racine: string, chemin: string, nom: string, niveau: number, ecrire: boolean,
   *   connu: boolean, enfants: Noeud[] | null, ouvert: boolean, exclu: boolean, parent: string | null }} Noeud
   */

  /** @type {Noeud[]} */
  let arbre = $state([]);
  /** @type {Noeud | null} */
  let choisi = $state(null);
  /** @type {string | null} */
  let actif = $state(null);
  /** @type {HTMLElement | undefined} */
  let liste = $state();

  const ouvert = $derived(ui.choix !== null);

  /** Nœuds visibles, dans l'ordre d'affichage (navigation au clavier). */
  const visibles = $derived.by(() => {
    /** @type {Noeud[]} */
    const l = [];
    /** @param {Noeud[]} noeuds */
    const ajouter = (noeuds) => {
      for (const n of noeuds) {
        l.push(n);
        if (n.ouvert && n.enfants) ajouter(n.enfants);
      }
    };
    ajouter(arbre);
    return l;
  });

  /** @param {string} racine @param {string} chemin */
  function estExclu(racine, chemin) {
    return (ui.choix?.exclure ?? []).some((x) => x.racine === racine && (chemin === x.chemin || chemin.startsWith(`${x.chemin}/`)));
  }

  /** @param {Noeud} n */
  const selectionnable = (n) => n.ecrire && !n.exclu;

  /** Lit un dossier : ses droits et ses sous-dossiers. @param {Noeud} n */
  async function charger(n) {
    if (n.enfants) return;
    try {
      const r = await api(`/dossier?racine=${encodeURIComponent(n.racine)}&chemin=${encodeURIComponent(n.chemin)}`);
      n.ecrire = Boolean(r.droits?.ecrire);
      n.connu = true;
      n.enfants = r.elements
        .filter((/** @type {any} */ e) => e.dossier)
        .map((/** @type {any} */ e) => {
          const chemin = joindre(r.chemin, e.nom);
          return {
            cle: cleDe(n.racine, chemin),
            racine: n.racine,
            chemin,
            nom: e.nom,
            niveau: n.niveau + 1,
            ecrire: n.ecrire,
            connu: false,
            enfants: null,
            ouvert: false,
            exclu: estExclu(n.racine, chemin),
            parent: n.cle,
          };
        })
        .sort((/** @type {Noeud} */ a, /** @type {Noeud} */ b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }));
    } catch {
      n.enfants = [];
      n.connu = true;
    }
  }

  // À l'ouverture : les racines, puis le chemin du dossier courant déplié.
  $effect(() => {
    if (!ouvert) return;
    choisi = null;
    arbre = ex.racines
      .filter((r) => r.disponible)
      .map((r) => ({
        cle: cleDe(r.id, '/'),
        racine: r.id,
        chemin: '/',
        nom: r.nom,
        niveau: 1,
        ecrire: r.droits.ecrire && !r.lectureSeule,
        // Les droits d'une racine sont déjà connus : « lecture seule » s'affiche d'emblée.
        connu: true,
        enfants: null,
        ouvert: false,
        exclu: false,
        parent: null,
      }));
    actif = arbre[0]?.cle ?? null;
    deplierCourant();
  });

  async function deplierCourant() {
    let n = arbre.find((r) => r.racine === ex.racine) ?? null;
    if (!n) {
      await tick();
      focaliser(actif);
      return;
    }
    const segments = ex.chemin === '/' ? [] : ex.chemin.slice(1).split('/');
    for (const segment of ['', ...segments]) {
      if (segment) n = n?.enfants?.find((e) => e.nom === segment) ?? null;
      if (!n) break;
      await charger(n);
      n.ouvert = true;
      actif = n.cle;
    }
    await tick();
    focaliser(actif);
  }

  /** @param {string | null} cle */
  function focaliser(cle) {
    if (!cle) return;
    actif = cle;
    tick().then(() => {
      const li = /** @type {HTMLElement | null} */ (liste?.querySelector(`[data-cle="${CSS.escape(cle)}"]`) ?? null);
      li?.focus();
    });
  }

  /** @param {Noeud} n */
  async function basculer(n) {
    if (!n.ouvert) await charger(n);
    n.ouvert = !n.ouvert;
  }

  /** @param {Noeud} n */
  async function choisir(n) {
    actif = n.cle;
    if (n.exclu) return;
    await charger(n);
    if (!n.ouvert && n.enfants && n.enfants.length > 0) n.ouvert = true;
    choisi = selectionnable(n) ? n : null;
  }

  /** @param {{ racine: string, chemin: string, nom: string } | null} resultat */
  function terminer(resultat) {
    const c = ui.choix;
    ui.choix = null;
    c?.resoudre(resultat);
  }

  function valider() {
    if (choisi) terminer({ racine: choisi.racine, chemin: choisi.chemin, nom: choisi.nom });
  }

  /** @param {KeyboardEvent} ev */
  function touche(ev) {
    const i = visibles.findIndex((n) => n.cle === actif);
    const n = visibles[i];
    if (!n) return;
    const aller = (/** @type {number} */ j) => {
      if (j >= 0 && j < visibles.length) focaliser(visibles[j].cle);
    };
    switch (ev.key) {
      case 'ArrowDown':
        aller(i + 1);
        break;
      case 'ArrowUp':
        aller(i - 1);
        break;
      case 'Home':
        aller(0);
        break;
      case 'End':
        aller(visibles.length - 1);
        break;
      case 'ArrowRight':
        if (!n.ouvert) basculer(n);
        else aller(i + 1);
        break;
      case 'ArrowLeft':
        if (n.ouvert) n.ouvert = false;
        else if (n.parent) focaliser(n.parent);
        break;
      case 'Enter':
        if (choisi === n) valider();
        else choisir(n);
        break;
      case ' ':
        choisir(n);
        break;
      default:
        return;
    }
    ev.preventDefault();
  }
</script>

{#snippet noeud(/** @type {Noeud} */ n)}
  {@const dossiers = n.enfants === null || n.enfants.length > 0}
  <li
    role="treeitem"
    data-cle={n.cle}
    aria-level={n.niveau}
    aria-expanded={dossiers ? n.ouvert : undefined}
    aria-selected={choisi === n}
    aria-disabled={n.connu && !selectionnable(n) ? 'true' : n.exclu ? 'true' : undefined}
    tabindex={actif === n.cle ? 0 : -1}
  >
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="noeud" onclick={() => choisir(n)} ondblclick={() => choisi === n && valider()}>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <span
        class="fleche"
        class:rien={!dossiers}
        onclick={(ev) => {
          ev.stopPropagation();
          basculer(n);
        }}><Icone nom="chevron-d" classe="ico-s" /></span
      >
      <Icone nom={n.niveau === 1 ? 'disque' : n.connu && !n.ecrire ? 'cadenas' : 'dossier'} classe="d" />
      <span
        >{n.nom}{#if n.connu && !n.ecrire}
          <small>(lecture seule)</small>{:else if n.exclu}
          <small>(déplacé)</small>{/if}</span
      >
    </div>
    {#if n.ouvert && n.enfants && n.enfants.length > 0}
      <ul role="group">
        {#each n.enfants as e (e.cle)}{@render noeud(e)}{/each}
      </ul>
    {/if}
  </li>
{/snippet}

<dialog class="choix" aria-labelledby="choix-titre" use:dialogue={{ ouvert, fermer: () => terminer(null) }}>
  {#if ui.choix}
    <div class="carte-dlg">
      <div class="dlg-tete">
        <h2 id="choix-titre">{ui.choix.titre}</h2>
        <button class="btn-icone" aria-label="Fermer" onclick={() => terminer(null)}><Icone nom="croix" /></button>
      </div>
      <p class="choix-info">Flèches pour parcourir, Droite pour déplier, Entrée pour choisir puis valider.</p>
      <ul class="arbre" role="tree" aria-labelledby="choix-titre" bind:this={liste} onkeydown={touche}>
        {#each arbre as n (n.cle)}{@render noeud(n)}{/each}
      </ul>
      <div class="dlg-pied">
        <button class="btn" onclick={() => terminer(null)}>Annuler</button>
        <button class="btn btn-accent" disabled={!choisi} onclick={valider}
          ><Icone nom="coche" />{ui.choix.verbe}{#if choisi}&nbsp;: {choisi.nom}{/if}</button
        >
      </div>
    </div>
  {/if}
</dialog>
