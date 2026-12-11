<script>
  import { cheminSvg, matrice } from '../lib/qr.js';

  /** @type {{ texte: string, legende?: string }} */
  let { texte, legende = '' } = $props();

  const qr = $derived.by(() => {
    const q = matrice(texte, { ecc: 'M' });
    return { cote: q.taille + 4, d: cheminSvg(q, 2) };
  });
</script>

<div class="qr-boite">
  {#key texte}
    <svg class="qr" viewBox="0 0 {qr.cote} {qr.cote}" role="img" aria-label="QR code du lien" shape-rendering="crispEdges"
      ><path fill="currentColor" d={qr.d} /></svg
    >
  {/key}
  {#if legende}<small>{legende}</small>{/if}
</div>
