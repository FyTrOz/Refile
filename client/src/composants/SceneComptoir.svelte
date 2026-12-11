<script>
  import Icone from './Icone.svelte';
  import Marque from './Marque.svelte';

  /** Scène décorative des écrans d'accueil : des fichiers posés sur le comptoir, prêts à partir. */
  /** @type {{ accroche?: string }} */
  let { accroche = "Les fichiers du serveur, à portée de main : on les pose sur le comptoir, d'où qu'ils viennent, et on les refile en un geste." } = $props();
</script>

<div class="cx-scene" aria-hidden="true">
  <span class="marque"><Marque /></span>
  <div class="cx-accroche">
    <p class="cx-slogan">Posez. Rassemblez. <em>Refilez.</em></p>
    <p>{accroche}</p>
  </div>
  <div class="cx-illu">
    <svg class="arc" viewBox="0 0 260 110"><path d="M10 100C60 0 200 0 250 70"></path></svg>
    <div class="gens">
      <span class="avatar scene-a1"><Icone nom="utilisateur" classe="ico-s" /></span>
      <span class="avatar scene-a2"><Icone nom="utilisateur" classe="ico-s" /></span>
      <span class="avatar groupe scene-a3"><Icone nom="groupe" classe="ico-s" /></span>
      <span class="avatar scene-a4"><Icone nom="utilisateur" classe="ico-s" /></span>
    </div>
    <div class="plan"></div>
    <div class="carte-f scene-c1"><span class="vg vg-photo"></span><i></i></div>
    <div class="carte-f scene-c2"><span class="vg vg-pdf"><b></b><span class="vg-ext">PDF</span></span><i></i></div>
    <div class="carte-f scene-c3"><span class="vg vg-photo"></span><i></i></div>
  </div>
</div>
