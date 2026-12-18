<script>
  import { retrouver } from '../lib/actions.svelte.js';
  import { lieuDe, STATUTS } from '../lib/details.js';
  import { annoncer, ui } from '../lib/etat.svelte.js';
  import { compte, date, dateLongue } from '../lib/format.js';
  import { copier, revoquer } from '../lib/partages.svelte.js';
  import Icone from './Icone.svelte';

  /**
   * Un lien de la liste « Liens existants » : l'ouvrir, copier son adresse,
   * et le détail (contenu, destinataires, dates, droits, téléchargements).
   * @type {{ p: import('../lib/partages.svelte.js').Partage }}
   */
  let { p } = $props();

  let ouvert = $state(false);
  let copie = $state(false);
  const actif = $derived(p.statut === 'actif');
  const elements = $derived(p.elements ?? []);
  const MONTRES = 6;

  const resume = $derived.by(() => {
    if (p.statut === 'revoque') return p.revoque ? `Révoqué ${date(p.revoque)}` : 'Révoqué';
    if (p.statut === 'expire') return `Expiré ${date(p.expire ?? 0)}`;
    const morceaux = [p.expire ? `expire ${date(p.expire)}` : 'sans expiration', `${p.telechargements}${p.max ? `/${p.max}` : ''} tél.`];
    if (p.protege) morceaux.push('protégé');
    if (p.statut === 'epuise') morceaux.push('épuisé');
    return morceaux.join(' · ');
  });

  /** Destinataires : comptes, adresses e-mail, sinon toute personne qui a le lien. */
  const pour = $derived.by(() => {
    const noms = [...p.comptes.map((c) => c.nom), ...p.emails.map((e) => e.email)];
    return noms.length > 0 ? noms.join(', ') : 'Toute personne qui a le lien';
  });

  async function copierLien() {
    if (await copier(p.url)) {
      copie = true;
      annoncer('Lien copié dans le presse-papiers');
      setTimeout(() => (copie = false), 1800);
    }
  }

  /** @param {{ racine: string, chemin: string, nom: string }} e */
  function montrer(e) {
    ui.refiler = null;
    retrouver(e);
  }
</script>

<div class="partage-el carte-lien" class:revoque={!actif} class:ouvert>
  <span class="histo-ico"><Icone nom="lien" /></span>
  <div class="partage-t">
    <b title={p.titre}>{p.titre}</b>
    <small>{resume}</small>
  </div>
  <button type="button" class="btn-icone btn-s cl-plier" aria-expanded={ouvert} aria-label="{ouvert ? 'Masquer' : 'Afficher'} le détail du lien {p.titre}" onclick={() => (ouvert = !ouvert)}
    ><Icone nom={ouvert ? 'chevron-h' : 'chevron-b'} /></button
  >

  <div class="cl-gestes">
    {#if actif}
      <a class="btn btn-s" href={p.url} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir le lien {p.titre} dans un nouvel onglet"><Icone nom="oeil" classe="ico-s" />Ouvrir</a>
      <button type="button" class="btn btn-s btn-copier" class:copie aria-label="Copier l'adresse du lien {p.titre}" onclick={copierLien}>
        <span class="etat-copie"><Icone nom="copier" classe="ico-s" />Copier</span>
        <span class="etat-ok" aria-hidden="true"><Icone nom="coche" classe="ico-s" />Copié</span>
      </button>
    {:else}
      <span class="pastille neutre">{STATUTS[p.statut] ?? 'inactif'}</span>
    {/if}
    {#if p.statut === 'actif' || p.statut === 'epuise'}
      <button type="button" class="btn btn-s btn-danger" aria-label="Révoquer le lien vers {p.titre}" onclick={() => revoquer(p)}>Révoquer</button>
    {/if}
  </div>

  {#if ouvert}
    <div class="cl-detail">
      <p class="cl-sous">{compte(elements.length, 'élément')}</p>
      <ul class="cl-elements">
        {#each elements.slice(0, MONTRES) as e (`${e.racine}:${e.chemin}`)}
          <li>
            <button type="button" class="lien-texte" title="Montrer dans l'explorateur : {lieuDe(e.racine, e.chemin)}" onclick={() => montrer(e)}>{e.nom}</button>
            <small>{lieuDe(e.racine, e.chemin, { parent: true })}</small>
          </li>
        {/each}
      </ul>
      {#if elements.length > MONTRES}<p class="pd-note">et {compte(elements.length - MONTRES, 'autre élément', 'autres éléments')}.</p>{/if}
      <dl class="pd-faits cl-faits">
        <dt>Pour</dt>
        <dd>{pour}</dd>
        <dt>Créé</dt>
        <dd>{dateLongue(p.cree)}</dd>
        {#if p.statut === 'revoque' && p.revoque}
          <dt>Révoqué</dt>
          <dd>{dateLongue(p.revoque)}{#if p.motif && p.motif !== 'auteur'}&nbsp;({p.motif}){/if}</dd>
        {/if}
        <dt>Expiration</dt>
        <dd>{p.expire ? dateLongue(p.expire) : 'Jamais'}</dd>
        <dt>Droits</dt>
        <dd>Lecture et téléchargement{p.apercu ? ', aperçu dans le navigateur' : ', sans aperçu'}</dd>
        <dt>Téléch.</dt>
        <dd>{p.telechargements}{p.max ? ` sur ${p.max} autorisés` : ' (illimité)'} · {compte(p.vues, 'visite')}</dd>
        <dt>Protection</dt>
        <dd>{p.protege ? 'Mot de passe' : 'Aucune'}</dd>
        {#if actif}
          <dt>Adresse</dt>
          <dd class="cl-adresse"><code title={p.url}>{p.url.replace(/^https?:\/\//, '')}</code></dd>
        {/if}
      </dl>
    </div>
  {/if}
</div>
