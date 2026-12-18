<script>
  import { aMiniature, categorie, extension } from '../../../src/commun/types.js';
  import { urlImageMedia, urlMiniature } from '../lib/api.js';
  import { capacites } from '../lib/capacites.svelte.js';
  import { teinte } from '../lib/format.js';
  import Icone from './Icone.svelte';

  /**
   * Vignette d'un élément : icône teintée par type, ou miniature de l'image.
   * @type {{ element: { racine: string, chemin: string, nom: string, dossier: boolean, modifie?: number | null,
   *   estRacine?: boolean }, miniature?: boolean, source?: string }}
   * source : adresse de la miniature quand elle ne vient pas de l'explorateur (page publique).
   */
  let { element, miniature = true, source } = $props();

  const ICONES = /** @type {Record<string, string>} */ ({
    image: 'image', video: 'video', audio: 'audio', pdf: 'pdf', texte: 'texte', code: 'code', markdown: 'texte',
    archive: 'archive', document: 'document', tableur: 'tableur', presentation: 'presentation', autre: 'fichier',
  });
  const TEINTES = /** @type {Record<string, number>} */ ({
    image: 200, video: 260, audio: 330, pdf: 5, texte: 30, code: 210, markdown: 30,
    archive: 45, document: 215, tableur: 140, presentation: 20, autre: 35,
  });

  let echec = $state(false);
  // Image du film reçue : jusque-là, fond teinté qui pulse (pas de carré noir).
  let filmCharge = $state(false);
  const cat = $derived(element.dossier ? 'dossier' : categorie(element.nom));
  const h = $derived(element.dossier ? 150 + (teinte(element.nom) % 20) : TEINTES[cat] ?? 35);
  const ext = $derived(element.dossier ? '' : extension(element.nom).slice(0, 4).toUpperCase());
  const avecMiniature = $derived(miniature && !element.dossier && !echec && aMiniature(element.nom));
  // Image du film (ffmpeg), dans l'explorateur seulement.
  const imageVideo = $derived(miniature && !source && !element.dossier && !echec && capacites.medias && cat === 'video');
</script>

{#if element.dossier}
  <span class="vg vg-dossier" style:--h={h}><Icone nom={element.estRacine ? 'disque' : 'dossier'} /></span>
{:else if avecMiniature}
  <span class="vg vg-photo" style:--h={h}>
    <img
      src={source ?? urlMiniature(element.racine, element.chemin, element.modifie)}
      alt=""
      loading="lazy"
      decoding="async"
      draggable="false"
      onerror={() => (echec = true)}
    />
  </span>
{:else if imageVideo}
  <span class="vg vg-photo vg-film" class:charge={filmCharge} style:--h={h}>
    <img
      src={urlImageMedia(element.racine, element.chemin, element.modifie)}
      alt=""
      loading="lazy"
      decoding="async"
      draggable="false"
      onload={() => (filmCharge = true)}
      onerror={() => (echec = true)}
    />
    <Icone nom="lecture" />
  </span>
{:else if cat === 'video'}
  <span class="vg vg-video" style:--h={h}><Icone nom="lecture" /><span class="vg-ext">{ext}</span></span>
{:else if cat === 'pdf'}
  <span class="vg vg-pdf"><b></b><span class="vg-ext">PDF</span></span>
{:else}
  <span class="vg" style:--h={h}><Icone nom={ICONES[cat] ?? 'fichier'} />{#if ext}<span class="vg-ext">{ext}</span>{/if}</span>
{/if}
