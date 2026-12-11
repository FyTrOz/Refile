<script>
  import { retirerToast, toasts } from '../lib/etat.svelte.js';
  import Icone from './Icone.svelte';
</script>

<div class="toasts" aria-live="polite" aria-relevant="additions">
  {#each toasts.liste as t (t.id)}
    <div class="toast" class:sort={t.sortie} role="status">
      <Icone nom={t.ico ?? 'coche'} />
      <div class="toast-texte">
        {t.texte}
        {#if t.sous}<small>{t.sous}</small>{/if}
        {#if t.progres !== undefined}
          <div class="toast-progres" role="progressbar" aria-label={t.texte} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(t.progres * 100)}>
            <i style:transform="scaleX({t.progres})"></i>
          </div>
        {/if}
      </div>
      {#if t.action}
        <button
          class="btn btn-s"
          type="button"
          onclick={() => {
            t.action?.faire();
            retirerToast(t.id);
          }}>{t.action.libelle}</button
        >
        {#if !t.persistant}<div class="toast-barre" style:animation-duration="{t.duree}ms"></div>{/if}
      {/if}
    </div>
  {/each}
</div>
