<script>
  import { onMount } from 'svelte';
  import Icone from './Icone.svelte';

  /** Aperçu PDF avec pdf.js, chargé à la demande. Les pages sont dessinées quand elles approchent de l'écran. */
  /** @type {{ url: string }} */
  let { url } = $props();

  /** Au-delà, on propose de télécharger plutôt que de tout afficher. */
  const MAX_PAGES = 300;

  /** @type {HTMLElement | undefined} */
  let conteneur = $state();
  let pages = $state(/** @type {{ n: number, largeur: number, hauteur: number }[]} */ ([]));
  let totalPages = $state(0);
  let erreur = $state(/** @type {string | null} */ (null));
  let chargement = $state(true);

  onMount(() => {
    let detruit = false;
    /** @type {any} */
    let tache = null;
    /** @type {any} */
    let document = null;
    /** @type {IntersectionObserver | null} */
    let observateur = null;
    /** @type {Worker | null} */
    let ouvrier = null;
    /** @type {any} */
    let travailleur = null;
    // Simple registre interne, sans rendu : pas besoin de réactivité.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const dessinees = new Set();

    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        ouvrier = new Worker(new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' });
        travailleur = pdfjs.PDFWorker.create({ port: ouvrier });
        // Sans WebAssembly : la CSP n'autorise pas wasm-unsafe-eval.
        tache = pdfjs.getDocument({ url, worker: travailleur, useWasm: false, enableXfa: false });
        document = await tache.promise;
        if (detruit) return;
        totalPages = document.numPages;
        const largeurDispo = Math.min(900, (conteneur?.clientWidth ?? 800) - 56);
        const premiere = await document.getPage(1);
        const vue = premiere.getViewport({ scale: 1 });
        const echelle = largeurDispo / vue.width;
        pages = Array.from({ length: Math.min(totalPages, MAX_PAGES) }, (_, i) => ({
          n: i + 1,
          largeur: Math.round(vue.width * echelle),
          hauteur: Math.round(vue.height * echelle),
        }));
        chargement = false;
        await Promise.resolve();
        observateur = new IntersectionObserver(
          (entrees) => {
            for (const entree of entrees) {
              if (!entree.isIntersecting) continue;
              const canvas = /** @type {HTMLCanvasElement} */ (entree.target);
              const n = Number(canvas.dataset.page);
              if (dessinees.has(n)) continue;
              dessinees.add(n);
              dessiner(n, canvas, echelle).catch(() => dessinees.delete(n));
            }
          },
          { root: conteneur?.closest('.apercu-corps') ?? null, rootMargin: '600px 0px' },
        );
        requestAnimationFrame(() => {
          for (const c of conteneur?.querySelectorAll('canvas') ?? []) observateur?.observe(c);
        });
      } catch (e) {
        if (!detruit) {
          erreur = /** @type {any} */ (e)?.name === 'PasswordException' ? 'Ce PDF est protégé par un mot de passe.' : 'Impossible de lire ce PDF.';
          chargement = false;
        }
      }
    })();

    /** @param {number} n @param {HTMLCanvasElement} canvas @param {number} echelle */
    async function dessiner(n, canvas, echelle) {
      const page = await document.getPage(n);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const vue = page.getViewport({ scale: echelle * ratio });
      canvas.width = Math.floor(vue.width);
      canvas.height = Math.floor(vue.height);
      await page.render({ canvas, viewport: vue }).promise;
      page.cleanup();
    }

    return () => {
      detruit = true;
      observateur?.disconnect();
      tache?.destroy();
      travailleur?.destroy();
      ouvrier?.terminate();
    };
  });
</script>

<div class="pages" bind:this={conteneur}>
  {#if erreur}
    <p class="message-erreur"><Icone nom="alerte" />{erreur}</p>
  {:else if chargement}
    <div class="page-pdf squelette-page" aria-label="Chargement du PDF"></div>
  {:else}
    {#each pages as p (p.n)}
      <div class="page-pdf-cadre" role="img" aria-label="Page {p.n} sur {totalPages}">
        <canvas class="page-pdf-rendu" data-page={p.n} width={p.largeur} height={p.hauteur} style:width="{p.largeur}px" aria-hidden="true"></canvas>
      </div>
    {/each}
    {#if totalPages > MAX_PAGES}
      <p class="apercu-tronque"><Icone nom="info" classe="ico-s" />Seules les {MAX_PAGES} premières pages sont affichées sur {totalPages}.</p>
    {/if}
  {/if}
</div>
