<script>
  import { onMount } from 'svelte';

  import { comptoir } from '../lib/comptoir.svelte.js';
  import { basculerTheme, session, toast, toastErreur, ui } from '../lib/etat.svelte.js';
  import { ex, lireUrl } from '../lib/explorateur.svelte.js';
  import { apercu, poser } from '../lib/actions.svelte.js';
  import Tete from '../composants/Tete.svelte';
  import Lieux from '../composants/Lieux.svelte';
  import Explorateur from '../composants/Explorateur.svelte';
  import Comptoir from '../composants/Comptoir.svelte';
  import Apercu from '../composants/Apercu.svelte';
  import Palette from '../composants/Palette.svelte';
  import Aide from '../composants/Aide.svelte';
  import Compte from '../composants/Compte.svelte';
  import Menu from '../composants/Menu.svelte';
  import ChoixDossier from '../composants/ChoixDossier.svelte';
  import Corbeille from '../composants/Corbeille.svelte';
  import DepotGlobal from '../composants/DepotGlobal.svelte';
  import Historique from '../composants/Historique.svelte';
  import PartagesRecus from '../composants/PartagesRecus.svelte';
  import Refiler from '../composants/Refiler.svelte';
  import { chargerPartages, chargerPersonnes, ouvrirRefiler, peutRefiler } from '../lib/partages.svelte.js';
  import { nouveauDossier, peutEcrireIci } from '../lib/fichiers.svelte.js';
  import { estAdmin, ongletDeUrl, ouvrirAdmin } from '../lib/admin.svelte.js';
  import Admin from '../composants/Admin.svelte';
  import PanneauDetails from '../composants/PanneauDetails.svelte';
  import FicheDetails from '../composants/FicheDetails.svelte';
  import { ouvrirDetails } from '../lib/details.js';

  onMount(() => {
    const { racine, chemin } = lireUrl();
    const onglet = estAdmin() ? ongletDeUrl() : null;
    if (onglet) ouvrirAdmin(onglet, { historique: 'replace', animer: false });
    Promise.all([ex.chargerRacines(), comptoir.charger()])
      .catch(toastErreur)
      .finally(() => {
        if (!onglet) ex.ouvrir(racine, chemin, { historique: 'replace' });
      });
    if (session.utilisateur?.mdpProvisoire) {
      ui.compte = true;
      toast('Choisissez votre mot de passe', { sous: 'Celui que vous avez reçu est provisoire.', ico: 'cle', duree: 8000 });
    }
    chargerPartages();
    chargerPersonnes();
    const surRetour = () => {
      const o = estAdmin() ? ongletDeUrl() : null;
      if (o) {
        ouvrirAdmin(o, { historique: null });
        return;
      }
      const lieu = lireUrl();
      ex.ouvrir(lieu.racine, lieu.chemin, { historique: null });
    };
    addEventListener('popstate', surRetour);
    return () => removeEventListener('popstate', surRetour);
  });

  const refile = $derived(peutRefiler());
  /** Une sélection : son panneau de détails remplace « Refilé récemment ». */
  const panneau = $derived(ex.selection.size > 0 && !ui.admin);

  const dialogueOuvert = () =>
    ui.palette || ui.aide || ui.compte || ui.corbeille || ui.recus || ui.refiler !== null || ui.choix !== null || apercu.index >= 0 || ui.menu !== null || ui.details !== null;

  /** @param {EventTarget | null} cible */
  function estSaisie(cible) {
    const el = /** @type {HTMLElement | null} */ (cible);
    return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
  }

  /** Raccourcis valables partout (la liste gère ses propres flèches). @param {KeyboardEvent} e */
  function surTouche(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      ui.menu = null;
      ui.palette = !ui.palette;
      return;
    }
    if (dialogueOuvert() || e.defaultPrevented) return;
    if (estSaisie(e.target)) return;
    if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault();
      ex.remonter();
      return;
    }
    if (mod || e.altKey) return;
    switch (e.key) {
      case '/':
        e.preventDefault();
        ui.focusRecherche += 1;
        break;
      case '?':
        e.preventDefault();
        ui.aide = true;
        break;
      case 'D':
        if (e.shiftKey) basculerTheme();
        break;
      case 'C':
        if (e.shiftKey) comptoir.vider();
        break;
      case 'c':
        poser(ex.cibles());
        break;
      case 'l':
      case 'L':
        if (peutRefiler()) {
          e.preventDefault();
          ouvrirRefiler('lien');
        }
        break;
      case 't':
      case 'T':
        if (peutRefiler()) {
          e.preventDefault();
          ouvrirRefiler('transfert');
        }
        break;
      case 'n':
      case 'N':
        if (peutEcrireIci()) {
          e.preventDefault();
          nouveauDossier();
        }
        break;
      case 'i':
      case 'I': {
        const [cible] = ex.cibles();
        if (cible) {
          e.preventDefault();
          ouvrirDetails(cible);
        }
        break;
      }
      case 'g':
      case 'G':
        ex.changerVue(ex.vue === 'liste' ? 'grille' : 'liste');
        break;
      case 'Backspace':
        e.preventDefault();
        ex.remonter();
        break;
      case 'Escape':
        if (ui.histo) ui.histo = false;
        else if (ui.tiroir) ui.tiroir = false;
        else if (ex.recherche.active) ex.fermerRecherche();
        else ex.deselectionner();
        break;
      default:
    }
  }
</script>

<svelte:window onkeydown={surTouche} />

<div class="app" class:sans-histo={!refile && !panneau} class:avec-panneau={panneau} class:mode-admin={ui.admin}>
  <Tete />
  <Lieux />
  {#if ui.tiroir}
    <div class="voile-tiroir" aria-hidden="true" onclick={() => (ui.tiroir = false)}></div>
  {/if}
  <main class="centre" id="centre" tabindex="-1">
    {#if ui.admin}<Admin />{:else}<Explorateur />{/if}
  </main>
  {#if ui.histo}
    <div class="voile-tiroir voile-histo" aria-hidden="true" onclick={() => (ui.histo = false)}></div>
  {/if}
  {#if panneau && !ui.histo}<PanneauDetails />{:else if refile && !ui.admin}<Historique />{/if}
  <Comptoir />
</div>

<Apercu />
<Palette />
<Aide />
<Compte />
<Menu />
<ChoixDossier />
<Corbeille />
<PartagesRecus />
<Refiler />
<FicheDetails />
<DepotGlobal bloque={dialogueOuvert} />
