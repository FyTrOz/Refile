<script>
  import { initiales, teinte } from '../lib/format.js';
  import Icone from './Icone.svelte';

  /** @type {{ nom: string, type?: string, classe?: string }} */
  let { nom, type = 'utilisateur', classe = '' } = $props();
</script>

<span class="avatar {classe}" class:groupe={type === 'groupe'} class:externe={type === 'contact'} style:--h={teinte(nom)} aria-hidden="true"
  >{#if type === 'groupe'}<Icone nom="groupe" classe="ico-s" />{:else}{initiales(nom)}{/if}</span
>
