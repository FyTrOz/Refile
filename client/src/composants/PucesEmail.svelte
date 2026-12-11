<script>
  import Icone from './Icone.svelte';

  /**
   * Adresses e-mail saisies en puces : Entrée, virgule ou espace valident.
   * @type {{ emails: string[], id: string, decrit?: string, placeholder?: string }}
   */
  let { emails = $bindable(), id, decrit, placeholder = 'adresse@exemple.fr, puis Entrée' } = $props();

  let saisie = $state('');
  const VALIDE = /^[^\s@<>()[\],;:"\\]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

  /** @param {string} texte */
  function ajouter(texte) {
    const nouvelles = texte
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e && !emails.includes(e));
    if (nouvelles.length > 0) emails = [...emails, ...nouvelles];
    saisie = '';
  }

  /** @param {KeyboardEvent} ev */
  function touche(ev) {
    if (ev.key === 'Enter' || ev.key === ',' || ev.key === ';') {
      if (saisie.trim()) {
        ev.preventDefault();
        ajouter(saisie);
      }
    } else if (ev.key === 'Backspace' && saisie === '' && emails.length > 0) {
      emails = emails.slice(0, -1);
    }
  }

  /** Adresses à valider avant d'envoyer : la saisie en cours compte aussi. */
  export function valider() {
    if (saisie.trim()) ajouter(saisie);
    return emails.filter((e) => !VALIDE.test(e));
  }
</script>

<div class="puces-email">
  {#each emails as e (e)}
    <span class="email-puce" class:invalide={!VALIDE.test(e)}
      >{e}<button type="button" aria-label="Retirer {e}" onclick={() => (emails = emails.filter((x) => x !== e))}><Icone nom="croix" /></button></span
    >
  {/each}
  <input
    {id}
    type="email"
    autocomplete="off"
    {placeholder}
    aria-describedby={decrit}
    bind:value={saisie}
    onkeydown={touche}
    onblur={() => saisie.trim() && ajouter(saisie)}
  />
</div>
