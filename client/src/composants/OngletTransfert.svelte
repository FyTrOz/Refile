<script module>
  /** Ouverture du dialogue dont le lot a déjà rejoint le transfert. */
  let dejaPris = 0;
</script>

<script>
  import { onMount } from 'svelte';

  import { comptoir } from '../lib/comptoir.svelte.js';
  import { session } from '../lib/etat.svelte.js';
  import { compte, date, taille } from '../lib/format.js';
  import { partages } from '../lib/partages.svelte.js';
  import {
    abandonner,
    ajouterLocaux,
    ajouterServeur,
    envoyeTransfert,
    finaliser,
    nouveau,
    pause,
    reprendre,
    restants,
    retirer,
    totalTransfert,
    toutEnPause,
    toutReprendre,
    transfert,
  } from '../lib/transfert.svelte.js';
  import BoutonCopier from './BoutonCopier.svelte';
  import Icone from './Icone.svelte';
  import PucesEmail from './PucesEmail.svelte';
  import QR from './QR.svelte';
  import Vignette from './Vignette.svelte';

  /** @type {{ lot: import('../lib/partages.svelte.js').ElementLot[], duComptoir: boolean, locaux: File[], focusEmail: boolean, jeton: number, auto: boolean }} */
  let { lot, duComptoir, locaux, focusEmail, jeton, auto } = $props();
  let lotAjoute = $state(false);

  const DUREES = [1, 7, 14, 30];
  let survol = $state(false);
  /** @type {PucesEmail | undefined} */
  let champEmails = $state();
  /** @type {HTMLInputElement | undefined} */
  let champFichiers = $state();

  const total = $derived(totalTransfert());
  const envoye = $derived(envoyeTransfert());
  const progres = $derived(total > 0 ? envoye / total : transfert.fichiers.length > 0 ? 1 : 0);
  const enPause = $derived(transfert.fichiers.some((f) => f.etat === 'pause'));
  const attente = $derived(restants());

  onMount(() => {
    // Le lot ouvert avec le dialogue rejoint le transfert (une seule fois).
    if (dejaPris === jeton) {
      lotAjoute = true;
      return;
    }
    if (auto && lot.length > 0) ajouterLot();
    if (auto || lot.length === 0) dejaPris = jeton;
    if (locaux.length > 0) ajouterLocaux(locaux);
  });
  onMount(() => {
    setTimeout(() => document.getElementById(focusEmail ? 'tr-email' : 'tr-titre')?.focus(), 30);
  });

  /** Le lot du comptoir (ou de la sélection) rejoint le transfert : copié sur le serveur. */
  function ajouterLot() {
    dejaPris = jeton;
    lotAjoute = true;
    ajouterServeur(lot);
    if (duComptoir) comptoir.retirer(lot, { silencieux: true });
  }

  /** @param {DragEvent} ev */
  function depot(ev) {
    ev.preventDefault();
    survol = false;
    const brut = ev.dataTransfer?.getData('application/x-refile');
    if (brut) {
      try {
        ajouterServeur(JSON.parse(brut));
      } catch {
        // Glisser illisible.
      }
      return;
    }
    const fichiers = [...(ev.dataTransfer?.files ?? [])];
    if (fichiers.length > 0) ajouterLocaux(fichiers);
  }

  /** @param {DragEvent} ev */
  function passage(ev) {
    if (!ev.dataTransfer) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
    survol = true;
  }

  function choisir() {
    champFichiers?.click();
  }

  async function refiler() {
    const invalides = champEmails?.valider() ?? [];
    if (invalides.length > 0) {
      transfert.erreur = `Adresse invalide : ${invalides[0]}`;
      return;
    }
    await finaliser();
  }

  /** @param {import('../lib/transfert.svelte.js').FichierTransfert} f */
  function etatFichier(f) {
    if (f.etat === 'fini') return f.local ? 'Envoyé' : 'Copié depuis le serveur';
    if (f.etat === 'erreur') return f.erreur ?? 'Échec';
    if (f.etat === 'pause') return `En pause · ${taille(f.envoye)} sur ${taille(f.taille)}`;
    if (f.coupure) return 'Connexion perdue, reprise automatique…';
    if (f.etat === 'attente') return `En attente · ${taille(f.taille)}`;
    return `${Math.floor((f.envoye / Math.max(1, f.taille)) * 100)} % · ${taille(f.envoye)} sur ${taille(f.taille)}`;
  }

  const r = 42;
  const circonference = 2 * Math.PI * r;
</script>

