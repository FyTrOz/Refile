<script>
  import { dialogue } from '../lib/dialogue.js';
  import { ui } from '../lib/etat.svelte.js';
  import Icone from './Icone.svelte';
  import OngletFilemoi from './OngletFilemoi.svelte';
  import OngletLien from './OngletLien.svelte';
  import OngletTransfert from './OngletTransfert.svelte';

  /** Comptoir déplié : lien de partage, transfert, demande File-moi. */
  const ONGLETS = /** @type {const} */ ([
    ['lien', 'Lien', 'lien'],
    ['transfert', 'Transfert', 'envoyer'],
    ['filemoi', 'File-moi', 'boite'],
  ]);

  const fermer = () => (ui.refiler = null);

  /** @param {'lien' | 'transfert' | 'filemoi'} onglet */
  function choisir(onglet) {
    if (ui.refiler) ui.refiler.onglet = onglet;
  }

  /** Flèches entre les onglets. @param {KeyboardEvent} ev */
  function fleches(ev) {
    if (!ui.refiler || (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft')) return;
    ev.preventDefault();
    const i = ONGLETS.findIndex(([o]) => o === ui.refiler?.onglet);
    const j = (i + (ev.key === 'ArrowRight' ? 1 : -1) + ONGLETS.length) % ONGLETS.length;
    choisir(ONGLETS[j][0]);
    document.getElementById(`og-${ONGLETS[j][0]}`)?.focus();
  }
</script>

<dialog class="depliant" aria-labelledby="depliant-titre" use:dialogue={{ ouvert: ui.refiler !== null, fermer }}>
  {#if ui.refiler}
    <div class="depliant-boite">
      <div class="depliant-tete">
        <span class="poignee" aria-hidden="true"></span>
        <h2 id="depliant-titre"><Icone nom="comptoir" />Refiler</h2>
        <!-- svelte-ignore a11y_interactive_supports_focus -->
        <div class="onglets" role="tablist" aria-label="Façon de refiler" onkeydown={fleches}>
          {#each ONGLETS as [onglet, libelle, icone] (onglet)}
            <button
              type="button"
              role="tab"
              id="og-{onglet}"
              aria-controls="depliant-corps"
              aria-selected={ui.refiler.onglet === onglet}
              tabindex={ui.refiler.onglet === onglet ? 0 : -1}
              onclick={() => choisir(onglet)}><Icone nom={icone} />{libelle}</button
            >
          {/each}
        </div>
        <button type="button" class="btn-icone depliant-fermer" aria-label="Replier le comptoir (Échap)" onclick={fermer}><Icone nom="chevron-b" /></button>
      </div>
      <div class="depliant-corps" id="depliant-corps" role="tabpanel" tabindex="-1" aria-labelledby="og-{ui.refiler.onglet}">
        {#key ui.refiler.onglet}
          {#if ui.refiler.onglet === 'lien'}
            <OngletLien lot={ui.refiler.lot} duComptoir={ui.refiler.duComptoir} />
          {:else if ui.refiler.onglet === 'transfert'}
            <OngletTransfert
              lot={ui.refiler.lot}
              duComptoir={ui.refiler.duComptoir}
              locaux={ui.refiler.locaux}
              focusEmail={ui.refiler.focusEmail}
              jeton={ui.refiler.jeton}
              auto={ui.refiler.initial === 'transfert'}
            />
          {:else}
            <OngletFilemoi />
          {/if}
        {/key}
      </div>
    </div>
  {/if}
</dialog>
