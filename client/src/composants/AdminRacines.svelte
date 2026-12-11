<script>
  import { adm } from '../lib/admin.svelte.js';
  import { compte, taille, teinte } from '../lib/format.js';
  import Icone from './Icone.svelte';
</script>

<p class="histo-sous racines-note">
  Les racines et leur mode se déclarent dans la variable <code>REFILE_RACINES</code> du conteneur (<code>Nom:/chemin:ro</code> ou
  <code>:rw</code>). Une racine en lecture seule l'est pour tout le monde, administrateurs compris.
</p>

<div class="racines-grille">
  {#each adm.resume?.racines ?? [] as r, k (r.id)}
    {@const p = r.espace && r.espace.total > 0 ? (r.espace.total - r.espace.libre) / r.espace.total : 0}
    <section class="racine-carte" class:indisponible={!r.disponible} aria-labelledby="r-{r.id}" style:--i={k}>
      <div class="haut">
        <span class="vg vg-dossier" style:--h={teinte(r.nom)}><Icone nom="dossier" /></span>
        <h3 id="r-{r.id}">{r.nom}</h3>
        {#if !r.disponible}
          <span class="pastille danger"><Icone nom="alerte" />Indisponible</span>
        {:else if r.lectureSeule}
          <span class="pastille neutre"><Icone nom="cadenas" />Lecture seule</span>
        {:else}
          <span class="pastille ok"><Icone nom="coche" />Lecture-écriture</span>
        {/if}
      </div>
      <div class="racine-source"><code>{r.source}</code> → <code>/{r.id}</code></div>
      {#if r.espace && r.espace.total > 0}
        <div
          class="jauge"
          class:alerte={p > 0.9}
          role="meter"
          aria-label="Espace occupé sur le disque de {r.nom}"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={Math.round(p * 100)}
        >
          <i style:--p={p}></i>
        </div>
        <small class="discret">{taille(r.espace.total - r.espace.libre)} utilisés sur {taille(r.espace.total)} ({Math.round(p * 100)} %) · {taille(r.espace.libre)} libres</small>
      {:else if !r.disponible}
        <small class="discret">Le dossier est introuvable dans le conteneur : vérifiez le montage du volume.</small>
      {/if}
      <small class="discret">{r.regles > 0 ? compte(r.regles, 'règle de droits', 'règles de droits') : 'Aucune règle : réservée aux administrateurs'}</small>
    </section>
  {/each}
</div>
