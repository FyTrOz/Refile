<script>
  import { onMount } from 'svelte';

  import { api } from '../lib/api.js';
  import { toast, toastErreur } from '../lib/etat.svelte.js';
  import { ex } from '../lib/explorateur.svelte.js';
  import { choisirDossier, nomLieu, peutEcrireIci } from '../lib/fichiers.svelte.js';
  import { compte, date } from '../lib/format.js';
  import { copier, noterPartage, partages, revoquer } from '../lib/partages.svelte.js';
  import BoutonCopier from './BoutonCopier.svelte';
  import Icone from './Icone.svelte';
  import QR from './QR.svelte';

  const J = 86_400_000;
  const MO = 1024 * 1024;
  const DUREES = /** @type {const} */ ([
    [7, '7 jours'],
    [30, '30 jours'],
    [0, 'Jamais'],
  ]);
  const TAILLES = /** @type {const} */ ([
    [0, 'Sans limite'],
    [100 * MO, '100 Mo'],
    [1024 * MO, '1 Go'],
    [10 * 1024 * MO, '10 Go'],
  ]);

  let titre = $state('');
  let message = $state('');
  let jours = $state(/** @type {number} */ (30));
  let tailleMax = $state(/** @type {number} */ (0));
  /** @type {{ racine: string, chemin: string, nom: string } | null} */
  let destination = $state(null);
  /** @type {string | null} */
  let erreur = $state(null);
  let envoi = $state(false);
  /** @type {number | null} */
  let choisie = $state(null);

  const demandes = $derived(
    partages.liste.filter((p) => p.type === 'demande').toSorted((a, b) => Number(b.statut === 'actif') - Number(a.statut === 'actif') || b.cree - a.cree),
  );
  const ouvertes = $derived(demandes.filter((d) => d.statut === 'actif').length);
  const enVue = $derived(demandes.find((d) => d.id === choisie) ?? demandes.find((d) => d.statut === 'actif') ?? null);

  onMount(() => {
    if (peutEcrireIci() && ex.racine) destination = { racine: ex.racine, chemin: ex.chemin, nom: nomLieu({ racine: ex.racine, chemin: ex.chemin }) };
    setTimeout(() => document.getElementById('fm-titre')?.focus(), 30);
  });

  async function choisir() {
    const d = await choisirDossier('Où ranger les fichiers déposés ?', 'Choisir ce dossier');
    if (d) destination = d;
  }

  async function creer() {
    erreur = null;
    if (!titre.trim()) {
      erreur = 'Dites ce que vous demandez.';
      document.getElementById('fm-titre')?.focus();
      return;
    }
    if (!destination) {
      erreur = 'Choisissez le dossier où ranger les dépôts.';
      return;
    }
    envoi = true;
    try {
      const { partage } = await api('/demandes', {
        methode: 'POST',
        corps: {
          titre: titre.trim(),
          message: message.trim() || undefined,
          racine: destination.racine,
          chemin: destination.chemin,
          expire: jours ? Date.now() + jours * J : null,
          tailleMax: tailleMax || null,
        },
      });
      noterPartage(partage);
      choisie = partage.id;
      await copier(partage.url);
      toast(`Demande « ${partage.titre} » créée`, { ico: 'boite', sous: 'Le lien est copié : envoyez-le à qui doit vous déposer des fichiers.' });
      titre = '';
      message = '';
    } catch (e) {
      toastErreur(e);
    } finally {
      envoi = false;
    }
  }
</script>

