<script>
  import { tick } from 'svelte';

  import { comptoir } from '../lib/comptoir.svelte.js';
  import { session, ui } from '../lib/etat.svelte.js';
  import { ex } from '../lib/explorateur.svelte.js';
  import { compte, date, dateLongue, taille } from '../lib/format.js';
  import { aApercu, ouvrirApercu, ouvrirElement, ouvrirMenu, poser, telecharger } from '../lib/actions.svelte.js';
  import { choisirEtEnvoyer } from '../lib/envois.svelte.js';
  import {
    TYPE_GLISSE,
    cibleDepot,
    commencerRenommage,
    debutGlissement,
    deplacer,
    finGlissement,
    mettreALaCorbeille,
    nouveauDossier,
    peutEcrireIci,
    peutRenommer,
    peutSupprimer,
  } from '../lib/fichiers.svelte.js';
  import { appuiLong } from '../lib/appui-long.js';
  import { lasso, synchroniser } from '../lib/lasso.js';
  import { brouillons } from '../lib/edition.svelte.js';
  import ChampNom from './ChampNom.svelte';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';

  /** Rangées rendues en plus au-dessus et au-dessous de la partie visible. */
  const MARGE = 6;
  /** Éléments animés à l'arrivée dans un dossier (les premiers seulement). */
  const CASCADE = 24;

  /** @type {HTMLElement | undefined} */
  let zone = $state();
  /** @type {HTMLElement | undefined} */
  let liste = $state();

  // Géométrie mesurée sur le rendu réel (elle change avec la vue et l'écran).
  let defilement = $state(0);
  let hauteurZone = $state(600);
  let colonnes = $state(1);
  let pas = $state(53);
  let ecart = $state(1);
  let haut = $state(6);
  let cascade = $state(true);

  const grille = $derived(ex.vue === 'grille');
  const total = $derived(ex.elements.length);
  const rangees = $derived(Math.ceil(total / colonnes));
  const premiere = $derived(Math.min(rangees, Math.max(0, Math.floor((defilement - haut) / pas) - MARGE)));
  const derniere = $derived(Math.min(rangees, Math.max(premiere, Math.ceil((defilement - haut + hauteurZone) / pas) + MARGE)));
  const debut = $derived(premiere * colonnes);
  const fin = $derived(Math.min(total, derniere * colonnes));
  const visibles = $derived(ex.elements.slice(debut, fin));
  const avant = $derived(premiere * pas);
  const apres = $derived(Math.max(0, (rangees - derniere) * pas));
  const grossier = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  /** Fil d'Ariane : serveur, racine, puis chaque dossier. */
  const ariane = $derived.by(() => {
    /** @type {{ nom: string, racine: string | null, chemin: string }[]} */
    const fil = [{ nom: session.serveur, racine: null, chemin: '/' }];
    if (ex.recherche.active) return fil;
    if (!ex.racine) return fil;
    fil.push({ nom: ex.racineCourante?.nom ?? ex.racine, racine: ex.racine, chemin: '/' });
    if (ex.chemin !== '/') {
      let chemin = '';
      for (const segment of ex.chemin.slice(1).split('/')) {
        chemin += `/${segment}`;
        fil.push({ nom: segment, racine: ex.racine, chemin });
      }
    }
    return fil;
  });

  function mesurer() {
    if (!zone) return;
    hauteurZone = zone.clientHeight;
    if (!liste) return;
    const style = getComputedStyle(liste);
    const nouvelEcart = Number.parseFloat(style.rowGap) || 0;
    const nouvellesColonnes = grille ? Math.max(1, style.gridTemplateColumns.split(' ').filter(Boolean).length) : 1;
    const el = /** @type {HTMLElement | null} */ (liste.querySelector('.el'));
    const nouveauHaut = liste.offsetTop + (Number.parseFloat(style.paddingTop) || 0);
    if (nouvelEcart !== ecart) ecart = nouvelEcart;
    if (nouvellesColonnes !== colonnes) colonnes = nouvellesColonnes;
    if (nouveauHaut !== haut) haut = nouveauHaut;
    if (el && el.offsetHeight > 0 && el.offsetHeight + nouvelEcart !== pas) pas = el.offsetHeight + nouvelEcart;
  }

  // Mesure après chaque changement de vue ou de contenu, et à chaque redimensionnement.
  $effect(() => {
    void ex.vue;
    void total;
    void ex.generation;
    tick().then(mesurer);
  });

  $effect(() => {
    if (!zone) return;
    const observateur = new ResizeObserver(() => mesurer());
    observateur.observe(zone);
    return () => observateur.disconnect();
  });

  // Nouveau contenu : retour en haut, élément mis en avant visible, cascade d'entrée.
  $effect(() => {
    void ex.generation;
    cascade = true;
    const minuteur = setTimeout(() => (cascade = false), 900);
    tick().then(() => {
      if (zone) zone.scrollTop = 0;
      defilement = 0;
      mesurer();
      if (ex.focus > 0) assurerVisible(ex.focus);
    });
    return () => clearTimeout(minuteur);
  });

  // Élément créé, renommé ou arrivé : ramené à l'écran.
  $effect(() => {
    if (ex.revelation > 0) tick().then(reveler);
  });

  // Rendre le focus à la liste sur demande (navigation clavier, fin d'un dialogue).
  $effect(() => {
    if (ui.focusListe > 0) tick().then(() => liste?.focus({ preventScroll: true }));
  });

  /** Le panneau de détails a pu changer la largeur, donc les colonnes : on remesure avant de défiler. */
  async function reveler() {
    mesurer();
    await tick();
    assurerVisible(ex.focus);
  }

  /** @param {number} i */
  function assurerVisible(i) {
    if (!zone) return;
    const rangee = Math.floor(i / colonnes);
    const dessus = haut + rangee * pas;
    const dessous = dessus + pas - ecart;
    if (dessus < zone.scrollTop + 4) zone.scrollTop = Math.max(0, dessus - 12);
    else if (dessous > zone.scrollTop + zone.clientHeight - 24) zone.scrollTop = dessous - zone.clientHeight + 36;
    defilement = zone.scrollTop;
  }

  /** @param {import('../lib/explorateur.svelte.js').Element} e */
  function texteTaille(e) {
    if (e.estRacine) return e.lectureSeule ? 'Lecture seule' : '';
    if (e.dossier) return e.enfants === null || e.enfants === undefined ? '' : compte(e.enfants, 'élément');
    return taille(e.taille);
  }

  /** @param {import('../lib/explorateur.svelte.js').Element} e */
  function etiquette(e) {
    if (e.dossier) return `${e.nom}, ${e.estRacine ? 'lieu' : 'dossier'}${texteTaille(e) ? `, ${texteTaille(e)}` : ''}`;
    return `${e.nom}, ${taille(e.taille)}${e.sous ? `, dans ${e.sous}` : ''}`;
  }

  /** @param {Promise<unknown>} promesse */
  function puisFocus(promesse) {
    promesse.then(() => (ui.focusListe += 1));
  }

  /** @param {KeyboardEvent} ev */
  function touche(ev) {
    if (total === 0) return;
    const mod = ev.ctrlKey || ev.metaKey;
    const courant = ex.elements[ex.focus];
    const parPage = Math.max(1, Math.floor(hauteurZone / pas)) * colonnes;
    /** @type {number | null} */
    let cible = null;

    if (ev.altKey) {
      if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        puisFocus(ex.remonter());
      }
      return;
    }
    switch (ev.key) {
      case 'ArrowDown':
        cible = ex.focus + colonnes;
        break;
      case 'ArrowUp':
        cible = ex.focus - colonnes;
        break;
      case 'ArrowRight':
        if (grille) cible = ex.focus + 1;
        else if (courant?.dossier) {
          ev.preventDefault();
          puisFocus(ex.ouvrir(courant.racine, courant.chemin));
        }
        break;
      case 'ArrowLeft':
        if (grille) cible = ex.focus - 1;
        else {
          ev.preventDefault();
          puisFocus(ex.remonter());
        }
        break;
      case 'Home':
        cible = 0;
        break;
      case 'End':
        cible = total - 1;
        break;
      case 'PageDown':
        cible = ex.focus + parPage;
        break;
      case 'PageUp':
        cible = ex.focus - parPage;
        break;
      case 'Enter':
        ev.preventDefault();
        if (courant?.dossier) puisFocus(ex.ouvrir(courant.racine, courant.chemin));
        else if (courant) ouvrirElement(courant);
        return;
      case ' ':
        ev.preventDefault();
        if (!courant) return;
        if (!mod && aApercu(courant)) ouvrirApercu(courant);
        else ex.selectionner(ex.focus, { ctrl: true });
        return;
      case 'Backspace':
        ev.preventDefault();
        puisFocus(ex.remonter());
        return;
      case 'a':
      case 'A':
        if (mod) {
          ev.preventDefault();
          ex.toutSelectionner();
        }
        return;
      case 'F2':
        ev.preventDefault();
        if (courant && peutRenommer(courant)) commencerRenommage(courant);
        return;
      case 'Delete':
        ev.preventDefault();
        if (peutSupprimer(ex.cibles())) mettreALaCorbeille(ex.cibles());
        return;
      case 'F10':
      case 'ContextMenu':
        if (ev.key === 'F10' && !ev.shiftKey) return;
        ev.preventDefault();
        menuClavier();
        return;
      default:
        return;
    }
    if (cible === null) return;
    ev.preventDefault();
    cible = Math.max(0, Math.min(total - 1, cible));
    if (ev.shiftKey) {
      if (ex.ancre === null) ex.ancre = ex.focus;
      ex.selectionner(cible, { shift: true });
    } else if (mod) {
      ex.focus = cible;
    } else {
      ex.selectionner(cible);
    }
    assurerVisible(cible);
  }

  function menuClavier() {
    const cibles = ex.cibles();
    const el = document.getElementById(`el-${ex.focus}`);
    const r = el?.getBoundingClientRect();
    ouvrirMenu(r ? r.left + Math.min(r.width / 2, 220) : 200, r ? r.bottom - 6 : 200, cibles, liste ?? null);
  }

  /** @param {MouseEvent} ev @param {number} i */
  function clic(ev, i) {
    const e = ex.elements[i];
    if (grossier && !ev.ctrlKey && !ev.shiftKey && ex.selection.size === 0) {
      ex.focus = i;
      ouvrirElement(e);
      return;
    }
    ex.selectionner(i, { ctrl: ev.ctrlKey || ev.metaKey || (grossier && ex.selection.size > 0), shift: ev.shiftKey });
  }

  /** Écran tactile : le glisser vers le comptoir passe par le bouton « poser », l'appui long ouvre le menu. */
  const tactile = window.matchMedia('(pointer: coarse)').matches;

  /** @param {HTMLElement} ligne @param {number} x @param {number} y */
  function appuiLigne(ligne, x, y) {
    const i = Number(ligne.id.slice(3));
    const e = ex.elements[i];
    if (!e) return;
    if (!ex.selection.has(e.cle)) ex.selectionner(i);
    ouvrirMenu(x, y, ex.cibles(), liste ?? null);
  }

  /** @param {MouseEvent} ev @param {number} i */
  function menuSouris(ev, i) {
    ev.preventDefault();
    const e = ex.elements[i];
    if (!ex.selection.has(e.cle)) ex.selectionner(i);
    ouvrirMenu(ev.clientX, ev.clientY, ex.cibles(), liste ?? null);
  }

  /** Bouton « plus » de la barre de sélection (téléphone). @param {MouseEvent} ev */
  function menuSelection(ev) {
    const r = /** @type {HTMLElement} */ (ev.currentTarget).getBoundingClientRect();
    ouvrirMenu(r.right - 236, r.bottom + 4, ex.cibles(), liste ?? null);
  }

  /** @param {MouseEvent} ev @param {number} i @param {string} geste */
  function mini(ev, i, geste) {
    ev.stopPropagation();
    const e = ex.elements[i];
    if (geste === 'menu') {
      if (!ex.selection.has(e.cle)) ex.selectionner(i);
      const r = /** @type {HTMLElement} */ (ev.currentTarget).getBoundingClientRect();
      ouvrirMenu(r.right - 236, r.bottom + 4, ex.cibles(), liste ?? null);
    } else if (geste === 'comptoir') {
      poser(ex.selection.has(e.cle) ? ex.cibles() : [e], { depuis: /** @type {HTMLElement} */ (ev.currentTarget) });
    } else if (geste === 'telecharger') {
      telecharger([e]);
    }
  }

  /** @param {DragEvent} ev @param {number} i */
  function debutGlisse(ev, i) {
    const e = ex.elements[i];
    if (!ex.selection.has(e.cle)) ex.selectionner(i);
    const cibles = ex.cibles().filter((x) => !x.estRacine);
    if (cibles.length === 0 || !ev.dataTransfer) {
      ev.preventDefault();
      return;
    }
    ev.dataTransfer.setData(TYPE_GLISSE, JSON.stringify(cibles.map(({ racine, chemin, nom }) => ({ racine, chemin, nom }))));
    ev.dataTransfer.setData('text/plain', cibles.map((x) => x.nom).join('\n'));
    ev.dataTransfer.effectAllowed = 'copyMove';
    debutGlissement(cibles);
    ui.glisse = true;
  }

  /** @param {MouseEvent} ev */
  function clicVide(ev) {
    if (ev.target === zone || ev.target === liste) ex.deselectionner();
  }

  /* ---------- Lasso : sélection par zone (glisser au clic droit, ou au clic gauche depuis le vide) ---------- */

  /** Rectangle affiché, en coordonnées du contenu de la zone. @type {import('../lib/lasso.js').Rectangle | null} */
  let cadre = $state(null);
  /** Sélection d'avant le lasso : gardée avec Ctrl ou Maj, rendue par Échap. @type {Set<string>} */
  let selectionDepart = new Set();
  /** Ctrl ou Maj au départ : le lasso ajoute à la sélection au lieu de la remplacer. */
  let ajoutLasso = false;

  /** @returns {import('../lib/lasso.js').Geometrie | null} */
  function geometrieLasso() {
    if (!liste) return null;
    mesurer();
    const style = getComputedStyle(liste);
    const gaucheInterieur = Number.parseFloat(style.paddingLeft) || 0;
    const interieur = liste.clientWidth - gaucheInterieur - (Number.parseFloat(style.paddingRight) || 0);
    let largeur = interieur;
    let pasColonne = interieur;
    if (grille) {
      const pistes = style.gridTemplateColumns.split(' ').map(Number.parseFloat).filter((n) => n > 0);
      largeur = pistes[0] ?? interieur;
      pasColonne = largeur + (Number.parseFloat(style.columnGap) || 0);
    }
    return { haut, pas, hauteur: pas - ecart, gauche: liste.offsetLeft + gaucheInterieur, largeur, pasColonne, colonnes, total };
  }

  /** @type {import('../lib/lasso.js').OptionsLasso} */
  const optionsLasso = {
    actif: () => total > 0 && Boolean(liste),
    geometrie: geometrieLasso,
    commencer(ajout) {
      ajoutLasso = ajout;
      selectionDepart = new Set(ex.selection);
      // Le panneau de détails ne doit pas apparaître ou disparaître sous le pointeur (la grille changerait de colonnes).
      ui.panneauFige = ex.selection.size > 0;
      if (!ajout) ex.selection.clear();
    },
    changer(indices) {
      const touchees = indices.map((i) => ex.elements[i]?.cle).filter(Boolean);
      synchroniser(ex.selection, new Set([...(ajoutLasso ? selectionDepart : []), ...touchees]));
    },
    terminer(indices) {
      ui.panneauFige = null;
      if (indices.length > 0) {
        ex.focus = indices[0];
        ex.ancre = indices[0];
      } else if (ex.selection.size === 0) ex.ancre = null;
      liste?.focus({ preventScroll: true });
    },
    annuler() {
      ui.panneauFige = null;
      synchroniser(ex.selection, selectionDepart);
    },
    dessiner(r) {
      cadre = r;
    },
  };
