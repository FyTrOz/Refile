<script>
  import { aMiniature, categorie, extension } from '../../../src/commun/types.js';
  import { urlContenu, urlMiniature } from '../lib/api.js';
  import { comptoir } from '../lib/comptoir.svelte.js';
  import { dialogue } from '../lib/dialogue.js';
  import { date, taille } from '../lib/format.js';
  import { apercu, fermerApercu, poser, telecharger } from '../lib/actions.svelte.js';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';
  import ApercuPdf from './ApercuPdf.svelte';

  /** Taille maximale lue pour un aperçu texte. */
  const LIMITE_TEXTE = 256 * 1024;

  const fichier = $derived(apercu.index >= 0 ? apercu.fichiers[apercu.index] : null);
  const cat = $derived(fichier ? categorie(fichier.nom) : null);
  const ouvert = $derived(fichier !== null);

  let texte = $state(/** @type {{ html?: string, brut?: string, tronque: boolean } | null} */ (null));
  let erreurTexte = $state(/** @type {string | null} */ (null));
  let imageOriginale = $state(false);

  // Lecture du début des fichiers texte, code et markdown (requête Range).
  $effect(() => {
    const f = fichier;
    const c = cat;
    texte = null;
    erreurTexte = null;
    imageOriginale = false;
    if (!f || (c !== 'texte' && c !== 'code' && c !== 'markdown')) return;
    const controleur = new AbortController();
    chargerTexte(f, /** @type {string} */ (c), controleur.signal).catch((e) => {
      if (e.name !== 'AbortError') erreurTexte = e.message;
    });
    return () => controleur.abort();
  });

  /**
   * @param {{ racine: string, chemin: string, nom: string, taille: number | null }} f
   * @param {string} c
   * @param {AbortSignal} signal
   */
  async function chargerTexte(f, c, signal) {
    const reponse = await fetch(urlContenu(f.racine, f.chemin), {
      headers: { Range: `bytes=0-${LIMITE_TEXTE - 1}` },
      credentials: 'same-origin',
      signal,
    });
    if (reponse.status === 416) {
      texte = { brut: '', tronque: false };
      return;
    }
    if (!reponse.ok) throw new Error(`Lecture impossible (erreur ${reponse.status}).`);
    const octets = await reponse.arrayBuffer();
    // stream: true laisse de côté un caractère coupé en fin de morceau.
    const contenu = new TextDecoder('utf-8').decode(octets, { stream: true });
    const tronque = (f.taille ?? 0) > octets.byteLength;
    if (c === 'markdown') {
      const [{ Marked }, { default: DOMPurify }] = await Promise.all([import('marked'), import('dompurify')]);
      // Chrome signale une violation CSP (sans rien exécuter) dès qu'il analyse
      // un attribut on…=, même dans le document inerte de DOMPurify. On renomme
      // ces attributs dans le HTML brut du Markdown pour garder la console
      // propre ; DOMPurify reste la vraie barrière et retire le reste.
      const marked = new Marked({
        gfm: true,
        async: false,
        walkTokens(jeton) {
          if (jeton.type === 'html') jeton.text = jeton.text.replace(/([\s/])on([a-z]+\s*=)/gi, '$1x-on$2');
        },
      });
      DOMPurify.addHook('afterSanitizeAttributes', (noeud) => {
        if (noeud.tagName === 'A') {
          noeud.setAttribute('target', '_blank');
          noeud.setAttribute('rel', 'noopener noreferrer');
        }
      });
      const html = DOMPurify.sanitize(/** @type {string} */ (marked.parse(contenu)), {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'form', 'input', 'button'],
      });
      DOMPurify.removeHook('afterSanitizeAttributes');
      if (!signal.aborted) texte = { html, tronque };
    } else if (c === 'code' && contenu.length <= 120_000) {
      const { default: hljs } = await import('highlight.js/lib/common');
      const langage = extension(f.nom);
      // highlight.js échappe le texte : le résultat ne contient que ses propres balises.
      const html = hljs.getLanguage(langage) ? hljs.highlight(contenu, { language: langage, ignoreIllegals: true }).value : hljs.highlightAuto(contenu).value;
      if (!signal.aborted) texte = { html, tronque };
    } else if (!signal.aborted) {
      texte = { brut: contenu, tronque };
    }
  }

  /** @param {number} delta */
  function naviguer(delta) {
    const suivant = apercu.index + delta;
    if (suivant >= 0 && suivant < apercu.fichiers.length) apercu.index = suivant;
  }

  /** @param {KeyboardEvent} e */
  function touche(e) {
    const cible = /** @type {HTMLElement} */ (e.target);
    if (cible.closest('video, audio, .apercu-texte, .pages')) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      naviguer(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      naviguer(1);
    }
  }

  const urlImage = $derived(
    fichier && cat === 'image'
      ? aMiniature(fichier.nom) && (extension(fichier.nom) !== 'gif' || imageOriginale)
        ? imageOriginale
          ? urlContenu(fichier.racine, fichier.chemin)
          : urlMiniature(fichier.racine, fichier.chemin, fichier.modifie, 1600)
        : urlContenu(fichier.racine, fichier.chemin)
      : '',
  );
