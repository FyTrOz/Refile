<script>
  import { dialogue } from '../lib/dialogue.js';
  import { ed } from '../lib/edition.svelte.js';
  import EditeurTexte from './EditeurTexte.svelte';
  import Icone from './Icone.svelte';

  /**
   * Écrans étroits (le panneau de droite n'y tient pas) : le fichier s'ouvre
   * dans une feuille, à droite sur tablette, montée du bas sur téléphone.
   * <dialog> modal : focus gardé dedans, Échap (en consultation) et clic sur
   * le fond ferment ; en modification, Échap revient d'abord à la consultation.
   */

  let sale = $state(false);
  let demandeFermeture = $state(false);

  function fermer() {
    if (sale) demandeFermeture = true;
    else ed.feuille = null;
  }
</script>

<dialog class="feuille-edition" aria-label={ed.feuille.nom} use:dialogue={{ ouvert: true, fermer }}>
  <span class="fe-poignee" aria-hidden="true"></span>
  <button class="btn-icone btn-s feuille-fermer" aria-label="Fermer (Échap)" title="Fermer (Échap)" onclick={fermer}><Icone nom="croix" /></button>
  {#key ed.feuille.cle}
    <EditeurTexte fichier={ed.feuille} bind:sale bind:demandeFermeture surFermer={() => (ed.feuille = null)} />
  {/key}
</dialog>