</script>

<section class="explorateur" class:vue-grille={grille} aria-labelledby="titre-dossier">
  <div class="barre">
    <h1 class="titre-dossier" id="titre-dossier">
      <span class:titre-attente={ex.generation === 0}>{ex.generation === 0 ? '' : (ex.titre ?? session.serveur)}</span>
      {#if ex.racineCourante?.lectureSeule && !ex.recherche.active}
        <span class="pastille neutre"><Icone nom="cadenas" />Lecture seule</span>
      {/if}
    </h1>
    <div class="barre-outils">
      {#if ex.racine && !ex.recherche.active && ex.selection.size === 0}
        <button class="btn btn-s btn-fantome" disabled={!peutEcrireIci()} title="Nouveau dossier (Alt+N)" onclick={nouveauDossier}
          ><Icone nom="nouveau-dossier" /><span class="btn-texte">Nouveau dossier</span></button
        >
        <button class="btn btn-s btn-fantome" disabled={!peutEcrireIci()} title="Envoyer des fichiers ici" onclick={choisirEtEnvoyer}
          ><Icone nom="envoi" /><span class="btn-texte">Envoyer ici</span></button
        >
      {/if}
      {#if ex.selection.size > 0}
        <button class="btn btn-s btn-fantome seulement-mobile" aria-label="Tout désélectionner" onclick={() => ex.deselectionner()}
          ><Icone nom="croix" /></button
        >
        <span class="selection-compte" aria-live="polite">{compte(ex.selection.size, 'sélectionné')}</span>
        <button class="btn btn-s btn-fantome" title="Poser la sélection sur le comptoir (Alt+C)" onclick={() => poser(ex.cibles())}
          ><Icone nom="comptoir" /><span class="btn-texte">Poser</span></button
        >
        <button class="btn btn-s btn-fantome" title="Télécharger la sélection" onclick={() => telecharger(ex.cibles())}
          ><Icone nom="telecharger" /><span class="btn-texte">Télécharger</span></button
        >
        <button
          class="btn btn-s btn-fantome"
          title="Mettre à la corbeille (Suppr)"
          disabled={!peutSupprimer(ex.cibles())}
          onclick={() => mettreALaCorbeille(ex.cibles())}><Icone nom="corbeille" /><span class="btn-texte">Corbeille</span></button
        >
        <button class="btn btn-s btn-fantome seulement-mobile" aria-label="Plus d'actions" aria-haspopup="menu" onclick={menuSelection}
          ><Icone nom="points" /></button
        >
      {/if}
      <div class="bascule" role="group" aria-label="Affichage" data-v={ex.vue}>
        <span class="curseur" aria-hidden="true"></span>
        <button aria-pressed={ex.vue === 'liste'} aria-label="Vue liste" title="Vue liste (Alt+G)" onclick={() => ex.changerVue('liste')}
          ><Icone nom="liste" /></button
        >
        <button aria-pressed={ex.vue === 'grille'} aria-label="Vue grille" title="Vue grille (Alt+G)" onclick={() => ex.changerVue('grille')}
          ><Icone nom="grille" /></button
        >
      </div>
    </div>
  </div>

  <nav class="ariane" aria-label="Fil d'Ariane">
    <ol>
      {#each ariane as etape, k (`${etape.racine}:${etape.chemin}:${k}`)}
        <li>
          <button
            use:cibleDepot={etape.racine ? { racine: etape.racine, chemin: etape.chemin } : null}
            aria-current={k === ariane.length - 1 && !ex.recherche.active ? 'page' : undefined}
            onclick={() => (ex.recherche.active ? ex.fermerRecherche() : ex.ouvrir(etape.racine, etape.chemin))}>{etape.nom}</button
          >
        </li>
      {/each}
      {#if ex.recherche.active}
        <li><span class="ariane-recherche" aria-current="page">Recherche</span></li>
      {/if}
    </ol>
    {#if ex.recherche.active && ex.recherche.indexation}
      <span class="pastille neutre ariane-note"><Icone nom="horloge" />Indexation en cours, résultats partiels</span>
    {/if}
  </nav>

  {#if total > 0}
    <div class="entetes" aria-hidden="true">
      <span></span>
      <span></span>
      {#each [['nom', 'Nom', ''], ['modifie', 'Modifié', ''], ['taille', 'Taille', 'droite']] as [cle, libelle, classe] (cle)}
        <button
          class={classe}
          tabindex="-1"
          data-sens={ex.tri.cle === cle && !ex.recherche.active ? (ex.tri.sens > 0 ? 'ascending' : 'descending') : undefined}
          onclick={() => ex.trierPar(cle)}
          >{libelle}{#if ex.tri.cle === cle && !ex.recherche.active}<Icone nom="chevron-h" />{/if}</button
        >
      {/each}
      <span></span>
    </div>
  {/if}

  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="zone-liste"
    class:en-lasso={cadre !== null}
    bind:this={zone}
    use:lasso={optionsLasso}
    onscroll={() => (defilement = zone?.scrollTop ?? 0)}
    onclick={clicVide}
    aria-busy={ex.chargement}
  >
    {#if ex.erreur}
      <div class="vide">
        <svg class="vide-illu" viewBox="0 0 180 120" aria-hidden="true"
          ><ellipse class="creux" cx="90" cy="104" rx="64" ry="9" /><g class="flotte"
            ><path class="trait creux" d="M52 40a4 4 0 0 1 4-4h20l7 7h41a4 4 0 0 1 4 4v32a4 4 0 0 1-4 4H56a4 4 0 0 1-4-4z" /><path
              class="trait"
              d="M80 56l20 20M100 56l-20 20"
            /></g
          ></svg
        >
        <h2 class="vide-titre">Introuvable</h2>
        <p>{ex.erreur}</p>
        <div class="vide-actions"><button class="btn" onclick={() => ex.ouvrir(null, '/')}><Icone nom="maison" />Retour à l'accueil</button></div>
      </div>
    {:else if total === 0 && ex.chargement}
      <div class="squelettes" aria-hidden="true">
        {#each Array.from({ length: 8 }, (_, k) => k) as k (k)}
          <div class="squelette" style:--i={k}><span></span><span></span><span></span></div>
        {/each}
      </div>
    {:else if total === 0 && ex.recherche.active}
      <div class="vide">
        <svg class="vide-illu" viewBox="0 0 180 120" aria-hidden="true"
          ><ellipse class="creux" cx="90" cy="104" rx="64" ry="9" /><g class="flotte"
            ><circle class="trait" cx="82" cy="52" r="26" /><path class="trait" d="M101 71l22 22" /><path
              class="trait"
              d="M72 46c3-4 8-6 12-5"
            /></g
          ></svg
        >
        <h2 class="vide-titre">Rien ne correspond à « {ex.recherche.texte} »</h2>
        <p>La recherche ignore les accents et les majuscules. Essayez un mot plus court, ou le début d'un nom.</p>
        <div class="vide-actions"><button class="btn" onclick={() => ex.fermerRecherche()}><Icone nom="croix" />Effacer la recherche</button></div>
      </div>
    {:else if total === 0 && !ex.chargement}
      <div class="vide">
        <svg class="vide-illu" viewBox="0 0 180 120" aria-hidden="true"
          ><rect class="chaud" x="20" y="88" width="140" height="14" rx="7" /><g class="flotte"
            ><path class="trait creux" d="M52 40a4 4 0 0 1 4-4h20l7 7h41a4 4 0 0 1 4 4v32a4 4 0 0 1-4 4H56a4 4 0 0 1-4-4z" /></g
          ><circle class="accent" cx="146" cy="30" r="4" /><circle class="accent" cx="30" cy="52" r="3" opacity=".5" /></svg
        >
        {#if ex.racine}
          <h2 class="vide-titre">Ce dossier est vide</h2>
          {#if peutEcrireIci()}
            <p>Glissez des fichiers ou des dossiers depuis votre ordinateur, ou choisissez-les.</p>
            <div class="vide-actions">
              <button class="btn btn-accent" onclick={choisirEtEnvoyer}><Icone nom="envoi" />Envoyer des fichiers</button>
              <button class="btn" onclick={nouveauDossier}><Icone nom="nouveau-dossier" />Nouveau dossier</button>
              {#if comptoir.elements.length > 0}
                <button class="btn" onclick={() => ex.racine && deplacer(comptoir.elements, { racine: ex.racine, chemin: ex.chemin })}
                  ><Icone nom="comptoir" />Ranger le comptoir ici</button
                >
              {/if}
            </div>
          {:else}
            <p>Rien à afficher ici, et ce dossier est en lecture seule pour vous.</p>
          {/if}
        {:else}
          <h2 class="vide-titre">Aucun dossier ouvert</h2>
          <p>Votre compte n'a encore accès à aucun dossier du serveur. Un administrateur peut vous en ouvrir.</p>
        {/if}
      </div>
    {:else}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        class="liste"
        class:avec-selection={ex.selection.size > 0}
        bind:this={liste}
        role="listbox"
        tabindex="0"
        aria-multiselectable="true"
        aria-label="Contenu de {ex.titre ?? session.serveur}"
        aria-activedescendant={ex.focus >= debut && ex.focus < fin ? `el-${ex.focus}` : undefined}
        data-vue={ex.vue}
        onkeydown={touche}
        use:appuiLong={{ selecteur: '.el', rappel: appuiLigne }}
      >
        {#if avant > 0}<div class="espaceur" role="presentation" style:height="{avant - ecart}px"></div>{/if}
        {#each visibles as e, k (e.cle)}
          {@const i = debut + k}
          <!-- svelte-ignore a11y_interactive_supports_focus -->
          <div
            class="el"
            data-cle={e.cle}
            class:cascade={cascade && i < CASCADE}
            class:actif={i === ex.focus}
            class:sur-comptoir={comptoir.contient(e)}
            role="option"
            id="el-{i}"
            aria-selected={ex.selection.has(e.cle)}
            aria-setsize={total}
            aria-posinset={i + 1}
            aria-label={etiquette(e)}
            draggable={!tactile && !e.estRacine && ui.edition?.cle !== e.cle}
            use:cibleDepot={e.dossier ? { racine: e.racine, chemin: e.chemin } : null}
            style:--i={i}
            onclick={(ev) => clic(ev, i)}
            ondblclick={() => ouvrirElement(e)}
            oncontextmenu={(ev) => menuSouris(ev, i)}
            ondragstart={(ev) => debutGlisse(ev, i)}
            ondragend={finGlissement}
          >
            <span
              class="case"
              aria-hidden="true"
              onclick={(ev) => {
                ev.stopPropagation();
                ex.selectionner(i, { ctrl: true });
              }}><Icone nom="coche" /></span
            >
            <Vignette element={e} />
            <span class="nom">
              {#if ui.edition?.cle === e.cle}
                <ChampNom element={e} />
              {:else}
                <span class="nom-t">{e.nom}</span>
              {/if}
              {#if !e.dossier && brouillons.has(e.cle)}<span class="pastille-brouillon" title="Modifications non enregistrées, gardées en brouillon">brouillon</span>{/if}
              {#if e.sous}<span class="nom-sous">{e.sous}</span>{/if}
              {#if !e.estRacine}<span class="nom-meta" aria-hidden="true">{[date(e.modifie), texteTaille(e)].filter(Boolean).join(' · ')}</span>{/if}
            </span>
            <span class="col-date" title={e.modifie ? dateLongue(e.modifie) : undefined}>{date(e.modifie)}</span>
            <span class="col-taille">{texteTaille(e)}</span>
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <span class="col-actions" aria-hidden="true">
              {#if !e.estRacine}
                <span class="mini" data-act="comptoir" title="Poser sur le comptoir (Alt+C)" onclick={(ev) => mini(ev, i, 'comptoir')}
                  ><Icone nom="comptoir" /></span
                >
              {/if}
              {#if !e.dossier}
                <span class="mini" data-act="telecharger" title="Télécharger" onclick={(ev) => mini(ev, i, 'telecharger')}
                  ><Icone nom="telecharger" /></span
                >
              {/if}
              <span class="mini" data-act="menu" title="Plus d'actions" onclick={(ev) => mini(ev, i, 'menu')}><Icone nom="points" /></span>
            </span>
          </div>
        {/each}
        {#if apres > 0}<div class="espaceur" role="presentation" style:height="{apres - ecart}px"></div>{/if}
      </div>
    {/if}
    {#if cadre}
      <div
        class="lasso"
        aria-hidden="true"
        style:left="{cadre.gauche}px"
        style:top="{cadre.haut}px"
        style:width="{cadre.droite - cadre.gauche}px"
        style:height="{cadre.bas - cadre.haut}px"
      ></div>
    {/if}
  </div>
</section>
