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
      partage = (await api(base)).partage;
      if (partage.titre) document.title = `${partage.titre} · Re:File`;
    } catch (e) {
      const x = /** @type {import('../lib/api.js').ErreurApi} */ (e);
      erreur = { statut: x.statut, message: x.message };
    } finally {
      chargement = false;
    }
  });

  /** Partage rouvert (mot de passe saisi) ou fermé pendant la visite (410). @param {any} p */
  const mettreAJour = (p) => (partage = p);
  /** @param {number} statut @param {string} message */
  const echouer = (statut, message) => (erreur = { statut, message });
</script>

<div class="pub">
  <header class="pub-tete">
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
  <main id="pub-main" class="pub-main">
    {#if chargement}
      <div class="pub-attente" role="status"><span class="vh">Chargement…</span></div>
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
  </main>
  <footer class="pub-pied"><span class="marque-mot">Re<span class="marque-deux">:</span>File</span> · partage auto-hébergé, sans publicité ni pisteur</footer>
</div>
<Toasts />
