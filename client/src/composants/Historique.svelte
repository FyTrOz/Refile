<script>
  import { compte, date, dateLongue, taille } from '../lib/format.js';
  import { ouvrirRefiler, partages } from '../lib/partages.svelte.js';
  import Avatar from './Avatar.svelte';
  import BoutonCopier from './BoutonCopier.svelte';
  import Icone from './Icone.svelte';
  import { ui } from '../lib/etat.svelte.js';

  /** « Refilé récemment » : les derniers liens, transferts et demandes. */
  const GROUPES = /** @type {const} */ ([
    ["Aujourd'hui", 86_400_000],
    ['Cette semaine', 7 * 86_400_000],
    ['Plus tôt', Infinity],
  ]);

  const liste = $derived(partages.liste.slice(0, 20));
  const liensActifs = $derived(partages.liste.filter((p) => p.type === 'lien' && p.statut === 'actif').length);
  const transferts = $derived(partages.liste.filter((p) => p.type === 'transfert').length);

  /** Groupes successifs : [titre, partages][] */
  const parGroupe = $derived.by(() => {
    const maintenant = Date.now();
    /** @type {[string, import('../lib/partages.svelte.js').Partage[]][]} */
    const res = [];
    for (const p of liste) {
      const titre = GROUPES.find(([, age]) => maintenant - p.cree < age)?.[0] ?? 'Plus tôt';
      const dernier = res.at(-1);
      if (dernier && dernier[0] === titre) dernier[1].push(p);
      else res.push([titre, [p]]);
    }
    return res;
  });

  /** @param {import('../lib/partages.svelte.js').Partage} p */
  function etiquetteStatut(p) {
    if (p.statut === 'revoque') return p.type === 'demande' ? 'close' : 'révoqué';
    if (p.statut === 'expire') return 'expiré';
    if (p.statut === 'epuise') return 'épuisé';
    return null;
  }
</script>

<aside class="historique" class:ouvert={ui.histo} aria-labelledby="titre-historique">
  <div class="histo-tete">
    <h2 id="titre-historique">Refilé récemment</h2>
    <button type="button" class="btn btn-s btn-fantome" onclick={() => ((ui.histo = false), ouvrirRefiler('lien'))}>Tout voir</button>
    <button type="button" class="btn-icone histo-fermer" aria-label="Fermer" onclick={() => (ui.histo = false)}><Icone nom="croix" /></button>
  </div>
  <p class="histo-sous">{compte(liensActifs, 'lien actif', 'liens actifs')} · {compte(transferts, 'transfert')}</p>

  {#if partages.charge && liste.length === 0}
    <div class="lot-vide histo-vide">
      <Icone nom="comptoir" />
      <p>Rien de refilé pour l'instant. Posez des fichiers sur le comptoir, puis créez un lien ou un transfert.</p>
    </div>
  {/if}

  {#each parGroupe as [titre, membres] (titre)}
    <p class="histo-groupe">{titre}</p>
    {#each membres as p (p.id)}
      {@const statut = etiquetteStatut(p)}
      {@const personne = p.comptes[0]}
      <article class="histo-el" class:inactif={statut !== null} aria-label={p.titre}>
        {#if personne}
          <Avatar nom={personne.nom} type={personne.type} classe="histo-ico" />
        {:else if p.type === 'transfert'}
          <span class="histo-ico transfert"><Icone nom="envoyer" /></span>
        {:else if p.type === 'demande'}
          <span class="histo-ico range"><Icone nom="boite" /></span>
        {:else}
          <span class="histo-ico"><Icone nom={p.emails.length > 0 ? 'email' : 'lien'} /></span>
        {/if}
        <div class="histo-corps">
          <p class="histo-quoi">
            {#if p.type === 'demande'}
              Demande File-moi vers <strong>{p.destination?.nom}</strong>
            {:else if personne}
              {p.type === 'transfert' ? 'Transfert' : 'Partagé'} avec <strong>{personne.nom}</strong>{#if p.comptes.length > 1}&nbsp;+{p.comptes.length - 1}{/if}
            {:else if p.emails.length > 0}
              {p.type === 'transfert' ? 'Transfert' : 'Lien'} à <strong>{p.emails[0].email.split('@')[0]}</strong>{#if p.emails.length > 1}&nbsp;+{p.emails.length - 1}{/if}
            {:else}
              {p.type === 'transfert' ? 'Transfert par lien' : 'Lien'}
            {/if}
          </p>
          <p class="histo-titre" title={p.titre}>{p.titre}</p>
          <p class="histo-meta">
            <span title={dateLongue(p.cree)}>{date(p.cree)}</span>
            {#if p.type === 'demande'}
              <span><Icone nom="envoi" />{compte(p.depots ?? 0, 'dépôt')}</span>
            {:else}
              {#if p.type === 'transfert' && p.fichiers}<span>{taille(p.fichiers.taille)}</span>{/if}
              <span><Icone nom="oeil" />{compte(p.vues, 'vue')}</span>
              <span><Icone nom="telecharger" />{p.telechargements}{p.max ? `/${p.max}` : ''}</span>
              {#if p.protege}<span><Icone nom="cadenas" />protégé</span>{/if}
            {/if}
            {#if statut}
              <span class="expire">{statut}</span>
            {:else if p.expire}
              <span title={dateLongue(p.expire)}><Icone nom="horloge" />expire {date(p.expire)}</span>
            {/if}
          </p>
          {#if !statut}
            <div class="histo-actions">
              <BoutonCopier texte={p.url} classe="btn btn-s" />
              <a class="btn btn-s" href={p.url} target="_blank" rel="noopener noreferrer"><Icone nom="oeil" />Page</a>
            </div>
          {/if}
        </div>
      </article>
    {/each}
  {/each}
</aside>
