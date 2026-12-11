<script>
  import { api } from '../lib/api.js';
  import { appliquerSession, session } from '../lib/etat.svelte.js';
  import Icone from '../composants/Icone.svelte';
  import Marque from '../composants/Marque.svelte';
  import SceneComptoir from '../composants/SceneComptoir.svelte';

  let identifiant = $state('');
  let nom = $state('');
  let email = $state('');
  let motDePasse = $state('');
  let confirmation = $state('');
  let code = $state('');
  let voir = $state(false);
  let envoi = $state(false);
  let demanderCode = $state(!session.installationLocale);
  /** @type {{ texte: string, champ?: string } | null} */
  let erreur = $state(null);

  const assezLong = $derived(motDePasse.length >= 10);
  const identiques = $derived(confirmation.length > 0 && confirmation === motDePasse);

  /** @param {SubmitEvent} e */
  async function soumettre(e) {
    e.preventDefault();
    if (envoi) return;
    erreur = null;
    if (!identifiant.trim()) {
      erreur = { texte: 'Choisissez un identifiant.', champ: 'identifiant' };
      return;
    }
    if (!assezLong) {
      erreur = { texte: 'Le mot de passe doit faire au moins 10 caractères.', champ: 'mot_de_passe' };
      return;
    }
    if (!identiques) {
      erreur = { texte: 'Les deux mots de passe ne correspondent pas.', champ: 'confirmation' };
      return;
    }
    envoi = true;
    try {
      const r = await api('/installation', {
        methode: 'POST',
        corps: { identifiant: identifiant.trim(), nom: nom.trim(), email: email.trim(), mot_de_passe: motDePasse, code: code.trim() },
      });
      appliquerSession(r);
    } catch (err) {
      const d = /** @type {any} */ (err).donnees ?? {};
      if (d.code) demanderCode = true;
      erreur = { texte: /** @type {Error} */ (err).message, champ: d.champ ?? (d.code ? 'code' : undefined) };
    } finally {
      envoi = false;
    }
  }
</script>

<div class="ecran ecran-connexion">
  <SceneComptoir accroche="Bienvenue sur Refile. Créez le compte administrateur : il pourra ensuite inviter les autres et régler les droits de chaque dossier." />
  <main class="cx-panneau">
    <form class="cx-form etape" onsubmit={soumettre} novalidate>
      <span class="marque cx-marque-mobile" aria-hidden="true"><Marque /></span>
      <h1 class="cx-titre">Premier lancement</h1>
      <p class="sous">Créez le compte administrateur de <b>{session.serveur}</b>.</p>
      {#if erreur}
        <div class="alerte-boite" role="alert"><Icone nom="alerte" /><span>{erreur.texte}</span></div>
      {/if}
      {#if demanderCode}
        <div class="champ">
          <label for="in-code">Code d'installation</label>
          <input
            class="entree"
            class:erreur={erreur?.champ === 'code'}
            id="in-code"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            bind:value={code}
          />
          <span class="aide-champ">Affiché dans les journaux du conteneur, car vous n'êtes pas sur le réseau local.</span>
        </div>
      {/if}
      <div class="champ">
        <label for="in-id">Identifiant</label>
        <input
          class="entree"
          class:erreur={erreur?.champ === 'identifiant'}
          id="in-id"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          bind:value={identifiant}
        />
      </div>
      <div class="champ">
        <label for="in-nom">Nom affiché <span class="aide-champ">facultatif</span></label>
        <input class="entree" id="in-nom" autocomplete="name" bind:value={nom} />
      </div>
      <div class="champ">
        <label for="in-email">E-mail <span class="aide-champ">facultatif</span></label>
        <input class="entree" class:erreur={erreur?.champ === 'email'} id="in-email" type="email" autocomplete="email" bind:value={email} />
      </div>
      <div class="champ">
        <label for="in-mdp">Mot de passe</label>
        <div class="mdp">
          <input
            class="entree"
            class:erreur={erreur?.champ === 'mot_de_passe'}
            id="in-mdp"
            type={voir ? 'text' : 'password'}
            autocomplete="new-password"
            aria-describedby="in-mdp-aide"
            bind:value={motDePasse}
          />
          <button
            type="button"
            aria-label={voir ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            aria-pressed={voir}
            onclick={() => (voir = !voir)}><Icone nom="oeil" /></button
          >
        </div>
        <span class="aide-champ critere" class:ok={assezLong} id="in-mdp-aide"><Icone nom={assezLong ? 'coche' : 'info'} classe="ico-s" />10 caractères au moins</span>
      </div>
      <div class="champ">
        <label for="in-conf">Confirmation</label>
        <input
          class="entree"
          class:erreur={erreur?.champ === 'confirmation'}
          id="in-conf"
          type={voir ? 'text' : 'password'}
          autocomplete="new-password"
          bind:value={confirmation}
        />
      </div>
      <button class="btn btn-accent btn-l" type="submit" disabled={envoi}>{envoi ? 'Création…' : 'Créer le compte et entrer'}</button>
      <p class="cx-pied"><Icone nom="bouclier" />Mot de passe haché avec Argon2id, jamais stocké en clair.</p>
    </form>
  </main>
</div>
