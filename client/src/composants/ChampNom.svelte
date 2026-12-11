<script>
  import { ui } from '../lib/etat.svelte.js';
  import { renommer } from '../lib/fichiers.svelte.js';

  /**
   * Saisie du nom dans la liste : Entrée valide, Échap annule, quitter le champ valide.
   * @type {{ element: import('../lib/explorateur.svelte.js').Element }}
   */
  let { element } = $props();

  // Valeur de départ seulement : la saisie appartient ensuite au champ.
  // svelte-ignore state_referenced_locally
  let valeur = $state(element.nom);
  let erreur = $state(false);
  let occupe = false;
  /** @type {HTMLInputElement | undefined} */
  let champ = $state();
  let fini = false;

  /** @param {HTMLInputElement} champ */
  function preparer(champ) {
    champ.focus();
    // Le nom sans l'extension est sélectionné : on renomme sans la perdre.
    const point = element.nom.lastIndexOf('.');
    champ.setSelectionRange(0, !element.dossier && point > 0 ? point : element.nom.length);
  }

  function secouer() {
    erreur = false;
    requestAnimationFrame(() => (erreur = true));
    champ?.focus();
  }

  function fermer() {
    fini = true;
    ui.edition = null;
    ui.focusListe += 1;
  }

  async function valider() {
    if (fini || occupe) return;
    const v = valeur.trim();
    if (v === element.nom) {
      fermer();
      return;
    }
    if (!v || /[/\\]/.test(v)) {
      secouer();
      return;
    }
    occupe = true;
    const ok = await renommer(element, v, { silencieux: ui.edition?.nouveau === true });
    occupe = false;
    if (ok) fermer();
    else secouer();
  }

  /** @param {KeyboardEvent} ev */
  function touche(ev) {
    ev.stopPropagation();
    if (ev.key === 'Enter') {
      ev.preventDefault();
      valider();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      fermer();
    }
  }
</script>

<input
  type="text"
  class:erreur
  bind:this={champ}
  bind:value={valeur}
  aria-label="Nouveau nom pour {element.nom}"
  aria-invalid={erreur}
  spellcheck="false"
  autocomplete="off"
  maxlength="255"
  use:preparer
  onkeydown={touche}
  onblur={() => valider()}
  onclick={(ev) => ev.stopPropagation()}
  ondblclick={(ev) => ev.stopPropagation()}
/>