</script>

<dialog class="apercu" aria-labelledby="apercu-titre" use:dialogue={{ ouvert, fermer: fermerApercu }} onkeydown={touche}>
  {#if fichier}
    <div class="apercu-boite">
      <div class="apercu-tete">
        <Vignette element={fichier} miniature={false} />
        <div class="t">
          <h2 id="apercu-titre">{fichier.nom}</h2>
          <p class="meta">
            {taille(fichier.taille)} · modifié {date(fichier.modifie)}{#if apercu.fichiers.length > 1}{` · ${apercu.index + 1} sur ${apercu.fichiers.length}`}{/if}
          </p>
        </div>
        <button class="btn btn-s" aria-pressed={comptoir.contient(fichier)} onclick={(ev) => fichier && poser([fichier], { depuis: ev.currentTarget })}
          ><Icone nom="comptoir" classe="ico-s" /><span class="cache-mobile">{comptoir.contient(fichier) ? 'Sur le comptoir' : 'Poser sur le comptoir'}</span></button
        >
        <button class="btn-icone" aria-label="Télécharger" title="Télécharger" onclick={() => fichier && telecharger([fichier])}
          ><Icone nom="telecharger" /></button
        >
        <!-- svelte-ignore a11y_autofocus -->
        <button class="btn-icone" aria-label="Fermer l'aperçu (Échap)" onclick={fermerApercu} autofocus><Icone nom="croix" /></button>
      </div>
      <div class="apercu-corps" class:apercu-media={cat === 'video'}>
        {#if apercu.index > 0}
          <button class="apercu-nav g" aria-label="Fichier précédent" onclick={() => naviguer(-1)}><Icone nom="chevron-g" /></button>
        {/if}
        {#if apercu.index < apercu.fichiers.length - 1}
          <button class="apercu-nav d" aria-label="Fichier suivant" onclick={() => naviguer(1)}><Icone nom="chevron-d" /></button>
        {/if}
        {#key fichier.cle}
          {#if cat === 'image'}
            <img
              class="apercu-photo"
              src={urlImage}
              alt={fichier.nom}
              decoding="async"
              onerror={() => {
                if (!imageOriginale) imageOriginale = true;
              }}
            />
          {:else if cat === 'video'}
            <!-- svelte-ignore a11y_media_has_caption -->
            <video class="apercu-video" src={urlContenu(fichier.racine, fichier.chemin)} controls autoplay preload="metadata"></video>
          {:else if cat === 'audio'}
            <div class="apercu-audio">
              <span class="audio-pochette"><Icone nom="audio" /></span>
              <p class="audio-nom">{fichier.nom.replace(/\.[^.]+$/, '')}</p>
              <audio src={urlContenu(fichier.racine, fichier.chemin)} controls autoplay preload="metadata"></audio>
            </div>
          {:else if cat === 'pdf'}
            <ApercuPdf url={urlContenu(fichier.racine, fichier.chemin)} />
          {:else if cat === 'texte' || cat === 'code' || cat === 'markdown'}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
            <div class="apercu-texte" class:md={cat === 'markdown'} tabindex="0">
              {#if erreurTexte}
                <p class="message-erreur"><Icone nom="alerte" />{erreurTexte}</p>
              {:else if !texte}
                <div class="squelettes-texte" aria-label="Chargement"><i></i><i></i><i></i><i></i></div>
              {:else if texte.html !== undefined && cat === 'markdown'}
                <!-- eslint-disable-next-line svelte/no-at-html-tags -- HTML nettoyé par DOMPurify. -->
                {@html texte.html}
              {:else if texte.html !== undefined}
                <!-- eslint-disable-next-line svelte/no-at-html-tags -- HTML produit par highlight.js, texte échappé. -->
                <pre class="code"><code class="hljs">{@html texte.html}</code></pre>
              {:else if texte.brut === ''}
                <p class="apercu-rien">Ce fichier est vide.</p>
              {:else}
                <pre>{texte.brut}</pre>
              {/if}
              {#if texte?.tronque}
                <p class="apercu-tronque"><Icone nom="info" classe="ico-s" />Aperçu limité aux 256 premiers Ko. Téléchargez le fichier pour le lire en entier.</p>
              {/if}
            </div>
          {:else}
            <div class="apercu-autre">
              <Vignette element={fichier} miniature={false} />
              <p><b>Pas d'aperçu pour ce type de fichier.</b><br />Téléchargez-le pour l'ouvrir avec l'application qui convient.</p>
              <button class="btn btn-accent" onclick={() => fichier && telecharger([fichier])}><Icone nom="telecharger" />Télécharger ({taille(fichier.taille)})</button>
            </div>
          {/if}
        {/key}
      </div>
    </div>
  {/if}
</dialog>
