<script>
  import { comptoir } from '../lib/comptoir.svelte.js';
  import { session, toast } from '../lib/etat.svelte.js';
  import { compte, date, dateLongue } from '../lib/format.js';
  import { copier, creerLien, partages, revoquer } from '../lib/partages.svelte.js';
  import BoutonCopier from './BoutonCopier.svelte';
  import Icone from './Icone.svelte';
  import Lot from './Lot.svelte';
  import PucesEmail from './PucesEmail.svelte';
  import QR from './QR.svelte';

  /** @type {{ lot: import('../lib/partages.svelte.js').ElementLot[], duComptoir: boolean }} */
  let { lot, duComptoir } = $props();

  const J = 86_400_000;
  const EXPIRATIONS = /** @type {const} */ ([
    ['1j', '1 jour'],
    ['7j', '7 jours'],
    ['30j', '30 jours'],
    ['jamais', 'Jamais'],
    ['date', 'Date…'],
  ]);

  let expire = $state(/** @type {string} */ ('7j'));
  let dateChoisie = $state('');
  let protege = $state(false);
  let motDePasse = $state('');
  /** @type {number | null} */
  let max = $state(null);
  let apercu = $state(true);
  /** @type {string[]} */
  let emails = $state([]);
  /** @type {import('../lib/partages.svelte.js').Partage | null} */
  let resultat = $state(null);
  /** @type {string | null} */
  let erreur = $state(null);
  let envoi = $state(false);
  /** @type {PucesEmail | undefined} */
  let champEmails = $state();
  /** @type {HTMLInputElement | undefined} */
  let champMdp = $state();

  const aujourdhui = new Date().toISOString().slice(0, 10);
  const liens = $derived(
    partages.liste.filter((p) => p.type === 'lien').toSorted((a, b) => Number(b.statut === 'actif') - Number(a.statut === 'actif') || b.cree - a.cree),
  );
  const actifs = $derived(liens.filter((p) => p.statut === 'actif').length);

  /** @returns {number | null | undefined} undefined : date à choisir */
  function dateExpiration() {
    if (expire === 'jamais') return null;
    if (expire === 'date') return dateChoisie ? new Date(`${dateChoisie}T23:59:00`).getTime() : undefined;
    return Date.now() + { '1j': 1, '7j': 7, '30j': 30 }[/** @type {'1j' | '7j' | '30j'} */ (expire)] * J;
  }

  const texteExpiration = $derived.by(() => {
    const d = dateExpiration();
    if (d === null) return "Le lien restera actif jusqu'à ce que vous le révoquiez.";
    if (d === undefined) return 'Choisissez une date.';
    return `Le lien cessera de fonctionner le ${dateLongue(d)}.`;
  });

  /** Groupe radio : flèches pour changer d'option. @param {KeyboardEvent} ev */
  function flechesExpire(ev) {
    const i = EXPIRATIONS.findIndex(([v]) => v === expire);
    let j;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') j = (i + 1) % EXPIRATIONS.length;
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') j = (i - 1 + EXPIRATIONS.length) % EXPIRATIONS.length;
    else return;
    ev.preventDefault();
    expire = EXPIRATIONS[j][0];
    /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.currentTarget).querySelector(`[data-expire="${expire}"]`))?.focus();
  }

  async function creer() {
    erreur = null;
    const d = dateExpiration();
    if (d === undefined) {
      erreur = "Choisissez une date d'expiration.";
      return;
    }
    if (protege && motDePasse.trim().length < 4) {
      erreur = 'Mot de passe : 4 caractères au moins.';
      champMdp?.focus();
      return;
    }
    const invalides = champEmails?.valider() ?? [];
    if (invalides.length > 0) {
      erreur = `Adresse invalide : ${invalides[0]}`;
      return;
    }
    envoi = true;
    const p = await creerLien(lot, {
      expire: d,
      motDePasse: protege ? motDePasse : undefined,
      max,
      apercu,
      emails,
    });
    envoi = false;
    if (!p) return;
    resultat = p;
    await copier(p.url);
    const avant = duComptoir ? comptoir.elements.map(({ racine, chemin }) => ({ racine, chemin })) : [];
    if (duComptoir) comptoir.retirer(lot, { silencieux: true });
    toast(`Lien créé pour ${lot.length === 1 ? `« ${lot[0].nom} »` : compte(lot.length, 'élément')}`, {
      ico: 'lien',
      sous: `Copié dans le presse-papiers.${duComptoir ? ' Le comptoir est libéré.' : ''}${emails.length > 0 ? ' E-mail en route.' : ''}`,
      action: {
        libelle: 'Annuler',
        faire: async () => {
          await revoquer(p);
          if (avant.length > 0) comptoir.poser(avant, { silencieux: true });
          resultat = null;
        },
      },
    });
  }

  /** @param {import('../lib/partages.svelte.js').Partage} p */
  function resumeLien(p) {
    if (p.statut === 'revoque') return 'Révoqué';
    if (p.statut === 'expire') return 'Expiré';
    const morceaux = [p.expire ? `expire ${date(p.expire)}` : 'sans expiration', `${p.telechargements}${p.max ? `/${p.max}` : ''} tél.`];
    if (p.protege) morceaux.push('protégé');
    if (p.statut === 'epuise') morceaux.push('épuisé');
    return morceaux.join(' · ');
  }
</script>

