<script>
  /** Icône du sprite de index.html (trait arrondi, 24 x 24). */
  /** @type {{ nom: string, classe?: string }} */
  let { nom, classe = '' } = $props();
</script>

<svg class="ico {classe}" aria-hidden="true"><use href="#i-{nom}"></use></svg>