<input
  bind:this={champFichiers}
  type="file"
  multiple
  hidden
  aria-hidden="true"
  tabindex="-1"
  onchange={(ev) => {
    const c = /** @type {HTMLInputElement} */ (ev.currentTarget);
    ajouterLocaux([...(c.files ?? [])]);
    c.value = '';
  }}
/>

{#if transfert.resultat}
  {@const p = transfert.resultat}
  <div class="depliant-grille">
    <div>
      <p class="panneau-titre">Transféré</p>
      <div class="lot">
        <div class="lot-el">
          <span class="histo-ico transfert"><Icone nom="envoyer" /></span>
          <div class="t"><b>{p.titre}</b><small>{compte(p.fichiers?.nombre ?? 0, 'fichier')} · {taille(p.fichiers?.taille ?? 0)}</small></div>
        </div>
      </div>
    </div>
    <div class="fin-transfert">
      <span class="fin-badge"><Icone nom="coche" /></span>
      <h3>C'est refilé !</h3>
      <p class="histo-sous">
        {#if p.emails.length > 0}Un e-mail part vers {p.emails.map((e) => e.email).join(', ')}.{:else}Copiez le lien et envoyez-le où vous voulez.{/if}
        Il expire {date(p.expire ?? 0)}.
      </p>
      <div class="lien-boite fin-lien">
        <code title={p.url}>{p.url.replace(/^https?:\/\//, '')}</code>
        <BoutonCopier texte={p.url} />
      </div>
      {#if p.message}<blockquote class="dest-mot fin-mot">{p.message}</blockquote>{/if}
      <div class="fin-gestes">
        <button type="button" class="btn" onclick={nouveau}><Icone nom="plus" />Nouveau transfert</button>
        <a class="btn" href={p.url} target="_blank" rel="noopener noreferrer"><Icone nom="oeil" />Voir la page du destinataire</a>
      </div>
    </div>
    <div>
      <p class="panneau-titre">QR code</p>
      <QR texte={p.url} legende="Pour ouvrir le transfert sur un téléphone" />
    </div>
  </div>
{:else}
  <div class="depliant-grille">
    <div>
      <p class="panneau-titre">Fichiers{#if transfert.fichiers.length > 0}<span class="compte">{compte(transfert.fichiers.length, 'fichier')}</span>{/if}</p>
      <div class="zone-ajout" class:survol role="group" aria-label="Ajouter des fichiers au transfert" ondragover={passage} ondragleave={() => (survol = false)} ondrop={depot}>
        <Icone nom="envoi" /><strong>Glissez des fichiers ici</strong><span>ou</span>
        <button type="button" class="btn btn-s" onclick={choisir}><Icone nom="plus" />Ajouter des fichiers</button>
        {#if lot.length > 0 && !lotAjoute}
          <button type="button" class="btn btn-s" onclick={ajouterLot}
            ><Icone nom="comptoir" />Ajouter {lot.length === 1 ? `« ${lot[0].nom} »` : compte(lot.length, 'élément')} {duComptoir ? 'du comptoir' : 'sélectionné'}{lot.length > 1 && !duComptoir ? 's' : ''}</button
          >
        {/if}
      </div>
      <ul class="envoi-liste" aria-label="Fichiers du transfert">
        {#each transfert.fichiers as f (f.cle)}
          <li class="envoi-el" class:fini={f.etat === 'fini'} class:coupure={f.coupure}>
            <Vignette element={{ racine: '', chemin: '', nom: f.nom, dossier: false }} miniature={false} />
            <b title={f.nom}>{f.nom}</b>
            <small class:ok={f.etat === 'fini'} class:alerte={f.etat === 'erreur' || f.coupure}>{etatFichier(f)}</small>
            <span class="gestes">
              {#if f.etat === 'envoi'}
                <button type="button" class="btn-icone" aria-label="Mettre {f.nom} en pause" onclick={() => pause(f)}><Icone nom="pause" /></button>
              {:else if f.etat === 'pause' || (f.etat === 'erreur' && f.local && f.erreur !== 'Trop volumineux')}
                <button type="button" class="btn-icone" aria-label="Reprendre {f.nom}" onclick={() => reprendre(f)}><Icone nom="lecture" /></button>
              {/if}
              <button type="button" class="btn-icone" aria-label="Retirer {f.nom} du transfert" onclick={() => retirer(f)}><Icone nom="croix" /></button>
            </span>
            <span class="barre-p" aria-hidden="true"><i style:transform="scaleX({f.etat === 'fini' ? 1 : f.envoye / Math.max(1, f.taille)})"></i></span>
          </li>
        {/each}
      </ul>
    </div>

    <div>
      <p class="panneau-titre">Message</p>
      <div class="champ">
        <label for="tr-email">Destinataires</label>
        {#if partages.courriel}
          <PucesEmail bind:this={champEmails} bind:emails={transfert.emails} id="tr-email" decrit="tr-email-aide" />
          <span class="aide-champ" id="tr-email-aide">Chaque destinataire reçoit un e-mail avec le lien. Laissez vide pour obtenir seulement le lien.</span>
        {:else}
          <span class="aide-champ" id="tr-email">L'e-mail n'est pas configuré sur {session.serveur} : vous copierez le lien à la fin.</span>
        {/if}
      </div>
      <div class="champ">
        <label for="tr-titre">Titre</label>
        <input class="entree" id="tr-titre" maxlength="200" placeholder="Rushs du tournage, photos du week-end…" bind:value={transfert.titre} />
      </div>
      <div class="champ">
        <label for="tr-message">Petit mot</label>
        <textarea class="entree" id="tr-message" rows="3" maxlength="2000" placeholder="Salut ! Voici les fichiers…" bind:value={transfert.message}></textarea>
      </div>
      <div class="champ">
        <span class="etiquette" id="tr-et-duree"><Icone nom="horloge" />Disponible pendant</span>
        <div class="puces" role="radiogroup" aria-labelledby="tr-et-duree">
          {#each DUREES as d (d)}
            <button type="button" class="puce" role="radio" aria-checked={transfert.jours === d} onclick={() => (transfert.jours = d)}>{compte(d, 'jour')}</button>
          {/each}
        </div>
        <span class="aide-champ">Les fichiers sont effacés du serveur ensuite.</span>
      </div>
      <div class="ligne-option">
        <span class="t"><b id="et-tr-mdp">Protéger par mot de passe</b><small>À communiquer séparément</small></span>
        <button
          type="button"
          class="interrupteur"
          role="switch"
          aria-labelledby="et-tr-mdp"
          aria-checked={transfert.protege}
          onclick={() => (transfert.protege = !transfert.protege)}
        ></button>
      </div>
      {#if transfert.protege}
        <div class="champ repli-in">
          <label for="tr-mdp" class="vh">Mot de passe du transfert</label>
          <input class="entree" id="tr-mdp" type="text" autocomplete="off" placeholder="Choisissez un mot de passe" bind:value={transfert.motDePasse} />
        </div>
      {/if}
      <div class="lien-gestes">
        <button type="button" class="btn btn-accent btn-l" disabled={transfert.fichiers.length === 0 || transfert.demande} onclick={refiler}
          ><Icone nom="envoyer" />{transfert.demande ? 'Part dès la fin de l’envoi' : 'Refiler'}</button
        >
        {#if transfert.erreur}
          <span class="message-erreur" role="alert"><Icone nom="alerte" />{transfert.erreur}</span>
        {:else if transfert.demande}
          <span class="aide-champ" role="status">C'est noté : le transfert partira dès la fin de l'envoi.</span>
        {/if}
      </div>
    </div>

    <div>
      <p class="panneau-titre">Envoi</p>
      <div class="global">
        <div class="anneau" role="progressbar" aria-label="Progression de l'envoi" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progres * 100)}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle class="fond-a" cx="50" cy="50" r={r} />
            <circle class="val-a" cx="50" cy="50" r={r} stroke-dasharray={circonference} stroke-dashoffset={circonference * (1 - progres)} />
          </svg>
          <b>{Math.floor(progres * 100)}%</b>
        </div>
        <div class="global-stats">
          <span><strong>{taille(envoye)}</strong> sur {taille(total)}</span>
          <span>{attente > 0 ? `${compte(attente, 'fichier')} en cours` : transfert.fichiers.length > 0 ? 'Tout est arrivé' : 'Rien à envoyer'}</span>
          <span>Reprise automatique après une coupure</span>
          {#if transfert.fichiers.length > 0}
            <div class="global-gestes">
              {#if enPause}
                <button type="button" class="btn btn-s" onclick={toutReprendre}><Icone nom="lecture" />Tout reprendre</button>
              {:else if attente > 0}
                <button type="button" class="btn btn-s" onclick={toutEnPause}><Icone nom="pause" />Tout mettre en pause</button>
              {/if}
              <button type="button" class="btn btn-s btn-danger" onclick={abandonner}><Icone nom="croix" />Abandonner</button>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
