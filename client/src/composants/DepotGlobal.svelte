<script>
  import { toast, ui } from '../lib/etat.svelte.js';
  import { envoyer, lireDepot } from '../lib/envois.svelte.js';
  import { ex } from '../lib/explorateur.svelte.js';
  import { nomLieu, peutEcrireIci } from '../lib/fichiers.svelte.js';
  import { ouvrirRefiler, peutRefiler } from '../lib/partages.svelte.js';
  import Icone from './Icone.svelte';

  /** @type {{ bloque: () => boolean }} */
  let { bloque } = $props();

  let visible = $state(false);
  /** @type {'comptoir' | 'dossier' | null} */
  let zone = $state(null);
  let profondeur = 0;

  const possible = $derived(visible && peutEcrireIci());
  const nom = $derived(ex.racine ? nomLieu({ racine: ex.racine, chemin: ex.chemin }) : 'ce dossier');

  /** Seuls les fichiers venus du bureau ouvrent la zone (pas un glisser depuis la liste). @param {DragEvent} ev */
  const duBureau = (ev) => !ui.glisse && Boolean(ev.dataTransfer?.types.includes('Files'));

  /** @param {DragEvent} ev */
  function entree(ev) {
    if (!duBureau(ev) || bloque()) return;
    profondeur += 1;
    visible = true;
  }

  /** @param {DragEvent} ev */
  function sortie(ev) {
    if (!duBureau(ev)) return;
    profondeur = Math.max(0, profondeur - 1);
    if (profondeur === 0) fermer();
  }

  /** @param {DragEvent} ev */
  function passage(ev) {
    if (!duBureau(ev) || !visible || !ev.dataTransfer) return;
    ev.preventDefault();
    const z = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest?.('.depot-zone'));
    zone = /** @type {any} */ (z?.dataset.zone ?? null);
    ev.dataTransfer.dropEffect = zone === 'dossier' && possible ? 'copy' : zone === 'comptoir' ? 'copy' : 'none';
  }

  /** @param {DragEvent} ev */
  async function depot(ev) {
    if (!duBureau(ev) || !visible || !ev.dataTransfer) return;
    ev.preventDefault();
    const choix = zone;
    const dest = ex.racine ? { racine: ex.racine, chemin: ex.chemin } : null;
    const ok = possible;
    fermer();
    if (choix === 'comptoir') {
      // Les fichiers du bureau partent dans un transfert (dossiers ignorés).
      const { fichiers } = await lireDepot(ev.dataTransfer);
      if (!peutRefiler()) toast('Les invités ne peuvent pas transférer de fichiers.', { ico: 'info' });
      else if (fichiers.length > 0) ouvrirRefiler('transfert', { locaux: fichiers.map((f) => f.fichier) });
      return;
    }
    if (choix !== 'dossier' || !ok || !dest) return;
    // Les entrées du dépôt ne se lisent que pendant l'événement : lecture immédiate.
    const lu = lireDepot(ev.dataTransfer);
    const { fichiers, dossiers } = await lu;
    envoyer(fichiers, dossiers, dest);
  }

  function fermer() {
    profondeur = 0;
    visible = false;
    zone = null;
  }
</script>

<svelte:window ondragenter={entree} ondragleave={sortie} ondragover={passage} ondrop={depot} ondragend={fermer} />

{#if visible}
  <div class="depot-global" aria-hidden="true">
    <div class="depot-zones">
      <div class="depot-zone" class:actif={zone === 'comptoir'} data-zone="comptoir">
        <Icone nom="comptoir" /><strong>Poser sur le comptoir</strong><span>pour les refiler ensuite : lien, transfert, personne</span>
      </div>
      <div class="depot-zone" class:actif={zone === 'dossier' && possible} class:interdit={!possible} data-zone="dossier">
        <Icone nom="envoi" /><strong>Envoyer dans <em>{possible ? nom : 'ce dossier'}</em></strong>
        <span>{possible ? 'les fichiers et dossiers seront rangés directement ici' : 'Impossible ici : ouvrez un dossier modifiable'}</span>
      </div>
    </div>
  </div>
{/if}
<p class="vh" aria-live="polite">{visible ? (possible ? `Déposez pour envoyer dans ${nom}.` : 'Ouvrez un dossier modifiable pour y envoyer des fichiers.') : ''}</p>
