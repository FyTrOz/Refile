<script>
  import { api } from '../lib/api.js';
  import { dialogue } from '../lib/dialogue.js';
  import { session, toast, ui } from '../lib/etat.svelte.js';
  import { initiales, teinte } from '../lib/format.js';
  import { cheminSvg, matrice } from '../lib/qr.js';
  import CodeTotp from './CodeTotp.svelte';
  import Icone from './Icone.svelte';

  const moi = $derived(session.utilisateur);

  // Mot de passe
  let actuel = $state('');
  let nouveau = $state('');
  let confirmation = $state('');
  let envoiMdp = $state(false);
  /** @type {{ texte: string, champ?: string } | null} */
  let erreurMdp = $state(null);

  // Double authentification
  /** @type {{ secret: string, uri: string } | null} */
  let preparation = $state(null);
  let code = $state('');
  let mdpDesactivation = $state('');
  let envoiTotp = $state(false);
  /** @type {string | null} */
  let erreurTotp = $state(null);

  const qr = $derived.by(() => {
    if (!preparation) return null;
    const q = matrice(preparation.uri, { ecc: 'M' });
    return { cote: q.taille + 8, d: cheminSvg(q, 4) };
  });

  function fermer() {
    ui.compte = false;
  }

  $effect(() => {
    if (!ui.compte) {
      actuel = nouveau = confirmation = code = mdpDesactivation = '';
      erreurMdp = null;
      erreurTotp = null;
      preparation = null;
    }
  });

  /** @param {SubmitEvent} e */
  async function changerMotDePasse(e) {
    e.preventDefault();
    erreurMdp = null;
    if (nouveau.length < 10) {
      erreurMdp = { texte: 'Le nouveau mot de passe doit faire au moins 10 caractères.', champ: 'nouveau' };
      return;
    }
    if (nouveau !== confirmation) {
      erreurMdp = { texte: 'Les deux mots de passe ne correspondent pas.', champ: 'confirmation' };
      return;
    }
    envoiMdp = true;
    try {
      await api('/compte/mot-de-passe', { methode: 'POST', corps: { actuel, nouveau } });
      actuel = nouveau = confirmation = '';
      if (session.utilisateur) session.utilisateur.mdpProvisoire = false;
      toast('Mot de passe changé', { sous: 'Vos autres sessions ont été déconnectées.', ico: 'cle' });
    } catch (err) {
      erreurMdp = { texte: /** @type {Error} */ (err).message, champ: /** @type {any} */ (err).donnees?.champ };
    } finally {
      envoiMdp = false;
    }
  }

  async function preparerTotp() {
    erreurTotp = null;
    envoiTotp = true;
    try {
      preparation = await api('/compte/totp/preparer', { methode: 'POST', corps: {} });
    } catch (err) {
      erreurTotp = /** @type {Error} */ (err).message;
    } finally {
      envoiTotp = false;
    }
  }

  /** @param {SubmitEvent} e */
  async function activerTotp(e) {
    e.preventDefault();
    if (code.length !== 6) return;
    erreurTotp = null;
    envoiTotp = true;
    try {
      const r = await api('/compte/totp/activer', { methode: 'POST', corps: { code } });
      session.utilisateur = r.utilisateur;
      preparation = null;
      code = '';
      toast('Double authentification activée', { sous: 'Le code vous sera demandé à chaque connexion.', ico: 'bouclier' });
    } catch (err) {
      erreurTotp = /** @type {Error} */ (err).message;
      code = '';
    } finally {
      envoiTotp = false;
    }
  }

  /** @param {SubmitEvent} e */
  async function desactiverTotp(e) {
    e.preventDefault();
    erreurTotp = null;
    envoiTotp = true;
    try {
      const r = await api('/compte/totp/desactiver', { methode: 'POST', corps: { mot_de_passe: mdpDesactivation } });
      session.utilisateur = r.utilisateur;
      mdpDesactivation = '';
      toast('Double authentification désactivée', { ico: 'bouclier' });
    } catch (err) {
      erreurTotp = /** @type {Error} */ (err).message;
    } finally {
      envoiTotp = false;
    }
  }
</script>

