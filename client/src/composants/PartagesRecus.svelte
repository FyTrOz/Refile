<script>
  import { api } from '../lib/api.js';
  import { dialogue } from '../lib/dialogue.js';
  import { toastErreur, ui } from '../lib/etat.svelte.js';
  import { compte, date, dateLongue } from '../lib/format.js';
  import Avatar from './Avatar.svelte';
  import Icone from './Icone.svelte';

  /**
   * @typedef {{ id: number, type: string, titre: string, message: string | null, url: string, cree: number,
   *   expire: number | null, protege: boolean, auteur: string, nombre: number }} Recu
   */

  /** @type {Recu[]} */
  let liste = $state([]);
  let chargement = $state(false);

  $effect(() => {
    if (ui.recus) charger();
  });

  async function charger() {
    chargement = true;
    try {
      liste = (await api('/partages/recus')).partages;
    } catch (erreur) {
      toastErreur(erreur);
    } finally {
      chargement = false;
    }
  }

  const fermer = () => (ui.recus = false);
</script>

<dialog class="corbeille" aria-labelledby="recus-titre" use:dialogue={{ ouvert: ui.recus, fermer }}>
  {#if ui.recus}
    <div class="carte-dlg">
      <div class="dlg-tete">
        <h2 id="recus-titre">Partagés avec moi</h2>
        <button type="button" class="btn-icone" aria-label="Fermer" onclick={fermer}><Icone nom="croix" /></button>
      </div>
      <p class="choix-info">Ce que d'autres vous ont refilé, à vous ou à l'un de vos groupes.</p>
      <div class="corbeille-liste" aria-busy={chargement}>
        {#if liste.length === 0 && !chargement}
          <div class="corbeille-vide">
            <Icone nom="boite" />
            <p><strong>Rien pour l'instant</strong>Quand quelqu'un vous refile des fichiers, ils apparaissent ici.</p>
          </div>
        {:else}
          <ul aria-label="Partages reçus">
            {#each liste as p (p.id)}
              <li class="corbeille-el">
                <Avatar nom={p.auteur} />
                <div class="corbeille-t">
                  <span class="corbeille-nom">{p.titre}</span>
                  <small
                    >{p.auteur} · <span title={dateLongue(p.cree)}>{date(p.cree)}</span> · {compte(p.nombre, p.type === 'transfert' ? 'fichier' : 'élément')}{#if p.expire}&nbsp;·
                      expire {date(p.expire)}{/if}{#if p.protege}&nbsp;· protégé{/if}</small
                  >
                  {#if p.message}<small class="recu-mot">« {p.message} »</small>{/if}
                </div>
                <a class="btn btn-s" href={p.url} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir {p.titre}"
                  ><Icone nom="oeil" /><span class="btn-texte">Ouvrir</span></a
                >
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      <div class="dlg-pied">
        <button type="button" class="btn btn-accent" onclick={fermer}>Fermer</button>
      </div>
    </div>
  {/if}
</dialog>
