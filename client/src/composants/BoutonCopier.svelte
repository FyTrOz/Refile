<script>
  import { copier } from '../lib/partages.svelte.js';
  import { annoncer } from '../lib/etat.svelte.js';
  import Icone from './Icone.svelte';

  /** @type {{ texte: string, classe?: string, libelle?: string }} */
  let { texte, classe = 'btn btn-accent', libelle = 'Copier' } = $props();

  let copie = $state(false);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteur;

  async function faire() {
    if (await copier(texte)) {
      copie = true;
      annoncer('Lien copié dans le presse-papiers');
      clearTimeout(minuteur);
      minuteur = setTimeout(() => (copie = false), 1800);
    }
  }
</script>

<button type="button" class="{classe} btn-copier" class:copie onclick={faire}>
  <span class="etat-copie"><Icone nom="copier" />{libelle}</span>
  <span class="etat-ok" aria-hidden="true"><Icone nom="coche" />Copié</span>
</button>
