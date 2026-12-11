<script>
  import { compte, taille } from '../lib/format.js';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';

  /** @type {{ lot: import('../lib/partages.svelte.js').ElementLot[], titre: string }} */
  let { lot, titre } = $props();

  const total = $derived(lot.reduce((s, e) => s + (e.taille ?? 0), 0));
  /** @param {import('../lib/partages.svelte.js').ElementLot} e */
  const provenance = (e) => e.origine ?? (e.chemin.split('/').slice(-2, -1)[0] || e.racine);
</script>

<p class="panneau-titre">{titre}{#if lot.length > 0}<span class="compte">{compte(lot.length, 'élément')}</span>{/if}</p>
{#if lot.length === 0}
  <div class="lot-vide">
    <Icone nom="comptoir" />
    <p>Le comptoir est vide.</p>
    <p>Fermez ce panneau, posez des fichiers (touche <kbd>C</kbd>) ou sélectionnez-les, puis revenez.</p>
  </div>
{:else}
  <div class="lot">
    {#each lot as e, i (`${e.racine}:${e.chemin}`)}
      <div class="lot-el" style:--i={i}>
        <Vignette element={e} />
        <div class="t">
          <b>{e.nom}</b><small>{e.dossier ? 'dossier' : taille(e.taille ?? 0)} · {provenance(e)}</small>
        </div>
      </div>
    {/each}
  </div>
  <p class="lot-total"><span>Total</span><strong>{taille(total)}{lot.some((e) => e.dossier) ? ' + dossiers' : ''}</strong></p>
{/if}
