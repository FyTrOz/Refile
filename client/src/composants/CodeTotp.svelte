<script>
  /**
   * Saisie d'un code à 6 chiffres en 6 cases. Le collage d'un code complet et
   * le remplissage automatique (autocomplete="one-time-code") sont acceptés.
   * @type {{ valeur: string, erreur?: boolean }}
   */
  let { valeur = $bindable(''), erreur = false } = $props();

  /** @type {HTMLInputElement[]} */
  const cases = [];
  let chiffres = $state(['', '', '', '', '', '']);

  $effect(() => {
    if (valeur === '' && chiffres.some(Boolean)) {
      chiffres = ['', '', '', '', '', ''];
      cases[0]?.focus();
    }
  });

  $effect(() => {
    cases[0]?.focus();
  });

  function publier() {
    valeur = chiffres.join('');
  }

  /** @param {number} i @param {Event} e */
  function saisir(i, e) {
    const champ = /** @type {HTMLInputElement} */ (e.currentTarget);
    const nombres = champ.value.replace(/\D/g, '');
    if (nombres.length > 1) {
      // Code collé ou rempli automatiquement.
      for (let k = 0; k < 6; k += 1) chiffres[k] = nombres[k] ?? chiffres[k] ?? '';
      publier();
      cases[Math.min(5, nombres.length - 1 + i)]?.focus();
      return;
    }
    chiffres[i] = nombres;
    champ.value = nombres;
    publier();
    if (nombres && i < 5) cases[i + 1]?.focus();
  }

  /** @param {number} i @param {KeyboardEvent} e */
  function touche(i, e) {
    if (e.key === 'Backspace' && !chiffres[i] && i > 0) {
      chiffres[i - 1] = '';
      publier();
      cases[i - 1]?.focus();
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && i > 0) cases[i - 1]?.focus();
    else if (e.key === 'ArrowRight' && i < 5) cases[i + 1]?.focus();
  }
</script>

<div class="totp" class:erreur role="group" aria-label="Code de vérification à 6 chiffres">
  {#each chiffres as chiffre, i (i)}
    <input
      bind:this={cases[i]}
      value={chiffre}
      class:rempli={chiffre !== ''}
      inputmode="numeric"
      autocomplete={i === 0 ? 'one-time-code' : 'off'}
      maxlength={i === 0 ? 6 : 1}
      aria-label="Chiffre {i + 1}"
      oninput={(e) => saisir(i, e)}
      onkeydown={(e) => touche(i, e)}
    />
  {/each}
</div>
