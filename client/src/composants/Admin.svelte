<script>
  import { adm, ONGLETS, ouvrirAdmin } from '../lib/admin.svelte.js';
  import { compte, taille } from '../lib/format.js';
  import AdminComptes from './AdminComptes.svelte';
  import AdminDroits from './AdminDroits.svelte';
  import AdminGroupes from './AdminGroupes.svelte';
  import AdminJournal from './AdminJournal.svelte';
  import AdminRacines from './AdminRacines.svelte';
  import FicheAdmin from './FicheAdmin.svelte';
  import Icone from './Icone.svelte';

  /** Espace total et utilisé des racines (disques distincts comptés une fois). */
  const espace = $derived.by(() => {
    /** @type {string[]} */
    const vus = [];
    let total = 0;
    let libre = 0;
    for (const r of adm.resume?.racines ?? []) {
      if (!r.espace) continue;
      const cle = `${r.espace.total}:${r.espace.libre}`;
      if (vus.includes(cle)) continue;
      vus.push(cle);
      total += r.espace.total;
      libre += r.espace.libre;
    }
    return total > 0 ? { total, utilise: total - libre } : null;
  });

  /** Flèches entre les onglets (motif tablist). @param {KeyboardEvent} e */
  function toucheOnglets(e) {
    const i = ONGLETS.findIndex((o) => o[0] === adm.onglet);
    let j = -1;
    if (e.key === 'ArrowRight') j = (i + 1) % ONGLETS.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + ONGLETS.length) % ONGLETS.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = ONGLETS.length - 1;
    if (j < 0) return;
    e.preventDefault();
    ouvrirAdmin(ONGLETS[j][0]);
    queueMicrotask(() => document.getElementById(`adm-${ONGLETS[j][0]}`)?.focus());
  }
</script>

<section class="admin" aria-label="Administration">
  <div class="admin-tete">
    <div>
      <h1>Administration</h1>
      <p>
        {adm.resume?.serveur ?? ''}
        {#if adm.resume}· {compte(adm.resume.comptes, 'compte')}{#if adm.resume.actifs < adm.resume.comptes}&nbsp;({adm.resume.actifs} actifs){/if}{/if}
        {#if espace}· {taille(espace.utilise)} utilisés sur {taille(espace.total)}{/if}
      </p>
    </div>
  </div>

  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="admin-onglets" role="tablist" aria-label="Sections d'administration" onkeydown={toucheOnglets}>
    {#each ONGLETS as [id, libelle, ico] (id)}
      <button
        role="tab"
        id="adm-{id}"
        aria-selected={adm.onglet === id}
        tabindex={adm.onglet === id ? 0 : -1}
        aria-controls="adm-panneau"
        onclick={() => ouvrirAdmin(id)}><Icone nom={ico} />{libelle}</button
      >
    {/each}
  </div>

  {#key adm.onglet}
    <div class="admin-panneau" id="adm-panneau" role="tabpanel" aria-labelledby="adm-{adm.onglet}" aria-busy={adm.chargement}>
      {#if adm.onglet === 'utilisateurs'}
        <AdminComptes />
      {:else if adm.onglet === 'groupes'}
        <AdminGroupes />
      {:else if adm.onglet === 'droits'}
        <AdminDroits />
      {:else if adm.onglet === 'racines'}
        <AdminRacines />
      {:else}
        <AdminJournal />
      {/if}
    </div>
  {/key}
</section>

<FicheAdmin />