<div class="depliant-grille">
  <div>
    <Lot {lot} titre="Ce que vous refilez" />
    <p class="histo-sous lot-note">Aucune copie : le lien pointe vers les fichiers déjà sur {session.serveur}.</p>
  </div>

  <div>
    <p class="panneau-titre">Votre lien</p>
    <div class="lien-boite">
      {#if resultat}
        <code title={resultat.url}>{resultat.url.replace(/^https?:\/\//, '').replace(/\/[^/]+$/, '/')}<span class="jeton">{resultat.url.split('/').at(-1)}</span></code>
        <BoutonCopier texte={resultat.url} />
      {:else}
        <code class="lien-attente">Le lien apparaîtra ici</code>
      {/if}
    </div>
    <p class="histo-sous lien-note">Jeton aléatoire de 128 bits, impossible à deviner.</p>

    <div class="champ">
      <span class="etiquette" id="et-expire"><Icone nom="horloge" />Expiration</span>
      <!-- svelte-ignore a11y_interactive_supports_focus -->
      <div class="puces" role="radiogroup" aria-labelledby="et-expire" onkeydown={flechesExpire}>
        {#each EXPIRATIONS as [valeur, libelle] (valeur)}
          <button
            type="button"
            class="puce"
            role="radio"
            data-expire={valeur}
            aria-checked={expire === valeur}
            tabindex={expire === valeur ? 0 : -1}
            onclick={() => (expire = valeur)}>{libelle}</button
          >
        {/each}
      </div>
      {#if expire === 'date'}
        <div class="repli-in">
          <label class="vh" for="lien-date">Date d'expiration</label>
          <input class="entree" type="date" id="lien-date" min={aujourdhui} bind:value={dateChoisie} />
        </div>
      {/if}
      <span class="aide-champ">{texteExpiration}</span>
    </div>

    <div class="ligne-option">
      <span class="t"><b id="et-mdp">Mot de passe</b><small>Demandé avant d'ouvrir le lien</small></span>
      <button type="button" class="interrupteur" role="switch" aria-labelledby="et-mdp" aria-checked={protege} onclick={() => (protege = !protege)}></button>
    </div>
    {#if protege}
      <div class="champ repli-in">
        <label for="lien-mdp" class="vh">Mot de passe du lien</label>
        <input class="entree" id="lien-mdp" type="text" autocomplete="off" placeholder="Choisissez un mot de passe" bind:value={motDePasse} bind:this={champMdp} />
      </div>
    {/if}
    <div class="ligne-option">
      <span class="t"
        ><b id="et-max">Téléchargements maximum</b><small>{max ? `Le lien se ferme après ${compte(max, 'téléchargement')}` : 'Illimité'}</small></span
      >
      <span class="compteur" role="group" aria-labelledby="et-max">
        <button type="button" aria-label="Moins" onclick={() => (max = max && max > 1 ? max - 1 : null)}><Icone nom="chevron-g" /></button>
        <output aria-live="polite">{max ?? '∞'}</output>
        <button type="button" aria-label="Plus" onclick={() => (max = (max ?? 0) + 1)}><Icone nom="chevron-d" /></button>
      </span>
    </div>
    <div class="ligne-option">
      <span class="t"><b id="et-apercu">Aperçu dans le navigateur</b><small>Le destinataire voit les photos sans télécharger</small></span>
      <button type="button" class="interrupteur" role="switch" aria-labelledby="et-apercu" aria-checked={apercu} onclick={() => (apercu = !apercu)}></button>
    </div>
    {#if partages.courriel}
      <div class="champ lien-emails">
        <label for="lien-emails">Envoyer le lien par e-mail <span class="aide-champ">(facultatif)</span></label>
        <PucesEmail bind:this={champEmails} bind:emails id="lien-emails" />
      </div>
    {/if}
    <div class="lien-gestes">
      <button type="button" class="btn btn-accent btn-l" disabled={lot.length === 0 || envoi} onclick={creer}
        ><Icone nom={resultat ? 'regenerer' : 'coche'} />{resultat ? 'Créer un autre lien' : 'Créer le lien'}</button
      >
      {#if resultat}
        <a class="btn btn-l" href={resultat.url} target="_blank" rel="noopener noreferrer"><Icone nom="oeil" />Vue destinataire</a>
      {/if}
      {#if erreur}
        <span class="message-erreur" role="alert"><Icone nom="alerte" />{erreur}</span>
      {:else if resultat}
        <span class="enregistre" role="status"><Icone nom="coche" />Lien enregistré et copié</span>
      {/if}
    </div>
  </div>

  <div>
    <p class="panneau-titre">QR code</p>
    {#if resultat}
      <QR texte={resultat.url} legende="Scannez pour ouvrir le lien sur un téléphone" />
    {:else}
      <div class="qr-boite qr-attente"><Icone nom="qr" /><small>Le QR code apparaît quand le lien est créé</small></div>
    {/if}
    <p class="panneau-titre liens-titre">Liens existants<span class="compte">{compte(actifs, 'actif')}</span></p>
    <div class="partages-liste">
      {#if liens.length === 0}
        <div class="lot-vide">Aucun lien pour l'instant. Le premier sera le bon.</div>
      {:else}
        {#each liens.slice(0, 30) as p (p.id)}
          <div class="partage-el" class:revoque={p.statut !== 'actif'}>
            <span class="histo-ico"><Icone nom="lien" /></span>
            <div class="partage-t">
              <b title={p.titre}>{p.titre}</b>
              <small>{resumeLien(p)}</small>
            </div>
            {#if p.statut === 'actif' || p.statut === 'epuise'}
              <button type="button" class="btn btn-s btn-danger" aria-label="Révoquer le lien vers {p.titre}" onclick={() => revoquer(p)}>Révoquer</button>
            {:else}
              <span class="pastille neutre">inactif</span>
            {/if}
          </div>
        {/each}
      {/if}
    </div>
  </div>
</div>

