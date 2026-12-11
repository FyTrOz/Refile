<script>
  import { api } from '../lib/api.js';
  import { appliquerSession, session } from '../lib/etat.svelte.js';
  import Icone from '../composants/Icone.svelte';
  import Marque from '../composants/Marque.svelte';
  import SceneComptoir from '../composants/SceneComptoir.svelte';
  import CodeTotp from '../composants/CodeTotp.svelte';

  let identifiant = $state('');
  let motDePasse = $state('');
  let rester = $state(true);
  let voir = $state(false);
  let code = $state('');
  let etape = $state(/** @type {'identifiants' | 'code'} */ ('identifiants'));
  let envoi = $state(false);
  /** @type {{ texte: string, bloque?: boolean } | null} */
  let erreur = $state(null);
  let erreurCode = $state(false);

  /** @type {HTMLInputElement | undefined} */
  let champId = $state();
  /** @type {HTMLInputElement | undefined} */
  let champMdp = $state();

  $effect(() => {
    if (etape === 'identifiants') (identifiant ? champMdp : champId)?.focus();
  });

  /** @param {SubmitEvent} e */
  async function soumettre(e) {
    e.preventDefault();
    if (envoi) return;
    if (!identifiant.trim() || !motDePasse) {
      erreur = { texte: 'Saisissez votre identifiant et votre mot de passe.' };
      return;
    }
    if (etape === 'code' && code.length !== 6) {
      erreurCode = true;
      return;
    }
    envoi = true;
    erreur = null;
    erreurCode = false;
    try {
      const r = await api('/connexion', {
        methode: 'POST',
        corps: { identifiant: identifiant.trim(), mot_de_passe: motDePasse, rester, ...(etape === 'code' ? { code } : {}) },
      });
      appliquerSession(r);
    } catch (err) {
      const d = /** @type {any} */ (err).donnees ?? {};
      if (d.totp && etape === 'identifiants' && !d.bloque) {
        etape = 'code';
      } else {
        erreur = { texte: /** @type {Error} */ (err).message, bloque: Boolean(d.bloque) };
        if (etape === 'code') {
          erreurCode = true;
          code = '';
        } else {
          motDePasse = '';
          champMdp?.focus();
        }
      }
    } finally {
      envoi = false;
    }
  }

  function retour() {
    etape = 'identifiants';
    code = '';
    erreur = null;
  }
</script>

<div class="ecran ecran-connexion">
  <SceneComptoir />
  <main class="cx-panneau">
    <form class="cx-form etape" onsubmit={soumettre} novalidate>
      {#if etape === 'identifiants'}
        <span class="marque cx-marque-mobile" aria-hidden="true"><Marque /></span>
        <h1 class="cx-titre">Bonjour !</h1>
        <p class="sous">Connectez-vous à <b>{session.serveur}</b> pour retrouver votre comptoir.</p>
        {#if erreur}
          <div class="alerte-boite" class:bloque={erreur.bloque} role="alert">
            <Icone nom={erreur.bloque ? 'horloge' : 'alerte'} /><span>{erreur.texte}</span>
          </div>
        {/if}
        <div class="champ">
          <label for="cx-id">Identifiant</label>
          <input
            class="entree"
            id="cx-id"
            name="identifiant"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            required
            bind:value={identifiant}
            bind:this={champId}
          />
        </div>
        <div class="champ">
          <label for="cx-mdp">Mot de passe</label>
          <div class="mdp">
            <input
              class="entree"
              id="cx-mdp"
              type={voir ? 'text' : 'password'}
              autocomplete="current-password"
              required
              bind:value={motDePasse}
              bind:this={champMdp}
            />
            <button
              type="button"
              aria-label={voir ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              aria-pressed={voir}
              onclick={() => (voir = !voir)}><Icone nom="oeil" /></button
            >
          </div>
        </div>
        <div class="cx-ligne">
          <label><input type="checkbox" bind:checked={rester} /> Rester connecté</label>
          <span class="cx-oubli">Oublié ? Un administrateur peut le changer.</span>
        </div>
        <button class="btn btn-accent btn-l" type="submit" disabled={envoi}>{envoi ? 'Connexion…' : 'Se connecter'}</button>
      {:else}
        <button type="button" class="cx-retour" onclick={retour}><Icone nom="retour" classe="ico-s" />Autre compte</button>
        <h1 class="cx-titre">Vérification</h1>
        <p class="sous">Saisissez le code à 6 chiffres de votre application d'authentification.</p>
        {#if erreur}
          <div class="alerte-boite" class:bloque={erreur.bloque} role="alert">
            <Icone nom={erreur.bloque ? 'horloge' : 'alerte'} /><span>{erreur.texte}</span>
          </div>
        {/if}
        <CodeTotp bind:valeur={code} erreur={erreurCode} />
        <button class="btn btn-accent btn-l" type="submit" disabled={envoi || code.length !== 6}>{envoi ? 'Vérification…' : 'Valider'}</button>
      {/if}
      <p class="cx-pied">
        <Icone nom="bouclier" />{location.protocol === 'https:' ? `Connexion chiffrée vers ${location.host}` : `Connexion à ${location.host}`}
      </p>
    </form>
  </main>
</div>
