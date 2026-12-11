<script>
  import { onMount } from 'svelte';

  import { quandSessionPerdue } from './lib/api.js';
  import { annonce, chargerSession, session, toast } from './lib/etat.svelte.js';
  import Connexion from './ecrans/Connexion.svelte';
  import Installation from './ecrans/Installation.svelte';
  import Application from './ecrans/Application.svelte';
  import Toasts from './composants/Toasts.svelte';
  import Icone from './composants/Icone.svelte';

  /** @type {string | null} */
  let erreur = $state(null);

  async function demarrer() {
    erreur = null;
    try {
      await chargerSession();
    } catch (e) {
      erreur = /** @type {Error} */ (e).message;
    }
  }

  onMount(() => {
    demarrer();
    return quandSessionPerdue(() => {
      if (!session.utilisateur) return;
      session.utilisateur = null;
      toast('Votre session a expiré. Reconnectez-vous.', { ico: 'cadenas' });
      chargerSession().catch(() => {});
    });
  });
</script>

{#if erreur}
  <main class="ecran ecran-erreur">
    <div class="vide">
      <Icone nom="alerte" classe="ico-l" />
      <h1>Refile ne répond pas</h1>
      <p>{erreur}</p>
      <button class="btn btn-accent" onclick={demarrer}><Icone nom="regenerer" />Réessayer</button>
    </div>
  </main>
{:else if !session.charge}
  <div class="ecran ecran-attente" aria-busy="true" aria-label="Chargement"></div>
{:else if session.utilisateur}
  <Application />
{:else if session.installation}
  <Installation />
{:else}
  <Connexion />
{/if}

<Toasts />
<div class="vh" aria-live="polite">{annonce.texte}</div>
