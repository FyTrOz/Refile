<script>
  import { adm, membre, supprimerGroupe } from '../lib/admin.svelte.js';
  import { ui } from '../lib/etat.svelte.js';
  import { compte } from '../lib/format.js';
  import Avatar from './Avatar.svelte';
  import Icone from './Icone.svelte';

  /** @typedef {import('../lib/admin.svelte.js').GroupeAdmin} GroupeAdmin */

  const parId = $derived(new Map(adm.utilisateurs.map((u) => [u.id, u])));

  /** @param {GroupeAdmin} g @param {Event} e */
  function ajouter(g, e) {
    const select = /** @type {HTMLSelectElement} */ (e.currentTarget);
    const c = parId.get(Number(select.value));
    select.value = '';
    if (c) membre(g, c, true);
  }

  /** @param {GroupeAdmin} g @param {MouseEvent} e */
  function menu(g, e) {
    const bouton = /** @type {HTMLElement} */ (e.currentTarget);
    const r = bouton.getBoundingClientRect();
    ui.menu = {
      x: r.right - 240,
      y: r.bottom + 4,
      titre: g.nom,
      origine: bouton,
      entrees: [
        { t: 'Renommer, décrire…', i: 'reglages', faire: () => (adm.fiche = { type: 'groupe', groupe: g }) },
        '-',
        {
          t: 'Supprimer le groupe…',
          i: 'corbeille',
          danger: true,
          faire: () =>
            (adm.fiche = /** @type {any} */ ({
              type: 'confirmer',
              titre: `Supprimer le groupe « ${g.nom} » ?`,
              texte: `Ses membres gardent leur compte, mais perdent les droits donnés au groupe : ses règles sont retirées de tous les dossiers.`,
              verbe: 'Supprimer',
              danger: true,
              faire: () => supprimerGroupe(g),
            })),
        },
      ],
    };
  }
</script>

<div class="admin-barre">
  <p class="admin-compte">{compte(adm.groupes.length, 'groupe')}</p>
  <button class="btn btn-accent" onclick={() => (adm.fiche = { type: 'groupe', groupe: null })}><Icone nom="plus" />Nouveau groupe</button>
</div>

{#if adm.groupes.length === 0 && !adm.chargement}
  <div class="vide vide-admin">
    <Icone nom="groupe" classe="vide-ico" />
    <h2 class="vide-titre">Aucun groupe</h2>
    <p class="vide-texte">Un groupe (« Famille », « Bureau »…) reçoit des droits comme une personne : tous ses membres en profitent.</p>
  </div>
{:else}
  <div class="groupes-grille">
    {#each adm.groupes as g, k (g.id)}
      {@const candidats = adm.utilisateurs.filter((u) => !g.membres.includes(u.id))}
      <section class="groupe-carte" aria-labelledby="g-{g.id}" style:--i={k}>
        <div class="haut">
          <span class="avatar avatar-l groupe" style:--h={g.couleur} aria-hidden="true"><Icone nom="groupe" /></span>
          <div class="groupe-t">
            <h3 id="g-{g.id}">{g.nom}</h3>
            <p>{g.description || compte(g.membres.length, 'membre')}</p>
          </div>
          <button class="btn-icone" aria-label="Actions sur le groupe {g.nom}" aria-haspopup="menu" onclick={(e) => menu(g, e)}
            ><Icone nom="points" /></button
          >
        </div>
        {#if g.membres.length > 0}
          <ul class="membres" aria-label="Membres de {g.nom}">
            {#each g.membres as id (id)}
              {@const c = parId.get(id)}
              {#if c}
                <li class="membre">
                  <Avatar nom={c.nom} classe="avatar-s" />
                  <span>{c.nom}</span>
                  <button class="btn-icone" aria-label="Retirer {c.nom} du groupe {g.nom}" onclick={() => membre(g, c, false)}
                    ><Icone nom="croix" classe="ico-s" /></button
                  >
                </li>
              {/if}
            {/each}
          </ul>
        {:else}
          <p class="groupe-vide">Personne dans ce groupe pour l'instant.</p>
        {/if}
        {#if candidats.length > 0}
          <label class="vh" for="ajout-{g.id}">Ajouter un membre à {g.nom}</label>
          <select class="select" id="ajout-{g.id}" value="" onchange={(e) => ajouter(g, e)}>
            <option value="">+ Ajouter un membre</option>
            {#each candidats as c (c.id)}<option value={c.id}>{c.nom}{c.actif ? '' : ' (désactivé)'}</option>{/each}
          </select>
        {/if}
      </section>
    {/each}
  </div>
{/if}
