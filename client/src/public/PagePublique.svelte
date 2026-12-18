<script>
  import { onMount } from 'svelte';

  import { api } from '../lib/api.js';
  import { basculerTheme, theme } from '../lib/etat.svelte.js';
  import Icone from '../composants/Icone.svelte';
  import Marque from '../composants/Marque.svelte';
  import Toasts from '../composants/Toasts.svelte';
  import PubDepot from './PubDepot.svelte';
  import PubFin from './PubFin.svelte';
  import PubTelechargement from './PubTelechargement.svelte';
  import PubVerrou from './PubVerrou.svelte';

  /**
   * Page publique d'un partage : /r/<jeton> (lien), /t/<jeton> (transfert),
   * /d/<jeton> (demande File-moi). Le jeton ne quitte jamais la page :
   * Referrer-Policy no-referrer côté serveur.
   */
  const jeton = location.pathname.match(/^\/[rtd]\/([A-Za-z0-9_-]{22})\/?$/)?.[1] ?? null;
  const base = `/public/${jeton}`;
  const DELAI_MS = 45_000;

  /** @type {any} */
  let partage = $state(null);
  /** @type {{ statut: number, message: string } | null} */
  let erreur = $state(null);
  let chargement = $state(true);

  onMount(async () => {
    if (!jeton) {
      erreur = { statut: 404, message: "Ce lien n'existe pas, ou plus." };
      chargement = false;
      return;
    }
    try {
      // Délai large : des disques en veille peuvent mettre plusieurs secondes à répondre.
      const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(DELAI_MS) : undefined;
      const reponse = await api(base, { signal });
      if (!reponse?.partage) throw new Error('Réponse inattendue du serveur.');
      partage = reponse.partage;
      if (partage.titre) document.title = `${partage.titre} · Re:File`;
    } catch (e) {
      const x = /** @type {import('../lib/api.js').ErreurApi} */ (e);
      // Statut -1 : pas une réponse de l'API (réponse d'un proxy, erreur du navigateur).
      erreur = { statut: Number.isInteger(x?.statut) ? x.statut : -1, message: x?.message };
    } finally {
      chargement = false;
    }
  });

  /** Partage rouvert (mot de passe saisi) ou fermé pendant la visite (410). @param {any} p */
  const mettreAJour = (p) => (partage = p);
  /** @param {number} statut @param {string} message */
  const echouer = (statut, message) => (erreur = { statut, message });
</script>

<div class="dest">
  <header class="dest-tete">
    <span class="marque"><Marque /></span>
    {#if partage?.serveur}
      <span class="serveur"><Icone nom="bouclier" />Transmis depuis {partage.serveur}, un serveur personnel</span>
    {/if}
    <span class="droite">
      <button
        type="button"
        class="btn-icone btn-theme"
        aria-label={theme.valeur === 'sombre' ? 'Passer en thème clair' : 'Passer en thème sombre'}
        aria-pressed={theme.valeur === 'sombre'}
        onclick={basculerTheme}><Icone nom="soleil" classe="ico-soleil" /><Icone nom="lune" classe="ico-lune" /></button
      >
    </span>
  </header>
  <main id="dest-main" class="dest-main">
    <!-- Une erreur d'affichage donne un message, jamais une page vide. -->
    <svelte:boundary onerror={(e) => console.error(e)}>
      {#if chargement}
        <div class="dest-attente" role="status"><p>Ouverture du partage…</p></div>
      {:else if erreur}
        <PubFin statut={erreur.statut} message={erreur.message} />
      {:else if partage.statut !== 'actif'}
        <PubFin statut={410} {partage} />
      {:else if partage.verrouille}
        <PubVerrou {partage} {base} ouvert={mettreAJour} />
      {:else if partage.type === 'demande'}
        <PubDepot {partage} {jeton} {echouer} />
      {:else}
        <PubTelechargement {partage} {base} {echouer} />
      {/if}

      {#snippet failed()}
        <PubFin statut={-1} />
      {/snippet}
    </svelte:boundary>
  </main>
  <footer class="dest-pied"><span class="marque-mot">Re<span class="marque-deux">:</span>File</span> · partage auto-hébergé, sans publicité ni pisteur</footer>
</div>
<Toasts />
