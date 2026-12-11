<script>
  import { adm, creerCompte, creerGroupe, modifierCompte, modifierGroupe, ROLES } from '../lib/admin.svelte.js';
  import { ErreurApi } from '../lib/api.js';
  import { dialogue } from '../lib/dialogue.js';
  import { session, toast } from '../lib/etat.svelte.js';
  import { taille } from '../lib/format.js';
  import BoutonCopier from './BoutonCopier.svelte';
  import Icone from './Icone.svelte';

  const GO = 1024 ** 3;

  const fiche = $derived(adm.fiche);
  const compteEdite = $derived(fiche?.type === 'compte' ? fiche.compte : null);
  const groupeEdite = $derived(fiche?.type === 'groupe' ? fiche.groupe : null);

  // Champs du formulaire (remplis à l'ouverture).
  let identifiant = $state('');
  let nom = $state('');
  let email = $state('');
  let role = $state('utilisateur');
  let quota = $state('');
  let genere = $state(true);
  let motDePasse = $state('');
  let description = $state('');
  let couleur = $state(200);
  let envoi = $state(false);
  /** @type {string | null} */
  let erreur = $state(null);

  $effect(() => {
    const f = adm.fiche;
    erreur = null;
    envoi = false;
    if (f?.type === 'compte') {
      identifiant = f.compte?.identifiant ?? '';
      nom = f.compte?.nom ?? '';
      email = f.compte?.email ?? '';
      role = f.compte?.role ?? 'utilisateur';
      quota = f.compte?.quota === null || f.compte?.quota === undefined ? '' : String(Math.round((f.compte.quota / GO) * 100) / 100);
      genere = true;
      motDePasse = '';
    } else if (f?.type === 'groupe') {
      nom = f.groupe?.nom ?? '';
      description = f.groupe?.description ?? '';
      couleur = f.groupe?.couleur ?? Math.floor(Math.random() * 360);
    }
  });

  const fermer = () => (adm.fiche = null);

  /** Quota saisi en Go : vide = par défaut. */
  function lireQuota() {
    const t = quota.trim().replace(',', '.');
    if (t === '') return null;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0) throw new Error('Quota : un nombre de Go, ou vide pour la valeur par défaut.');
    return Math.round(n * GO);
  }

  /** @param {SubmitEvent} e */
  async function valider(e) {
    e.preventDefault();
    if (!fiche) return;
    erreur = null;
    envoi = true;
    try {
      if (fiche.type === 'compte') {
        const corps = { nom, email: email.trim() || null, quota: lireQuota() };
        if (compteEdite) {
          const ok = await modifierCompte(compteEdite, compteEdite.id === session.utilisateur?.id ? corps : { ...corps, role }, {
            message: `Compte de ${nom} enregistré`,
          });
          if (ok) fermer();
        } else {
          await creerCompte({ ...corps, identifiant, role, ...(genere ? {} : { motDePasse }) });
          fermer();
        }
      } else if (fiche.type === 'groupe') {
        const corps = { nom, description: description.trim() || null, couleur };
        if (groupeEdite) {
          await modifierGroupe(groupeEdite, corps);
          toast(`Groupe « ${nom} » enregistré`, { ico: 'groupe' });
        } else await creerGroupe(corps);
        fermer();
      }
    } catch (err) {
      erreur = err instanceof ErreurApi || err instanceof Error ? err.message : String(err);
    } finally {
      envoi = false;
    }
  }

  async function confirmer() {
    if (fiche?.type !== 'confirmer') return;
    const faire = fiche.faire;
    fermer();
    await faire();
  }

  const defaut = $derived(adm.resume?.quotaDefaut ? `défaut : ${taille(adm.resume.quotaDefaut)}` : 'défaut : illimité');
</script>

