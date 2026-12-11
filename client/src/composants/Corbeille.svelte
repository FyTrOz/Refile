<script>
  import { api } from '../lib/api.js';
  import { dialogue } from '../lib/dialogue.js';
  import { toast, toastErreur, ui } from '../lib/etat.svelte.js';
  import { ex, parentDe } from '../lib/explorateur.svelte.js';
  import { rafraichirQuota, restaurer } from '../lib/fichiers.svelte.js';
  import { compte, date, dateLongue, taille } from '../lib/format.js';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';

  /**
   * @typedef {{ id: number, racine: string, chemin: string, nom: string, dossier: boolean, taille: number | null,
   *   supprimePar: string | null, supprimeLe: number, expire: number }} ObjetCorbeille
   */

  /** @type {ObjetCorbeille[]} */
  let elements = $state([]);
  let jours = $state(30);
  let chargement = $state(false);
  /** Suppression définitive en attente de confirmation : id, ou 'tout'. */
  /** @type {number | 'tout' | null} */
  let aConfirmer = $state(null);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteur;

  const total = $derived(elements.reduce((s, e) => s + (e.taille ?? 0), 0));

  $effect(() => {
    if (ui.corbeille) charger();
    else aConfirmer = null;
  });

  async function charger() {
    chargement = true;
    try {
      const r = await api('/corbeille');
      elements = r.elements;
      jours = r.jours;
    } catch (erreur) {
      toastErreur(erreur);
    } finally {
      chargement = false;
    }
  }

  /** @param {string} racine @param {string} chemin */
  function origine(racine, chemin) {
    const nom = ex.racines.find((r) => r.id === racine)?.nom ?? racine;
    const parent = parentDe(chemin);
    return parent === '/' ? nom : `${nom}${parent}`;
  }

  /** @param {ObjetCorbeille} e */
  async function remettre(e) {
    const faits = await restaurer([e.id]);
    if (faits.length > 0) await charger();
  }

  /** Premier clic : demande confirmation ; second clic (dans les 5 s) : supprime. @param {number | 'tout'} quoi */
  async function supprimer(quoi) {
    if (aConfirmer !== quoi) {
      aConfirmer = quoi;
      clearTimeout(minuteur);
      minuteur = setTimeout(() => (aConfirmer = null), 5000);
      return;
    }
    aConfirmer = null;
    const ids = quoi === 'tout' ? elements.map((e) => e.id) : [quoi];
    try {
      const r = await api('/corbeille/supprimer', { methode: 'POST', corps: { ids } });
      toast(`${compte(r.supprimes.length, 'élément supprimé', 'éléments supprimés')} définitivement`, { ico: 'corbeille' });
      await Promise.all([charger(), rafraichirQuota()]);
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  const fermer = () => (ui.corbeille = false);
</script>

<dialog class="corbeille" aria-labelledby="corbeille-titre" use:dialogue={{ ouvert: ui.corbeille, fermer }}>
  {#if ui.corbeille}
    <div class="carte-dlg">
      <div class="dlg-tete">
        <h2 id="corbeille-titre">Corbeille</h2>
        <button class="btn-icone" aria-label="Fermer" onclick={fermer}><Icone nom="croix" /></button>
      </div>
      <p class="choix-info">
        Ce que vous avez mis à la corbeille. Tout y est supprimé pour de bon au bout de {compte(jours, 'jour')}.
        {#if elements.length > 0}<strong>{compte(elements.length, 'élément')} · {taille(total)}</strong>{/if}
      </p>
      <div class="corbeille-liste" aria-busy={chargement}>
        {#if elements.length === 0 && !chargement}
          <div class="corbeille-vide">
            <Icone nom="corbeille" />
            <p><strong>La corbeille est vide</strong>Les éléments supprimés s'y gardent {compte(jours, 'jour')}.</p>
          </div>
        {:else}
          <ul aria-label="Éléments dans la corbeille">
            {#each elements as e (e.id)}
              <li class="corbeille-el">
                <Vignette element={e} miniature={false} />
                <div class="corbeille-t">
                  <span class="corbeille-nom">{e.nom}</span>
                  <small
                    >Venait de {origine(e.racine, e.chemin)} · <span title={dateLongue(e.supprimeLe)}>supprimé {date(e.supprimeLe)}</span
                    >{#if e.taille}&nbsp;· {taille(e.taille)}{/if}</small
                  >
                </div>
                <button class="btn btn-s" onclick={() => remettre(e)} aria-label="Restaurer {e.nom}"
                  ><Icone nom="retour" /><span class="btn-texte">Restaurer</span></button
                >
                <button
                  class="btn btn-s btn-danger"
                  class:confirmer={aConfirmer === e.id}
                  onclick={() => supprimer(e.id)}
                  aria-label={aConfirmer === e.id ? `Confirmer la suppression définitive de ${e.nom}` : `Supprimer ${e.nom} définitivement`}
                  >{#if aConfirmer === e.id}Confirmer{:else}<Icone nom="croix" />{/if}</button
                >
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      <div class="dlg-pied">
        {#if elements.length > 0}
          <button class="btn btn-danger corbeille-vider" class:confirmer={aConfirmer === 'tout'} onclick={() => supprimer('tout')}
            ><Icone nom="corbeille" />{aConfirmer === 'tout' ? 'Confirmer : tout supprimer' : 'Vider la corbeille'}</button
          >
        {/if}
        <button class="btn btn-accent" onclick={fermer}>Fermer</button>
      </div>
      <p class="vh" aria-live="assertive">{aConfirmer !== null ? 'Appuyez encore pour confirmer : la suppression est définitive.' : ''}</p>
    </div>
  {/if}
</dialog>
