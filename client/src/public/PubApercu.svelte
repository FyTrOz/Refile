<script>
  import { categorie } from '../../../src/commun/types.js';
  import { dialogue } from '../lib/dialogue.js';
  import { taille } from '../lib/format.js';
  import Icone from '../composants/Icone.svelte';
  import Vignette from '../composants/Vignette.svelte';

  /**
   * Aperçu d'une image, d'une vidéo ou d'un son d'un partage, dans la page.
   * Ouvrir le fichier seul dans un onglet ne marche pas pour la vidéo et le son :
   * servi avec la CSP « sandbox », le lecteur du navigateur reste noir.
   * @type {{ objet: { nom: string, taille: number | null, url?: string } | null, fermer: () => void, telecharge: () => void }}
   */
  let { objet, fermer, telecharge } = $props();

  /** Adresse dont la lecture a échoué (format que le navigateur ne lit pas). */
  let echecUrl = $state(/** @type {string | null} */ (null));
  const cat = $derived(objet ? categorie(objet.nom) : 'autre');
  const echec = $derived(Boolean(objet?.url) && echecUrl === objet?.url);
  const echouer = () => (echecUrl = objet?.url ?? null);
</script>

<dialog class="apercu" aria-labelledby="dest-apercu-titre" use:dialogue={{ ouvert: objet !== null, fermer }}>
  {#if objet?.url}
    <div class="apercu-boite">
      <div class="apercu-tete">
        <Vignette element={{ racine: '', chemin: '', nom: objet.nom, dossier: false }} miniature={false} />
        <div class="t">
          <h2 id="dest-apercu-titre">{objet.nom}</h2>
          <p class="meta">{taille(objet.taille ?? 0)}</p>
        </div>
        <a class="btn-icone" href="{objet.url}&telecharger=1" download aria-label="Télécharger" title="Télécharger" onclick={telecharge}
          ><Icone nom="telecharger" /></a
        >
        <button type="button" class="btn-icone" aria-label="Fermer l'aperçu (Échap)" onclick={fermer}><Icone nom="croix" /></button>
      </div>
      <div class="apercu-corps" class:apercu-media={!echec && (cat === 'video' || cat === 'audio')}>
        {#if echec}
          <div class="apercu-autre">
            <Vignette element={{ racine: '', chemin: '', nom: objet.nom, dossier: false }} miniature={false} />
            <p>Ce navigateur ne sait pas lire ce fichier. Téléchargez-le pour l'ouvrir avec une application.</p>
            <a class="btn btn-accent" href="{objet.url}&telecharger=1" download onclick={telecharge}
              ><Icone nom="telecharger" />Télécharger ({taille(objet.taille ?? 0)})</a
            >
          </div>
        {:else if cat === 'image'}
          <img class="apercu-photo" src={objet.url} alt={objet.nom} onerror={echouer} />
        {:else if cat === 'video'}
          <!-- svelte-ignore a11y_media_has_caption -->
          <video class="apercu-video" src={objet.url} controls autoplay playsinline preload="metadata" onerror={echouer}></video>
        {:else}
          <div class="apercu-audio">
            <audio src={objet.url} controls autoplay preload="metadata" onerror={echouer}></audio>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</dialog>
