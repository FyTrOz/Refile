<script>
  import { onDestroy, onMount, tick, untrack } from 'svelte';

  import { telecharger } from '../lib/actions.svelte.js';
  import { toast, toastErreur } from '../lib/etat.svelte.js';
  import { cleDe, ex } from '../lib/explorateur.svelte.js';
  import { date, taille } from '../lib/format.js';
  import { fusionner, lignesTouchees } from '../lib/fusion.js';
  import { rendreMarkdown } from '../lib/markdown.js';
  import {
    brouillons,
    ed,
    enregistrerTexte,
    erreurJson,
    estJson,
    estMarkdown,
    garderBrouillon,
    lireTexte,
    nomLangage,
    oublierBrouillon,
  } from '../lib/edition.svelte.js';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';

  /**
   * Contenu d'un fichier texte : consulter (lecture seule, coloré, replis,
   * Markdown rendu) et modifier (Ctrl+S, brouillon gardé, JSON vérifié,
   * conflit si le fichier change entre-temps). Le conteneur (panneau ou
   * feuille) passe `demandeFermeture` à vrai quand on ferme avec des
   * modifications : une barre propose alors d'enregistrer ou de garder un brouillon.
   * @type {{ fichier: any, sale?: boolean, demandeFermeture?: boolean, surFermer: () => void }}
   */
  let { fichier, sale = $bindable(false), demandeFermeture = $bindable(false), surFermer } = $props();

  // Le conteneur recrée l'éditeur pour chaque fichier ({#key}) : valeurs du départ.
  const depart = untrack(() => fichier);
  const cle = cleDe(depart.racine, depart.chemin);
  const json = estJson(depart.nom);
  const markdown = estMarkdown(depart.nom);
  /** @type {'consulter' | 'modifier'} */
  const ouvrirEn = untrack(() => ed.demande) ?? 'consulter';
  ed.demande = null;

  /** Réponse de GET /texte. @type {any} */
  let doc = $state(null);
  /** @type {string | null} */
  let erreur = $state(null);
  let mode = $state(/** @type {'consulter' | 'modifier'} */ ('consulter'));
  let vueMd = $state(/** @type {'rendu' | 'source'} */ ('rendu'));
  let htmlMd = $state('');
  let ligne = $state(1);
  let colonne = $state(1);
  let lignes = $state(0);
  let enregistrement = $state(false);
  let brouillonRepris = $state(false);
  let reuni = $state(false);
  /** Erreur JSON qui bloque l'enregistrement. @type {{ message: string, ligne: number, colonne: number } | null} */
  let erreurJ = $state(null);
  /** Version enregistrée entre-temps (409). @type {{ version: string, contenu: string, par: { nom: string, quand: number } | null, chevauchements: number, brouillon?: boolean } | null} */
  let conflit = $state(null);
  let comparaison = $state(false);
  let suivre = $state(false);
  let touchees = $state(0);

  /** Version ouverte (empreinte) et son texte : base de l'enregistrement et de la fusion. */
  let version = '';
  let base = '';
  /** @type {Awaited<ReturnType<typeof import('../lib/editeur-cm.js').creerEditeur>> | null} */
  let editeur = null;
  /** @type {Awaited<ReturnType<typeof import('../lib/editeur-cm.js').creerComparaison>> | null} */
  let comp = null;
  /** @type {HTMLElement | undefined} */
  let boiteCm = $state();
  /** @type {HTMLElement | undefined} */
  let boiteComp = $state();
  const controleur = new AbortController();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteurBrouillon;
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let minuteurSuivre;
  let detruit = false;

  const modifiable = $derived(Boolean(doc?.modifiable));
  const enModif = $derived(mode === 'modifier');
  const voirRendu = $derived(markdown && !enModif && vueMd === 'rendu' && !comparaison);

  onMount(() => {
    charger();
  });

  onDestroy(() => {
    detruit = true;
    controleur.abort();
    clearInterval(minuteurSuivre);
    clearTimeout(minuteurBrouillon);
    if (editeur?.estModifie()) garderBrouillon(cle, { texte: editeur.texte(), version, base });
    editeur?.detruire();
    comp?.detruire();
  });

  async function charger() {
    try {
      // Court délai : une sélection au clavier qui défile ne lance pas une lecture par fichier.
      await new Promise((r) => setTimeout(r, 120));
      if (detruit) return;
      const d = await lireTexte(fichier.racine, fichier.chemin, { signal: controleur.signal });
      if (detruit) return;
      doc = d;
      if (d.sorte === 'binaire') return;
      version = d.version ?? '';
      base = d.contenu;
      await tick();
      if (!boiteCm || detruit) return;
      const { creerEditeur } = await import('../lib/editeur-cm.js');
      if (detruit) return;
      editeur = await creerEditeur(boiteCm, {
        texte: d.contenu,
        nom: fichier.nom,
        modifiable: false,
        retour: markdown || /\.(txt|nfo)$/i.test(fichier.nom),
        surChangement,
        surCurseur: (l, c) => {
          ligne = l;
          colonne = c;
        },
        surEnregistrer: () => enregistrer(),
        surEchap,
      });
      if (detruit) {
        editeur.detruire();
        return;
      }
      lignes = editeur.lignes();
      if (d.sorte === 'extrait' && d.partie === 'fin') editeur.finDuTexte();
      reprendreBrouillon();
      if (mode === 'consulter' && ouvrirEn === 'modifier' && modifiable) passerEn('modifier');
      if (markdown) rendre();
    } catch (e) {
      if (/** @type {Error} */ (e).name !== 'AbortError') erreur = /** @type {Error} */ (e).message;
    }
  }

  /** Un brouillon de ce fichier : repris, ou comparé si le fichier a changé depuis. */
  function reprendreBrouillon() {
    const b = brouillons.get(cle);
    if (!b || !editeur || !modifiable) return;
    if (b.texte === doc.contenu) {
      oublierBrouillon(cle);
      return;
    }
    if (b.version === version) {
      editeur.remplacer(b.texte);
      if (b.base !== null) base = b.base;
      brouillonRepris = true;
    } else {
      const ancienne = b.base ?? doc.contenu;
      editeur.remplacer(b.texte);
      conflit = {
        version: doc.version,
        contenu: doc.contenu,
        par: null,
        chevauchements: fusionner(ancienne, b.texte, doc.contenu).chevauchements,
        brouillon: true,
      };
      base = ancienne;
    }
    passerEn('modifier');
  }

  /** @param {boolean} modifie */
  function surChangement(modifie) {
    sale = modifie;
    if (editeur) lignes = editeur.lignes();
    if (erreurJ && editeur && !erreurJson(editeur.texte())) erreurJ = null;
    clearTimeout(minuteurBrouillon);
    minuteurBrouillon = setTimeout(() => {
      if (!editeur || detruit) return;
      if (editeur.estModifie()) {
        garderBrouillon(cle, { texte: editeur.texte(), version, base });
        touchees = lignesTouchees(base, editeur.texte());
      } else {
        oublierBrouillon(cle);
        touchees = 0;
      }
    }, 500);
  }

  function surEchap() {
    if (comparaison) {
      fermerComparaison();
      return true;
    }
    if (mode === 'modifier') {
      passerEn('consulter');
      return true;
    }
    return false;
  }

  /** @param {'consulter' | 'modifier'} m */
  function passerEn(m) {
    if (!editeur || (m === 'modifier' && !modifiable)) return;
    mode = m;
    editeur.modifiable(m === 'modifier');
    if (m === 'modifier') tick().then(() => editeur?.focus());
    else if (markdown) rendre();
  }

  async function rendre() {
    if (!editeur) return;
    const texte = editeur.texte();
    const html = await rendreMarkdown(texte);
    if (!detruit) htmlMd = html;
  }

  /** @param {{ forcer?: boolean }} [options] */
  async function enregistrer({ forcer = false } = {}) {
    if (!editeur || enregistrement || !modifiable || conflit) return;
    const texte = editeur.texte();
    if (json && !forcer) {
      const e = erreurJson(texte);
      if (e) {
        erreurJ = e;
        return;
      }
    }
    erreurJ = null;
    let contenu = doc.finLigne === 'crlf' ? texte.replace(/\n/g, '\r\n') : texte;
    if (doc.bom) contenu = `\uFEFF${contenu}`;
    enregistrement = true;
    try {
      const r = await enregistrerTexte(fichier.racine, fichier.chemin, contenu, version);
      version = r.version;
      base = texte;
      editeur.marquerEnregistre();
      oublierBrouillon(cle);
      clearTimeout(minuteurBrouillon);
      brouillonRepris = false;
      reuni = false;
      touchees = 0;
      doc.taille = r.taille;
      doc.modifie = r.modifie;
      const el = ex.elements.find((x) => x.cle === fichier.cle);
      if (el) {
        el.taille = r.taille;
        el.modifie = r.modifie;
      }
      toast(`${fichier.nom} enregistré`, { ico: 'coche' });
      if (demandeFermeture) surFermer();
    } catch (e) {
      const err = /** @type {any} */ (e);
      if (err.statut === 409 && err.donnees?.conflit) {
        const d = err.donnees;
        conflit = { ...d, chevauchements: fusionner(base, texte, d.contenu).chevauchements };
        demandeFermeture = false;
      } else {
        toastErreur(err);
      }
    } finally {
      enregistrement = false;
    }
  }

  // --- Conflit ---------------------------------------------------------------

  /** La version du disque devient la référence ; `texte` (s'il est donné) reste à enregistrer. @param {string | null} texte */
  function adopterSienne(texte) {
    if (!editeur || !conflit) return;
    const sienne = conflit;
    editeur.remplacer(sienne.contenu, { reference: true });
    if (texte !== null && texte !== sienne.contenu) editeur.remplacer(texte);
    version = sienne.version;
    base = sienne.contenu;
    conflit = null;
  }

  function reunir() {
    if (!editeur || !conflit) return;
    const r = fusionner(base, editeur.texte(), conflit.contenu);
    if (r.chevauchements > 0) return;
    adopterSienne(r.texte);
    reuni = true;
  }

  async function comparer() {
    if (!editeur || !conflit) return;
    comparaison = true;
    ed.grand = true;
    await tick();
    if (!boiteComp) return;
    const { creerComparaison } = await import('../lib/editeur-cm.js');
    comp = await creerComparaison(boiteComp, { gauche: conflit.contenu, droite: editeur.texte(), nom: fichier.nom });
  }

  function fermerComparaison() {
    comp?.detruire();
    comp = null;
    comparaison = false;
  }

  function garderComparaison() {
    if (!comp) return;
    const texte = comp.texte();
    fermerComparaison();
    adopterSienne(texte);
    reuni = true;
  }

  function reprendreSienne() {
    adopterSienne(null);
    oublierBrouillon(cle);
    brouillonRepris = false;
    toast('Version enregistrée reprise', { sous: 'Vos modifications sont abandonnées.', ico: 'regenerer' });
  }

  async function ecraser() {
    if (!conflit) return;
    const mienne = editeur?.texte() ?? '';
    adopterSienne(mienne);
    await enregistrer();
  }

  // --- Autres actions ----------------------------------------------------------

  function remettreEnForme() {
    if (!editeur) return;
    const e = erreurJson(editeur.texte());
    if (e) {
      erreurJ = e;
      return;
    }
    import('../lib/editeur-cm.js').then(({ indentationDe }) => {
      if (!editeur) return;
      const texte = editeur.texte();
      const fin = texte.endsWith('\n') ? '\n' : '';
      editeur.remplacer(JSON.stringify(JSON.parse(texte), null, indentationDe(texte)) + fin);
    });
  }

  async function copier() {
    if (!editeur) return;
    try {
      await navigator.clipboard.writeText(editeur.texte());
      toast('Contenu copié', { sous: `${lignes} ligne${lignes > 1 ? 's' : ''} dans le presse-papiers`, ico: 'copier' });
    } catch {
      toast('Copie impossible', { sous: 'Le navigateur refuse l’accès au presse-papiers.', ico: 'alerte' });
    }
  }

  function abandonner() {
    // `base` est le texte de la version ouverte (celle du disque).
    if (editeur) editeur.remplacer(base, { reference: true });
    oublierBrouillon(cle);
    sale = false;
    brouillonRepris = false;
  }

  /** Barre de fermeture : choix. @param {'enregistrer' | 'brouillon' | 'abandonner' | 'continuer'} choix */
  function choisirFermeture(choix) {
    if (choix === 'continuer') {
      demandeFermeture = false;
      editeur?.focus();
    } else if (choix === 'enregistrer') {
      enregistrer();
    } else if (choix === 'brouillon') {
      if (editeur?.estModifie()) garderBrouillon(cle, { texte: editeur.texte(), version, base });
      toast('Brouillon gardé', { sous: `${fichier.nom} : vos modifications restent 7 jours dans ce navigateur.`, ico: 'crayon' });
      surFermer();
    } else {
      abandonner();
      surFermer();
    }
  }

  /** Fichier trop gros : début, fin, suivre la fin. @param {'debut' | 'fin'} partie */
  async function chargerPartie(partie) {
    if (!editeur) return;
    try {
      const d = await lireTexte(fichier.racine, fichier.chemin, { partie, signal: controleur.signal });
      if (detruit || !editeur) return;
      const avait = editeur.texte();
      doc = { ...doc, ...d };
      if (avait !== d.contenu) editeur.remplacer(d.contenu, { reference: true });
      lignes = editeur.lignes();
      if (partie === 'fin') editeur.finDuTexte();
    } catch (e) {
      if (/** @type {Error} */ (e).name !== 'AbortError') toastErreur(e);
    }
  }

  function voirDebut() {
    suivre = false;
    clearInterval(minuteurSuivre);
    chargerPartie('debut');
  }

  function basculerSuivre() {
    suivre = !suivre;
    clearInterval(minuteurSuivre);
    if (suivre) {
      chargerPartie('fin');
      minuteurSuivre = setInterval(() => chargerPartie('fin'), 3000);
    }
  }

  /** Touches du panneau : E pour modifier, et les lettres ne partent pas vers la liste. @param {KeyboardEvent} e */
  function touche(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      enregistrer();
      return;
    }
    // L'éditeur est dans une racine fantôme : vue de la fenêtre, la touche vient
    // d'un simple div, pas d'un champ. Rien ne doit partir vers les raccourcis
    // de la liste (lettres, Retour arrière), sauf Échap en consultation (fermer).
    const dansEditeur = e.composedPath().some((n) => n instanceof HTMLElement && n.classList.contains('cm-editor'));
    if (dansEditeur) {
      if (!(e.key === 'Escape' && mode === 'consulter') && !(mod && e.key.toLowerCase() === 'k')) e.stopPropagation();
      if (mode === 'modifier' || e.key.length !== 1 || mod || e.altKey) return;
    } else {
      if (mod || e.altKey || e.key.length !== 1) return;
      const cible = /** @type {HTMLElement} */ (e.target);
      if (cible.closest('input, textarea')) return;
      e.stopPropagation();
    }
    if (mode === 'consulter' && modifiable && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      passerEn('modifier');
    } else if (markdown && mode === 'consulter' && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      basculerVueMd(vueMd === 'rendu' ? 'source' : 'rendu');
    }
  }

  /** @param {'rendu' | 'source'} v */
  function basculerVueMd(v) {
    vueMd = v;
    if (v === 'rendu') rendre();
  }

  const finLigneTexte = $derived(doc?.finLigne === 'crlf' ? 'CRLF' : null);
  const parTexte = $derived(conflit?.par ? `${conflit.par.nom} a enregistré ce fichier à ${new Date(conflit.par.quand).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : null);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="et" class:et-modif={enModif} onkeydown={touche}>
  <div class="et-tete">
    <Vignette element={fichier} miniature={false} />
    <div class="t">
      <b title={fichier.nom}>{fichier.nom}</b>
      <small>
        {#if doc}{taille(doc.taille)} · modifié {date(doc.modifie)}{:else}{taille(fichier.taille)}{/if}
      </small>
    </div>
  </div>

  {#if doc && doc.sorte !== 'binaire'}
    <div class="et-outils" role="toolbar" aria-label="Outils du fichier">
      {#if !comparaison}
        <div class="et-seg" role="group" aria-label="Mode">
          <button type="button" aria-pressed={!enModif} onclick={() => passerEn('consulter')}><Icone nom="oeil" classe="ico-s" />Consulter</button>
          <button
            type="button"
            aria-pressed={enModif}
            aria-disabled={!modifiable}
            title={modifiable ? 'Modifier (E)' : doc.raison}
            onclick={() => passerEn('modifier')}><Icone nom={modifiable ? 'crayon' : 'cadenas'} classe="ico-s" />Modifier</button
          >
        </div>
      {:else}
        <span class="et-outil-texte"><Icone nom="comparer" classe="ico-s" />Sa version et la vôtre</span>
      {/if}

      {#if !comparaison}
        {#if markdown && !enModif}
          <div class="et-seg" role="group" aria-label="Affichage du Markdown">
            <button type="button" aria-pressed={vueMd === 'rendu'} onclick={() => basculerVueMd('rendu')}>Rendu</button>
            <button type="button" aria-pressed={vueMd === 'source'} onclick={() => basculerVueMd('source')}>Source</button>
          </div>
        {/if}
        {#if json && !enModif && doc.sorte === 'texte'}
          <button class="et-lien" type="button" onclick={() => editeur?.toutReplier()}>Tout replier</button>
          <button class="et-lien" type="button" onclick={() => editeur?.toutDeplier()}>Tout déplier</button>
        {/if}
        {#if enModif}
          <span class="et-sep"></span>
          <button class="btn-icone btn-s" type="button" title="Annuler (Ctrl+Z)" aria-label="Annuler" onclick={() => editeur?.annuler()}><Icone nom="annuler" /></button>
          <button class="btn-icone btn-s" type="button" title="Rétablir (Ctrl+Y)" aria-label="Rétablir" onclick={() => editeur?.retablir()}><Icone nom="retablir" /></button>
          <button class="btn-icone btn-s" type="button" title="Rechercher (Ctrl+F)" aria-label="Rechercher" onclick={() => editeur?.chercher()}><Icone nom="recherche" /></button>
          {#if json}
            <button class="btn-icone btn-s" type="button" title="Remettre en forme" aria-label="Remettre en forme" onclick={remettreEnForme}><Icone nom="indenter" /></button>
          {/if}
        {/if}
        {#if doc.sorte === 'extrait'}
          <div class="et-seg" role="group" aria-label="Partie affichée">
            <button type="button" aria-pressed={doc.partie === 'debut'} onclick={voirDebut}>Début</button>
            <button type="button" aria-pressed={doc.partie === 'fin'} onclick={() => chargerPartie('fin')}>Fin</button>
          </div>
          <button class="btn btn-s" type="button" aria-pressed={suivre} onclick={basculerSuivre}><Icone nom="direct" classe="ico-s" />Suivre</button>
        {/if}
      {/if}

      <span class="et-esp"></span>
      {#if !enModif && !sale && !comparaison}
        <button class="btn-icone btn-s" type="button" title="Copier le contenu" aria-label="Copier le contenu" onclick={copier}><Icone nom="copier" /></button>
        <button class="btn-icone btn-s" type="button" title="Télécharger" aria-label="Télécharger" onclick={() => telecharger([fichier])}><Icone nom="telecharger" /></button>
      {/if}
      {#if !modifiable && doc.sorte === 'texte'}
        <span class="et-etat lecture"><Icone nom="cadenas" classe="ico-s" />Lecture seule</span>
      {:else if modifiable && (enModif || sale)}
        <span class="et-etat" class:modifie={sale}>{sale ? (touchees > 0 ? `Modifié · ${touchees} ligne${touchees > 1 ? 's' : ''}` : 'Modifié') : 'Aucune modification'}</span>
        {#if comparaison}
          <button class="btn btn-s btn-accent" type="button" onclick={garderComparaison}><Icone nom="coche" classe="ico-s" />Garder ce résultat</button>
        {:else}
          <button
            class="btn btn-s btn-accent"
            type="button"
            disabled={!sale || enregistrement || conflit !== null}
            title={erreurJ ? 'Corrigez l’erreur pour enregistrer' : 'Enregistrer (Ctrl+S)'}
            onclick={() => enregistrer()}><Icone nom="disquette" classe="ico-s" />{enregistrement ? 'Enregistrement…' : 'Enregistrer'}</button
          >
        {/if}
      {/if}
    </div>
  {/if}

  <div class="et-corps">
    {#if erreur}
      <p class="message-erreur et-message"><Icone nom="alerte" />{erreur}</p>
    {:else if !doc}
      <div class="squelettes-texte et-message" aria-label="Chargement"><i></i><i></i><i></i><i></i></div>
    {:else if doc.sorte === 'binaire'}
      <div class="et-binaire">
        <Vignette element={fichier} miniature={false} />
        <h3>Pas un fichier texte</h3>
        <p>L'ouvrir comme du texte puis l'enregistrer le rendrait illisible : Refile ne le propose pas.</p>
        <span class="et-octets-titre">Premiers octets</span>
        <div class="et-octets" aria-label="Premiers octets du fichier">
          <span>{doc.octets.hex}</span>
          <span class="asc">{doc.octets.ascii}</span>
        </div>
        <button class="btn btn-accent" type="button" onclick={() => telecharger([fichier])}><Icone nom="telecharger" />Télécharger ({taille(doc.taille)})</button>
      </div>
    {:else}
      {#if doc.sorte === 'extrait'}
        <div class="et-bandeau info"><Icone nom="info" /><div class="t"><b>{taille(doc.taille)} : {doc.partie === 'fin' ? 'la fin' : 'le début'} du fichier, en lecture seule</b>{doc.raison} Téléchargez-le pour tout lire.</div></div>
      {:else if !modifiable && !conflit}
        <div class="et-bandeau neutre"><Icone nom="cadenas" /><div class="t"><b>Vous pouvez lire ce fichier, pas le modifier</b>{doc.raison}</div></div>
      {/if}

      {#if conflit}
        <div class="et-bandeau avert">
          <Icone nom="alerte" />
          <div class="t">
            <b>
              {#if conflit.brouillon}Ce fichier a changé depuis votre brouillon
              {:else if parTexte}{parTexte} pendant que vous le modifiiez
              {:else}Ce fichier a changé sur le serveur pendant que vous le modifiiez{/if}
            </b>
            {conflit.chevauchements === 0
              ? 'Vos changements ne touchent pas les mêmes lignes que les siens : ils peuvent être réunis.'
              : 'Vos changements et les siens touchent les mêmes lignes : comparez-les avant de choisir.'}
          </div>
          <div class="actions">
            {#if conflit.chevauchements === 0}
              <button class="btn btn-s btn-accent" type="button" onclick={reunir}><Icone nom="fusion" classe="ico-s" />Réunir les deux</button>
            {/if}
            {#if !comparaison}
              <button class="btn btn-s" type="button" onclick={comparer}><Icone nom="comparer" classe="ico-s" />Comparer</button>
            {/if}
            <button class="btn btn-s" type="button" onclick={reprendreSienne}>Reprendre la sienne</button>
            <button class="btn btn-s btn-danger" type="button" onclick={ecraser}>Écraser avec la mienne</button>
          </div>
        </div>
      {:else if reuni}
        <div class="et-bandeau info"><Icone nom="fusion" /><div class="t"><b>Versions réunies, pas encore enregistrées</b>Relisez puis enregistrez.</div></div>
      {:else if brouillonRepris}
        <div class="et-bandeau info">
          <Icone nom="crayon" />
          <div class="t"><b>Brouillon repris</b>Vos modifications non enregistrées de ce fichier.</div>
          <div class="actions"><button class="btn btn-s" type="button" onclick={abandonner}>Abandonner le brouillon</button></div>
        </div>
      {/if}

      {#if comparaison}
        <div class="et-comparaison" bind:this={boiteComp}>
          <div class="et-comp-tetes"><span>Version enregistrée</span><span>Votre version</span></div>
        </div>
      {/if}
      <div class="et-cm" class:cache={voirRendu || comparaison} bind:this={boiteCm}></div>
      {#if voirRendu}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="et-md" tabindex="0">
          <!-- eslint-disable-next-line svelte/no-at-html-tags -- HTML nettoyé par DOMPurify. -->
          <article class="md">{@html htmlMd}</article>
        </div>
      {/if}

      {#if erreurJ}
        <div class="et-bandeau erreur bas">
          <Icone nom="alerte" />
          <div class="t"><b>JSON invalide, enregistrement bloqué</b>Ligne {erreurJ.ligne}, colonne {erreurJ.colonne} : {erreurJ.message}</div>
          <div class="actions">
            <button class="btn btn-s" type="button" onclick={() => erreurJ && editeur?.allerA(erreurJ.ligne, erreurJ.colonne)}>Aller à la ligne</button>
            <button class="et-lien" type="button" onclick={() => enregistrer({ forcer: true })}>Enregistrer quand même</button>
          </div>
        </div>
      {/if}

      {#if demandeFermeture}
        <div class="et-bandeau avert bas" role="alertdialog" aria-label="Modifications non enregistrées">
          <Icone nom="crayon" />
          <div class="t"><b>Modifications non enregistrées</b>{fichier.nom}</div>
          <div class="actions">
            <button class="btn btn-s btn-accent" type="button" onclick={() => choisirFermeture('enregistrer')}>Enregistrer</button>
            <button class="btn btn-s" type="button" onclick={() => choisirFermeture('brouillon')}>Garder en brouillon</button>
            <button class="btn btn-s btn-danger" type="button" onclick={() => choisirFermeture('abandonner')}>Abandonner</button>
            <button class="btn btn-s btn-fantome" type="button" onclick={() => choisirFermeture('continuer')}>Continuer</button>
          </div>
        </div>
      {/if}
    {/if}
  </div>

  {#if doc && doc.sorte !== 'binaire'}
    <footer class="et-pied">
      {#if enModif}<span>Ligne {ligne}, colonne {colonne}</span>{/if}
      <span>{nomLangage(fichier.nom)}</span>
      {#if lignes}<span>{lignes} ligne{lignes > 1 ? 's' : ''}</span>{/if}
      {#if doc.sorte === 'texte'}<span>{doc.encodage === 'utf-8' ? 'UTF-8' : 'Windows-1252'}{#if doc.bom}&nbsp;BOM{/if}</span>{/if}
      {#if finLigneTexte}<span>{finLigneTexte}</span>{/if}
      <span class="et-esp"></span>
      {#if enModif}
        <span class="et-aide"><kbd>Ctrl S</kbd> enregistrer · <kbd>Échap</kbd> consulter</span>
      {:else if modifiable}
        <span class="et-aide"><kbd>E</kbd> modifier{#if markdown}&nbsp;· <kbd>M</kbd> rendu ou source{/if}</span>
      {/if}
    </footer>
  {/if}
</div>