<dialog class="fiche-admin" aria-labelledby="fiche-titre" use:dialogue={{ ouvert: fiche !== null, fermer }}>
  {#if fiche?.type === 'confirmer'}
    <div class="carte-dlg">
      <div class="dlg-tete">
        <h2 id="fiche-titre">{fiche.titre}</h2>
        <button class="btn-icone" aria-label="Fermer" onclick={fermer}><Icone nom="croix" /></button>
      </div>
      <p class="choix-info">{fiche.texte}</p>
      <div class="dlg-pied">
        <button class="btn" onclick={fermer}>Annuler</button>
        <button class="btn {fiche.danger ? 'btn-danger' : 'btn-accent'}" onclick={confirmer}>{fiche.verbe}</button>
      </div>
    </div>
  {:else if fiche}
    <form class="carte-dlg" onsubmit={valider} novalidate>
      <div class="dlg-tete">
        {#if fiche.type === 'groupe'}
          <span class="avatar avatar-l groupe" style:--h={couleur} aria-hidden="true"><Icone nom="groupe" /></span>
        {/if}
        <h2 id="fiche-titre">
          {#if fiche.type === 'compte'}{compteEdite ? `Compte de ${compteEdite.nom}` : 'Nouveau compte'}{:else}{groupeEdite
              ? `Groupe « ${groupeEdite.nom} »`
              : 'Nouveau groupe'}{/if}
        </h2>
        <button type="button" class="btn-icone" aria-label="Fermer" onclick={fermer}><Icone nom="croix" /></button>
      </div>
      <div class="fiche-corps">
        {#if erreur}<p class="message-erreur" role="alert"><Icone nom="alerte" />{erreur}</p>{/if}
        {#if fiche.type === 'compte'}
          <div class="compte-deux">
            <div class="champ">
              <label for="f-nom">Nom affiché</label>
              <input class="entree" id="f-nom" bind:value={nom} required maxlength="120" autocomplete="off" />
            </div>
            <div class="champ">
              <label for="f-id">Identifiant <span class="aide-champ">pour se connecter</span></label>
              <input
                class="entree"
                id="f-id"
                bind:value={identifiant}
                required
                maxlength="32"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                readonly={compteEdite !== null}
              />
            </div>
          </div>
          <div class="champ">
            <label for="f-email">E-mail <span class="aide-champ">facultatif, pour les avis de partage</span></label>
            <input class="entree" id="f-email" type="email" bind:value={email} maxlength="254" autocomplete="off" />
          </div>
          <div class="compte-deux">
            <div class="champ">
              <label for="f-role">Rôle</label>
              <select class="select" id="f-role" bind:value={role} disabled={compteEdite?.id === session.utilisateur?.id}>
                {#each ROLES as [v, l] (v)}<option value={v}>{l}</option>{/each}
              </select>
            </div>
            <div class="champ">
              <label for="f-quota">Quota en Go <span class="aide-champ">vide : {defaut}</span></label>
              <input class="entree" id="f-quota" inputmode="decimal" bind:value={quota} placeholder="par défaut" autocomplete="off" />
            </div>
          </div>
          <p class="fiche-aide">
            {#if role === 'invite'}Un invité consulte ce qu'on lui ouvre, sans créer de lien, de transfert ni de demande.
            {:else if role === 'admin'}Un administrateur a tous les droits sur tous les dossiers, sauf écrire dans une racine en lecture seule.
            {:else}Un utilisateur voit les dossiers que les règles de droits lui ouvrent.{/if}
          </p>
          {#if !compteEdite}
            <label class="case-champ">
              <input type="checkbox" bind:checked={genere} />
              Générer un mot de passe provisoire (montré une seule fois)
            </label>
            {#if !genere}
              <div class="champ">
                <label for="f-mdp">Mot de passe provisoire <span class="aide-champ">10 caractères au moins</span></label>
                <input class="entree" id="f-mdp" type="password" bind:value={motDePasse} autocomplete="new-password" />
              </div>
            {/if}
            <p class="fiche-aide">La personne choisira son propre mot de passe à sa première connexion.</p>
          {/if}
        {:else}
          <div class="champ">
            <label for="f-gnom">Nom du groupe</label>
            <input class="entree" id="f-gnom" bind:value={nom} required maxlength="60" autocomplete="off" />
          </div>
          <div class="champ">
            <label for="f-gdesc">Description <span class="aide-champ">facultative</span></label>
            <input class="entree" id="f-gdesc" bind:value={description} maxlength="200" autocomplete="off" />
          </div>
          <div class="champ">
            <label for="f-gcouleur">Couleur</label>
            <input class="teinte" id="f-gcouleur" type="range" min="0" max="359" bind:value={couleur} style:--h={couleur} />
          </div>
        {/if}
      </div>
      <div class="dlg-pied">
        <button type="button" class="btn" onclick={fermer}>Annuler</button>
        <button class="btn btn-accent" type="submit" disabled={envoi || !nom.trim() || (fiche.type === 'compte' && !identifiant.trim())}>
          {envoi ? 'Enregistrement…' : compteEdite || groupeEdite ? 'Enregistrer' : 'Créer'}
        </button>
      </div>
    </form>
  {/if}
</dialog>

<dialog class="fiche-admin" aria-labelledby="secret-titre" use:dialogue={{ ouvert: adm.secret !== null, fermer: () => (adm.secret = null) }}>
  {#if adm.secret}
    <div class="carte-dlg">
      <div class="dlg-tete">
        <h2 id="secret-titre">Mot de passe de {adm.secret.nom}</h2>
      </div>
      <div class="fiche-corps">
        <p class="choix-info">
          Transmettez-le à {adm.secret.nom} par un moyen sûr. Il ne sera plus affiché : s'il est perdu, générez-en un autre. Il devra être changé à
          la première connexion.
        </p>
        <dl class="secret">
          <dt>Identifiant</dt>
          <dd><code>{adm.secret.identifiant}</code></dd>
          <dt>Mot de passe provisoire</dt>
          <dd><code class="secret-mdp">{adm.secret.motDePasse}</code></dd>
        </dl>
      </div>
      <div class="dlg-pied">
        <BoutonCopier texte={adm.secret.motDePasse} classe="btn" libelle="Copier le mot de passe" />
        <button class="btn btn-accent" onclick={() => (adm.secret = null)}>C'est noté</button>
      </div>
    </div>
  {/if}
</dialog>
