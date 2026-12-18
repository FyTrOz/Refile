<script>
  import { onMount } from 'svelte';

  import { api } from '../lib/api.js';
  import { date } from '../lib/format.js';
  import Icone from '../composants/Icone.svelte';

  /** @type {{ partage: any, base: string, ouvert: (p: any) => void }} */
  let { partage, base, ouvert } = $props();

  let mdp = $state('');
  /** @type {string | null} */
  let erreur = $state(null);
  let envoi = $state(false);
  let ouvre = $state(false);
  /** @type {HTMLInputElement | undefined} */
  let champ = $state();

  onMount(() => champ?.focus());

  /** @param {SubmitEvent} ev */
  async function deverrouiller(ev) {
    ev.preventDefault();
    if (!mdp) {
      erreur = 'Saisissez le mot de passe.';
      return;
    }
    envoi = true;
    erreur = null;
    try {
      const r = await api(`${base}/acces`, { methode: 'POST', corps: { mot_de_passe: mdp } });
      ouvre = true;
      setTimeout(() => ouvert(r.partage), 450);
    } catch (e) {
      erreur = /** @type {Error} */ (e).message;
      mdp = '';
      champ?.focus();
    } finally {
      envoi = false;
    }
  }
</script>

<section class="dest-verrou" class:ouvre aria-labelledby="dest-titre">
  <span class="cadenas"><Icone nom="cadenas" /></span>
  <h1 id="dest-titre">{partage.type === 'transfert' ? 'Un transfert protégé' : partage.type === 'demande' ? 'Une demande protégée' : 'Un lien protégé'}</h1>
  <p>{partage.auteur} vous a refilé « {partage.titre} ». Saisissez le mot de passe qu'on vous a communiqué.</p>
  <form onsubmit={deverrouiller} novalidate>
    <label for="dest-mdp" class="vh">Mot de passe</label>
    <input
      class="entree"
      id="dest-mdp"
      type="password"
      placeholder="Mot de passe"
      autocomplete="off"
      aria-invalid={erreur !== null}
      aria-describedby={erreur ? 'dest-mdp-erreur' : undefined}
      bind:value={mdp}
      bind:this={champ}
    />
    {#if erreur}<span class="message-erreur" id="dest-mdp-erreur" role="alert"><Icone nom="alerte" />{erreur}</span>{/if}
    <button class="btn btn-accent btn-l" type="submit" disabled={envoi}><Icone nom="cle" />Déverrouiller</button>
  </form>
  {#if partage.expire}<p class="histo-sous"><Icone nom="horloge" classe="ico-s" /> Expire {date(partage.expire)}</p>{/if}
</section>