<dialog class="compte" aria-labelledby="compte-titre" use:dialogue={{ ouvert: ui.compte, fermer }}>
  {#if ui.compte && moi}
    <div class="carte-dlg">
      <div class="dlg-tete">
        <span class="avatar avatar-l" style:--h={teinte(moi.identifiant)} aria-hidden="true">{initiales(moi.nom)}</span>
        <div class="compte-qui">
          <h2 id="compte-titre">{moi.nom}</h2>
          <p>{moi.identifiant} · {moi.role === 'admin' ? 'administrateur' : moi.role === 'invite' ? 'invité' : 'utilisateur'}</p>
        </div>
        <button class="btn-icone" aria-label="Fermer" onclick={fermer}><Icone nom="croix" /></button>
      </div>

      <div class="compte-corps">
        <section class="compte-section" aria-labelledby="t-mdp">
          <h3 id="t-mdp"><Icone nom="cle" />Mot de passe</h3>
          {#if moi.mdpProvisoire}
            <p class="message-erreur" role="status"><Icone nom="cle" />Votre mot de passe est provisoire : remplacez-le par un mot de passe à vous.</p>
          {/if}
          <form onsubmit={changerMotDePasse} novalidate>
            <input type="text" autocomplete="username" value={moi.identifiant} hidden readonly />
            {#if erreurMdp}<p class="message-erreur" role="alert"><Icone nom="alerte" />{erreurMdp.texte}</p>{/if}
            <div class="champ">
              <label for="mdp-actuel">Mot de passe actuel</label>
              <input class="entree" class:erreur={erreurMdp?.champ === 'actuel'} id="mdp-actuel" type="password" autocomplete="current-password" bind:value={actuel} />
            </div>
            <div class="compte-deux">
              <div class="champ">
                <label for="mdp-nouveau">Nouveau</label>
                <input class="entree" class:erreur={erreurMdp?.champ === 'nouveau'} id="mdp-nouveau" type="password" autocomplete="new-password" bind:value={nouveau} />
              </div>
              <div class="champ">
                <label for="mdp-conf">Confirmation</label>
                <input
                  class="entree"
                  class:erreur={erreurMdp?.champ === 'confirmation'}
                  id="mdp-conf"
                  type="password"
                  autocomplete="new-password"
                  bind:value={confirmation}
                />
              </div>
            </div>
            <button class="btn" type="submit" disabled={envoiMdp || !actuel || !nouveau}>{envoiMdp ? 'Enregistrement…' : 'Changer le mot de passe'}</button>
          </form>
        </section>

        <section class="compte-section" aria-labelledby="t-totp">
          <h3 id="t-totp">
            <Icone nom="bouclier" />Double authentification
            {#if moi.totp}<span class="pastille ok"><Icone nom="coche" />Active</span>{:else}<span class="pastille neutre">Inactive</span>{/if}
          </h3>
          {#if erreurTotp}<p class="message-erreur" role="alert"><Icone nom="alerte" />{erreurTotp}</p>{/if}
          {#if moi.totp}
            <p class="compte-texte">Un code à 6 chiffres de votre application d'authentification vous est demandé à chaque connexion.</p>
            <form onsubmit={desactiverTotp} novalidate>
              <div class="champ">
                <label for="totp-mdp">Mot de passe, pour désactiver</label>
                <input class="entree" id="totp-mdp" type="password" autocomplete="current-password" bind:value={mdpDesactivation} />
              </div>
              <button class="btn btn-danger" type="submit" disabled={envoiTotp || !mdpDesactivation}>Désactiver</button>
            </form>
          {:else if preparation && qr}
            <div class="totp-mise">
              <div class="qr-boite">
                <svg class="qr" viewBox="0 0 {qr.cote} {qr.cote}" role="img" aria-label="QR code à scanner" shape-rendering="crispEdges"
                  ><path fill="currentColor" d={qr.d} /></svg
                >
                <small>Scannez avec votre application</small>
              </div>
              <form onsubmit={activerTotp} novalidate>
                <p class="compte-texte">Ou saisissez cette clé à la main :</p>
                <code class="totp-secret">{preparation.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
                <p class="compte-texte">Puis le code affiché par l'application :</p>
                <CodeTotp bind:valeur={code} erreur={erreurTotp !== null} />
                <button class="btn btn-accent" type="submit" disabled={envoiTotp || code.length !== 6}>Activer</button>
              </form>
            </div>
          {:else}
            <p class="compte-texte">Ajoutez un code à usage unique (Aegis, Google Authenticator, Bitwarden…) en plus du mot de passe.</p>
            <button class="btn btn-accent" disabled={envoiTotp} onclick={preparerTotp}><Icone nom="qr" />Configurer</button>
          {/if}
        </section>
      </div>
    </div>
  {/if}
</dialog>
