<script>
  import { session, ui } from '../lib/etat.svelte.js';
  import { ex } from '../lib/explorateur.svelte.js';
  import { taille } from '../lib/format.js';
  import { cibleDepot } from '../lib/fichiers.svelte.js';
  import { estAdmin, ouvrirAdmin } from '../lib/admin.svelte.js';
  import { peutRefiler } from '../lib/partages.svelte.js';
  import Icone from './Icone.svelte';

  /** Icône d'un lieu, devinée d'après son nom. @param {string} nom */
  function iconeDe(nom) {
    const n = nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (/photo|image|album/.test(n)) return 'image';
    if (/film|video|media|serie/.test(n)) return 'video';
    if (/musique|audio|son|podcast/.test(n)) return 'audio';
    if (/document|papier|admin/.test(n)) return 'document';
    if (/code|projet|atelier|dev/.test(n)) return 'code';
    if (/archive|sauvegarde|backup/.test(n)) return 'archive';
    return 'dossier';
  }

  /** Espace du disque le plus grand : celui de la baie, en général. */
  const espace = $derived(
    ex.racines.reduce(
      (/** @type {{ total: number, libre: number } | null} */ m, r) => (r.espace && (!m || r.espace.total > m.total) ? r.espace : m),
      null,
    ),
  );

  /** @param {string | null} racine */
  function aller(racine) {
    ui.tiroir = false;
    ex.ouvrir(racine, '/');
  }
</script>

<nav class="lieux" class:ouvert={ui.tiroir} id="lieux" aria-label="Lieux">
  <div>
    <p class="lieux-titre" id="t-lieux">Lieux</p>
    <ul aria-labelledby="t-lieux">
      <li>
        <button class="lieu" aria-current={ex.racine === null && !ex.recherche.active && !ui.admin ? 'page' : undefined} onclick={() => aller(null)}>
          <Icone nom="disque" classe="lieu-ico" />
          <span class="lieu-texte"
            >{session.serveur}{#if espace}<span class="lieu-badge">{taille(espace.total - espace.libre)} sur {taille(espace.total)}</span>{/if}</span
          >
        </button>
      </li>
      {#each ex.racines as r (r.id)}
        <li>
          <button
            class="lieu"
            aria-current={ex.racine === r.id && !ex.recherche.active && !ui.admin ? 'page' : undefined}
            disabled={!r.disponible}
            use:cibleDepot={r.disponible && !r.lectureSeule && r.droits.ecrire ? { racine: r.id, chemin: '/' } : null}
            onclick={() => aller(r.id)}
          >
            <Icone nom={iconeDe(r.nom)} classe="lieu-ico" />
            <span class="lieu-texte">
              <span>{r.nom}</span>
              {#if !r.disponible}
                <span class="lieu-badge"><Icone nom="alerte" />Indisponible</span>
              {:else if r.lectureSeule || !r.droits.ecrire}
                <span class="lieu-badge"><Icone nom="cadenas" />Lecture seule</span>
              {:else if r.espace && r.espace.total > 0}
                <span class="lieu-jauge"><i style:transform="scaleX({(r.espace.total - r.espace.libre) / r.espace.total})"></i></span>
              {/if}
            </span>
          </button>
        </li>
      {/each}
      {#if peutRefiler()}
        <li class="seulement-etroit">
          <button class="lieu" onclick={() => ((ui.tiroir = false), (ui.histo = true))}>
            <Icone nom="comptoir" classe="lieu-ico" />
            <span class="lieu-texte"><span>Refilé récemment</span></span>
          </button>
        </li>
      {/if}
      <li>
        <button class='lieu' onclick={() => ((ui.tiroir = false), (ui.recus = true))}>
          <Icone nom='boite' classe='lieu-ico' />
          <span class='lieu-texte'><span>Partagés avec moi</span></span>
        </button>
      </li>
      {#if ex.racines.length > 0}
        <li>
          <button class='lieu' onclick={() => ((ui.tiroir = false), (ui.corbeille = true))}>
            <Icone nom='corbeille' classe='lieu-ico' />
            <span class='lieu-texte'><span>Corbeille</span></span>
          </button>
        </li>
      {/if}
      {#if estAdmin()}
        <li>
          <button class="lieu" aria-current={ui.admin ? 'page' : undefined} onclick={() => ouvrirAdmin()}>
            <Icone nom="bouclier" classe="lieu-ico" />
            <span class="lieu-texte"><span>Administration</span></span>
          </button>
        </li>
      {/if}
    </ul>
    {#if ex.racines.length === 0}
      <p class="lieux-rien">Aucun dossier ne vous est encore ouvert. Demandez l'accès à un administrateur.</p>
    {/if}
  </div>
  <div class="lieux-pied">
    <b>{session.serveur}</b>
    {#if espace && espace.total > 0}
      <div class="jauge" class:alerte={espace.libre / espace.total < 0.1}>
        <i style:--p={(espace.total - espace.libre) / espace.total}></i>
      </div>
      {taille(espace.libre)} libres ·
    {:else}
      <br />
    {/if}
    {#if session.quota?.limite}
      <span class='quota-perso'>
        Votre espace : {taille(session.quota.utilise)} sur {taille(session.quota.limite)}
        <span class='jauge' class:alerte={session.quota.utilise / session.quota.limite > 0.9}
          ><i style:--p={Math.min(1, session.quota.utilise / session.quota.limite)}></i></span
        >
      </span>
    {/if}
    {session.version === 'dev' ? 'dev' : `v${session.version}`}
  </div>
</nav>
