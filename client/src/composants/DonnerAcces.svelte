<script>
  import { api } from '../lib/api.js';
  import { annoncer, toastErreur } from '../lib/etat.svelte.js';
  import { DROITS, lieuDe, oublierDetails } from '../lib/details.js';
  import { chargerPersonnes, ouvrirRefiler, partages, peutRefiler, refilerA } from '../lib/partages.svelte.js';
  import Icone from './Icone.svelte';

  /**
   * Donner accès à un élément depuis sa fiche, à n'importe quelle profondeur :
   * règle de droits posée sur l'élément lui-même (administrateur), refiler à
   * un compte ou un groupe (« Partagés avec moi »), ou lien de partage.
   * @type {{ d: any, maj: () => void, fermer: () => void }}
   */
  let { d, maj, fermer } = $props();

  const el = $derived(d.element);
  const admin = $derived(Boolean(d.admin));
  const partageable = $derived(peutRefiler() && Boolean(d.droits?.partager));
  const quoi = $derived(el.dossier ? 'ce dossier' : 'ce fichier');
  /** Comptes et groupes (pas les contacts sans compte : le lien est fait pour eux). */
  const sujets = $derived(partages.personnes.filter((p) => p.type !== 'contact'));

  let choix = $state('');
  /** @type {Record<string, boolean>} */
  let coches = $state({ lire: true, ecrire: false, supprimer: false, partager: false });
  let envoi = $state(false);

  $effect(() => {
    if ((admin || partageable) && partages.personnes.length === 0) chargerPersonnes();
  });

  const personne = $derived(sujets.find((p) => p.id === choix) ?? null);

  /** @param {string} cle */
  function basculer(cle) {
    const v = !coches[cle];
    coches[cle] = v;
    // Écrire, supprimer et partager impliquent lire ; sans lire, plus rien.
    if (v && cle !== 'lire') coches.lire = true;
    if (!v && cle === 'lire') coches = { lire: false, ecrire: false, supprimer: false, partager: false };
  }

  function relire() {
    oublierDetails();
    maj();
  }

  async function donner() {
    if (!personne?.ref || envoi) return;
    if (!Object.values(coches).some(Boolean)) {
      annoncer('Cochez au moins un droit');
      return;
    }
    envoi = true;
    try {
      await api('/admin/droits', {
        methode: 'PUT',
        corps: { racine: el.racine.id, chemin: el.chemin, sujet: personne.ref, ...coches },
      });
      annoncer(`Accès donné à ${personne.nom}`);
      choix = '';
      relire();
    } catch (erreur) {
      toastErreur(erreur);
    } finally {
      envoi = false;
    }
  }

  async function refiler() {
    if (!personne || envoi) return;
    envoi = true;
    const p = await refilerA(personne, [lot()]);
    envoi = false;
    if (p) {
      choix = '';
      relire();
    }
  }

  const lot = () => ({ racine: el.racine.id, chemin: el.chemin, nom: el.nom, dossier: el.dossier, taille: el.taille, modifie: el.modifie });

  function creerLien() {
    const l = lot();
    fermer();
    ouvrirRefiler('lien', { lot: [l] });
  }
</script>

{#if admin || partageable}
  <div class="donner-acces">
    <p class="fd-sous">Donner accès à {quoi}</p>
    {#if sujets.length > 0}
      <div class="da-ligne">
        <label class="vh" for="da-qui">Compte ou groupe</label>
        <select class="select" id="da-qui" bind:value={choix}>
          <option value="">Choisir un compte ou un groupe…</option>
          {#each sujets as p (p.id)}
            <option value={p.id}>{p.type === 'groupe' ? `Groupe ${p.nom}` : p.nom}</option>
          {/each}
        </select>
        {#if admin}
          <button type="button" class="btn btn-accent btn-s" disabled={!personne || envoi} onclick={donner}><Icone nom="cle" classe="ico-s" />Donner l'accès</button>
        {:else}
          <button type="button" class="btn btn-accent btn-s" disabled={!personne || envoi} onclick={refiler}><Icone nom="envoyer" classe="ico-s" />Refiler</button>
        {/if}
      </div>
      {#if admin}
        <div class="puces da-droits" role="group" aria-label="Droits à donner">
          {#each DROITS as [cle, nom, ico] (cle)}
            <button type="button" class="puce" aria-pressed={coches[cle]} onclick={() => basculer(cle)}><Icone nom={ico} classe="ico-s" />{nom}</button>
          {/each}
        </div>
        <p class="pd-note">
          La règle est posée sur {quoi} ({lieuDe(el.racine.id, el.chemin)}), elle prime sur celles des dossiers au-dessus.
          {#if el.chemin.split('/').length > 2}Les dossiers qui y mènent restent visibles, avec ce seul chemin.{/if}
        </p>
      {:else}
        <p class="pd-note">La personne le retrouve dans « Partagés avec moi ».</p>
      {/if}
    {/if}

    {#if partageable}
      <div class="da-ligne">
        <button type="button" class="btn btn-s" onclick={creerLien}><Icone nom="lien" classe="ico-s" />Créer un lien de partage</button>
        <span class="pd-note">Pour quelqu'un sans compte.</span>
      </div>
    {/if}
  </div>
{/if}