<div class="depliant-grille">
  <div>
    <p class="panneau-titre">Demandes<span class="compte">{compte(ouvertes, 'ouverte')}</span></p>
    {#if demandes.length === 0}
      <div class="lot-vide">Aucune demande pour l'instant.</div>
    {/if}
    {#each demandes.slice(0, 30) as d (d.id)}
      <div class="demande-el" class:choisie={enVue?.id === d.id}>
        <div class="haut">
          <span class="histo-ico"><Icone nom="boite" /></span>
          <b>{d.titre}</b>
          <span class="pastille {d.statut === 'actif' ? 'ok' : 'neutre'}">{d.statut === 'actif' ? 'ouverte' : 'close'}</span>
        </div>
        <small
          >Vers « {d.destination?.nom} » · {compte(d.depots ?? 0, 'dépôt')}{#if d.statut === 'actif'}&nbsp;· {d.expire ? `ferme ${date(d.expire)}` : 'sans fin'}{/if}</small
        >
        {#if d.statut === 'actif'}
          <div class="histo-actions">
            <BoutonCopier texte={d.url} classe="btn btn-s" libelle="Copier le lien" />
            <button type="button" class="btn btn-s" onclick={() => (choisie = d.id)}><Icone nom="qr" />QR</button>
            <a class="btn btn-s" href={d.url} target="_blank" rel="noopener noreferrer"><Icone nom="oeil" />Voir la page</a>
            <button type="button" class="btn btn-s btn-danger" onclick={() => revoquer(d)}>Fermer</button>
          </div>
        {/if}
      </div>
    {/each}
  </div>

  <div>
    <p class="panneau-titre">Nouvelle demande</p>
    <p class="histo-sous fm-intro">Un lien public où n'importe qui peut déposer des fichiers, sans compte, directement dans un dossier.</p>
    <div class="champ">
      <label for="fm-titre">Que demandez-vous ?</label>
      <input class="entree" id="fm-titre" maxlength="200" placeholder="Vos photos de la soirée" bind:value={titre} />
    </div>
    <div class="champ">
      <label for="fm-message">Un mot pour expliquer <span class="aide-champ">(facultatif)</span></label>
      <textarea class="entree" id="fm-message" rows="2" maxlength="2000" placeholder="Déposez-les en pleine qualité, merci !" bind:value={message}></textarea>
    </div>
    <div class="champ">
      <span class="etiquette" id="fm-et-dossier">Dossier de destination</span>
      <button type="button" class="btn fm-dossier" aria-describedby="fm-et-dossier" onclick={choisir}
        ><Icone nom="dossier" /><span>{destination ? destination.nom : 'Choisir un dossier…'}</span></button
      >
    </div>
    <div class="champ">
      <span class="etiquette" id="fm-et-duree"><Icone nom="horloge" />Ouverte pendant</span>
      <div class="puces" role="radiogroup" aria-labelledby="fm-et-duree">
        {#each DUREES as [valeur, libelle] (valeur)}
          <button type="button" class="puce" role="radio" aria-checked={jours === valeur} onclick={() => (jours = valeur)}>{libelle}</button>
        {/each}
      </div>
    </div>
    <div class="champ">
      <span class="etiquette" id="fm-et-taille">Taille maximale d'un fichier</span>
      <div class="puces" role="radiogroup" aria-labelledby="fm-et-taille">
        {#each TAILLES as [valeur, libelle] (valeur)}
          <button type="button" class="puce" role="radio" aria-checked={tailleMax === valeur} onclick={() => (tailleMax = valeur)}>{libelle}</button>
        {/each}
      </div>
    </div>
    <div class="lien-gestes">
      <button type="button" class="btn btn-accent btn-l" disabled={envoi} onclick={creer}><Icone nom="boite" />Créer la demande</button>
      {#if erreur}<span class="message-erreur" role="alert"><Icone nom="alerte" />{erreur}</span>{/if}
    </div>
  </div>

  <div>
    <p class="panneau-titre">QR code</p>
    {#if enVue && enVue.statut === 'actif'}
      <QR texte={enVue.url} legende="« {enVue.titre} » : à scanner pour déposer depuis un téléphone" />
    {:else}
      <div class="qr-boite qr-attente"><Icone nom="qr" /><small>Créez une demande pour obtenir son QR code</small></div>
    {/if}
  </div>
</div>
