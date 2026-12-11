<script>
  import { comptoir } from '../lib/comptoir.svelte.js';
  import { toast, ui } from '../lib/etat.svelte.js';
  import { compte, taille, teinte } from '../lib/format.js';
  import { retrouver, telecharger } from '../lib/actions.svelte.js';
  import { rangerVers } from '../lib/fichiers.svelte.js';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';

  let survol = $state(false);
  let ouvert = $state(false);
  let rebond = $state(false);
  let profondeur = 0;

  const n = $derived(comptoir.elements.length);
  const resume = $derived(
    n === 0 ? 'Vide' : `${compte(n, 'élément')} · ${taille(comptoir.total)}${comptoir.origines.length > 1 ? ` · ${compte(comptoir.origines.length, 'provenance')}` : ''}`,
  );
  const origines = $derived(comptoir.origines.slice(0, 3));
  const enPlus = $derived(Math.max(0, comptoir.origines.length - 3));

  // Petit rebond de la poignée quand un objet arrive (feuille fermée, sur mobile).
  let avant = 0;
  $effect(() => {
    if (n > avant && !ouvert) {
      rebond = true;
      setTimeout(() => (rebond = false), 500);
    }
    avant = n;
  });

  /** Inclinaison stable de chaque objet posé. @param {string} cle */
  const inclinaison = (cle) => ((teinte(`${cle}r`) % 70) / 10 - 3.5).toFixed(1);

  /** @param {DragEvent} ev */
  function accepte(ev) {
    const types = ev.dataTransfer?.types ?? [];
    return types.includes('application/x-refile') || types.includes('Files');
  }

  /** @param {DragEvent} ev */
  function surEntree(ev) {
    if (!accepte(ev)) return;
    profondeur += 1;
    survol = true;
  }

  /** @param {DragEvent} ev */
  function surPassage(ev) {
    if (!accepte(ev) || !ev.dataTransfer) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
  }

  function surSortie() {
    profondeur = Math.max(0, profondeur - 1);
    if (profondeur === 0) survol = false;
  }

  /** @param {DragEvent} ev */
  function surDepot(ev) {
    if (!accepte(ev) || !ev.dataTransfer) return;
    ev.preventDefault();
    profondeur = 0;
    survol = false;
    ui.glisse = false;
    const brut = ev.dataTransfer.getData('application/x-refile');
    if (brut) {
      try {
        const elements = JSON.parse(brut);
        if (Array.isArray(elements)) comptoir.poser(elements);
      } catch {
        // Contenu glissé illisible : ignoré.
      }
    } else if (ev.dataTransfer.files.length > 0) {
      toast("L'envoi de fichiers depuis votre appareil arrive dans une prochaine version.", { ico: 'info' });
    }
  }

  /** @param {KeyboardEvent} ev @param {import('../lib/comptoir.svelte.js').ObjetComptoir} o */
  function toucheObjet(ev, o) {
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      ev.stopPropagation();
      comptoir.retirer([o]);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      retrouver(o);
    }
  }

  function retrouverPremier() {
    const o = comptoir.elements[0];
    if (o) {
      ouvert = false;
      retrouver(o);
    }
  }
</script>

<section
  class="comptoir"
  class:survol-depot={survol || ui.glisse}
  class:ouvert
  aria-labelledby="titre-comptoir"
  ondragenter={surEntree}
  ondragover={surPassage}
  ondragleave={surSortie}
  ondrop={surDepot}
>
  <button class="feuille-poignee" class:rebond aria-expanded={ouvert} aria-controls="feuille-corps" onclick={() => (ouvert = !ouvert)}>
    <span class="ico-comptoir"><Icone nom="comptoir" /></span>
    {#if n > 0}<span class="badge-compte">{n}</span>{/if}
    <span class="t"><b>Le comptoir</b><small>{resume}</small></span>
    <span class="pile-mini">
      {#each comptoir.elements.slice(0, 3) as o (`${o.racine}:${o.chemin}`)}
        <Vignette element={o} />
      {/each}
    </span>
  </button>
  <div class="feuille-corps" id="feuille-corps">
    <div class="comptoir-tete">
      <h2 id="titre-comptoir"><Icone nom="comptoir" />Le comptoir</h2>
      <p class="comptoir-resume" aria-live="polite">
        {#if n > 0}<strong>{compte(n, 'élément')}</strong> · {taille(comptoir.total)}{:else}Rien de posé pour l'instant{/if}
      </p>
      {#if origines.length > 0}
        <div class="comptoir-origines" aria-label="Provenances">
          {#each origines as origine (origine)}<span class="origine">{origine}</span>{/each}
          {#if enPlus > 0}<span class="origine">+{enPlus}</span>{/if}
        </div>
      {/if}
      <div class="comptoir-bas">
        <button class="btn" aria-disabled={n === 0} onclick={() => n > 0 && comptoir.vider()}><Icone nom="croix" />Vider</button>
      </div>
    </div>

    <div class="plateau" class:serre={n > 7} role="list" aria-label="Fichiers posés sur le comptoir">
      {#if n === 0}
        <div class="plateau-vide" role="listitem">
          <Icone nom="main" />
          <div>
            <strong>Le comptoir est libre</strong>Glissez un fichier ici, ou sélectionnez-le et appuyez sur <kbd>C</kbd>.
          </div>
        </div>
      {:else}
        {#each comptoir.elements as o, k (`${o.racine}:${o.chemin}`)}
          {@const cle = `${o.racine}:${o.chemin}`}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
          <div
            class="objet"
            class:pose={comptoir.arrivees.has(cle)}
            role="listitem"
            tabindex="0"
            style:--r="{inclinaison(cle)}deg"
            style:z-index={k + 1}
            aria-label="{o.nom}, {o.dossier ? 'dossier' : taille(o.taille)}, venu de {o.origine}. Entrée pour le retrouver, Suppr pour le retirer."
            title="{o.nom} · {o.origine}"
            onkeydown={(ev) => toucheObjet(ev, o)}
            ondblclick={() => retrouver(o)}
          >
            <Vignette element={o} />
            <span class="objet-nom">{o.nom}</span>
            <span class="objet-orig"><Icone nom="dossier" />{o.origine}</span>
            <button class="retirer" aria-label="Retirer {o.nom} du comptoir" onclick={() => comptoir.retirer([o])}><Icone nom="croix" /></button>
          </div>
        {/each}
      {/if}
    </div>

    <div class="comptoir-actions" role="group" aria-label="Que faire du comptoir ?">
      <button class="act act-principale" aria-disabled={n === 0} onclick={() => n > 0 && telecharger(comptoir.elements)}>
        <Icone nom="archive" />{n === 1 && !comptoir.elements[0].dossier ? 'Télécharger' : 'Télécharger en zip'}
      </button>
      <button class="act" aria-disabled={n === 0} onclick={() => n > 0 && rangerVers(comptoir.elements, 'deplacer')}><Icone nom="deplacer" />Déplacer…</button>
      <button class="act" aria-disabled={n === 0} onclick={() => n > 0 && rangerVers(comptoir.elements, 'copier')}><Icone nom="copier" />Copier…</button>
      <button class="act" aria-disabled={n === 0} onclick={retrouverPremier}><Icone nom="oeil" />Retrouver</button>
      <button class="act" aria-disabled={n === 0} onclick={() => n > 0 && comptoir.vider()}><Icone nom="croix" />Vider</button>
      <p class="comptoir-bientot">Liens de partage et transferts : bientôt sur ce comptoir.</p>
    </div>
  </div>
</section>
