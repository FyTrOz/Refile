<script>
  import { aMiniature, categorie } from '../../../src/commun/types.js';
  import { urlImageMedia, urlMiniature } from '../lib/api.js';
  import { capacites } from '../lib/capacites.svelte.js';
  import { comptoir } from '../lib/comptoir.svelte.js';
  import { compte, date, dateLongue, taille } from '../lib/format.js';
  import { ex } from '../lib/explorateur.svelte.js';
  import { aApercu, ouvrirApercu, ouvrirElement, poser, retrouver, telecharger } from '../lib/actions.svelte.js';
  import { ouvrirRefiler, peutRefiler } from '../lib/partages.svelte.js';
  import { ouvrirAdmin, adm } from '../lib/admin.svelte.js';
  import {
    DROITS,
    STATUTS,
    TYPES_PARTAGE,
    chargerDetails,
    codec,
    definition,
    dureeLisible,
    horloge,
    lieuDe,
    niveau,
    nomPiste,
    ouvrirDetails,
    typeLisible,
    viaTexte,
  } from '../lib/details.js';
  import { ed, estTexte, garderLargeur, LARGEUR_MIN, panneauLarge } from '../lib/edition.svelte.js';
  import Avatar from './Avatar.svelte';
  import EditeurTexte from './EditeurTexte.svelte';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';

  /**
   * Panneau de la sélection, à la place de « Refilé récemment » :
   * un élément en détail, ou le résumé de plusieurs.
   */

  const choisis = $derived(ex.elements.filter((e) => ex.selection.has(e.cle)));
  const el = $derived(choisis.length === 1 ? choisis[0] : null);
  const cat = $derived(el ? (el.dossier ? 'dossier' : categorie(el.nom)) : null);

  /** @type {any} */
  let d = $state(null);
  /** @type {string | null} */
  let erreur = $state(null);

  // Détails de l'élément choisi, après un court délai (sélection au clavier).
  $effect(() => {
    const e = el;
    d = null;
    erreur = null;
    if (!e || e.estRacine) return;
    const controleur = new AbortController();
    const minuteur = setTimeout(() => {
      chargerDetails(e, { signal: controleur.signal })
        .then((r) => {
          d = r;
        })
        .catch((err) => {
          if (err.name !== 'AbortError') erreur = err.message;
        });
    }, 140);
    return () => {
      clearTimeout(minuteur);
      controleur.abort();
    };
  });

  const media = $derived(d?.media ?? null);
  const video = $derived(cat === 'video' && capacites.medias);
  const visuel = $derived.by(() => {
    if (!el || el.dossier) return null;
    if (cat === 'image' && aMiniature(el.nom)) return urlMiniature(el.racine, el.chemin, el.modifie, 640);
    if (video) return urlImageMedia(el.racine, el.chemin, el.modifie, { taille: 640 });
    return null;
  });
  let visuelEchec = $state(false);
  $effect(() => {
    void visuel;
    visuelEchec = false;
  });

  /** Quatre images prises au fil du film. */
  const bande = $derived(video && media?.duree > 20 && media?.video ? [0.2, 0.4, 0.6, 0.8].map((f) => Math.round(media.duree * f)) : []);

  const partager = $derived(peutRefiler() && Boolean(d?.droits?.partager));

  /** Résumé de plusieurs éléments. */
  const resume = $derived.by(() => {
    const fichiers = choisis.filter((e) => !e.dossier);
    /** @type {Record<string, number>} */
    const parType = {};
    for (const f of fichiers) {
      const c = categorie(f.nom);
      parType[c] = (parType[c] ?? 0) + 1;
    }
    return {
      fichiers: fichiers.length,
      dossiers: choisis.length - fichiers.length,
      taille: fichiers.reduce((s, f) => s + (f.taille ?? 0), 0),
      types: Object.entries(parType).sort((a, b) => b[1] - a[1]),
    };
  });
  const NOMS_TYPES = /** @type {Record<string, [string, string]>} */ ({
    image: ['image', 'images'], video: ['vidéo', 'vidéos'], audio: ['son', 'sons'], pdf: ['PDF', 'PDF'], texte: ['texte', 'textes'],
    code: ['fichier de code', 'fichiers de code'], markdown: ['note', 'notes'], archive: ['archive', 'archives'], document: ['document', 'documents'],
    tableur: ['tableur', 'tableurs'], presentation: ['présentation', 'présentations'], autre: ['autre', 'autres'],
  });

  /** @param {any} e */
  const lot = (e) => [{ racine: e.racine, chemin: e.chemin, nom: e.nom, dossier: e.dossier, taille: e.taille, modifie: e.modifie }];

  function gererDroits() {
    if (!el || !d) return;
    const chemin = el.dossier ? el.chemin : el.chemin.slice(0, el.chemin.lastIndexOf('/')) || '/';
    adm.droitsCible = { racine: el.racine, chemin };
    ouvrirAdmin('droits');
  }

  const typeEl = $derived(el ? typeLisible(el.nom, el.dossier, /** @type {string} */ (cat)) : '');

  /** Fichier texte : le panneau s'ouvre sur son contenu (onglet « Contenu »), les détails à côté. */
  const texteEl = $derived(Boolean(el && !el.estRacine && estTexte(el)));
  // Panneau caché sous 1241 px : ne rien charger (ni noter de consultation) pour rien.
  const contenu = $derived(texteEl && ed.onglet === 'contenu' && panneauLarge.current);
  let sale = $state(false);
  let demandeFermeture = $state(false);
  $effect(() => {
    void el?.cle;
    sale = false;
    demandeFermeture = false;
  });

  function fermer() {
    if (contenu && sale) demandeFermeture = true;
    else ex.deselectionner();
  }

  /** Poignée : tirer le bord gauche élargit le panneau. @param {PointerEvent} ev */
  function tirer(ev) {
    if (ev.button !== 0) return;
    ev.preventDefault();
    const poignee = /** @type {HTMLElement} */ (ev.currentTarget);
    poignee.setPointerCapture(ev.pointerId);
    ed.grand = false;
    const depart = ev.clientX;
    const largeurDepart = ed.largeur;
    /** @param {PointerEvent} e */
    const bouger = (e) => {
      const max = Math.max(LARGEUR_MIN, window.innerWidth - 560);
      ed.largeur = Math.round(Math.min(max, Math.max(LARGEUR_MIN, largeurDepart + depart - e.clientX)));
    };
    const finir = () => {
      poignee.removeEventListener('pointermove', bouger);
      garderLargeur(ed.largeur);
    };
    poignee.addEventListener('pointermove', bouger);
    poignee.addEventListener('pointerup', finir, { once: true });
    poignee.addEventListener('pointercancel', finir, { once: true });
  }
</script>

<aside class="panneau-details" class:pd-texte={contenu} aria-labelledby={contenu ? undefined : 'titre-details'} aria-label={contenu && el ? el.nom : undefined}>
  {#if contenu}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="pd-poignee" title="Glisser pour élargir le panneau" onpointerdown={tirer}></div>
  {/if}
  <div class="pd-tete">
    {#if texteEl}
      <div class="pd-onglets" role="tablist" aria-label="Panneau">
        <button type="button" role="tab" aria-selected={ed.onglet === 'contenu'} onclick={() => (ed.onglet = 'contenu')}><Icone nom="texte" classe="ico-s" />Contenu</button>
        <button type="button" role="tab" aria-selected={ed.onglet === 'details'} onclick={() => (ed.onglet = 'details')}><Icone nom="info" classe="ico-s" />Détails</button>
      </div>
    {:else}
      <p class="pd-sur">{choisis.length > 1 ? 'Sélection' : 'Détails'}</p>
    {/if}
    <span class="pd-boutons">
      {#if contenu}
        <button class="btn-icone btn-s" aria-label={ed.grand ? 'Réduire le panneau' : 'Ouvrir en grand'} title={ed.grand ? 'Réduire le panneau' : 'Ouvrir en grand'} aria-pressed={ed.grand} onclick={() => (ed.grand = !ed.grand)}
          ><Icone nom={ed.grand ? 'reduire' : 'agrandir'} /></button
        >
      {/if}
      <button class="btn-icone btn-s" aria-label="Fermer le panneau (Échap)" title="Fermer (Échap)" onclick={fermer}><Icone nom="croix" /></button>
    </span>
  </div>

  {#if el}
    {#key el.cle}
      {#if contenu}
        <EditeurTexte fichier={el} bind:sale bind:demandeFermeture surFermer={() => ex.deselectionner()} />
      {:else}
      <div class="pd-contenu">
        <div class="pd-visuel" class:sombre={video || cat === 'audio'} class:dossier={el.dossier}>
          {#if visuel && !visuelEchec}
            <img src={visuel} alt="" decoding="async" onerror={() => (visuelEchec = true)} />
          {:else}
            <Vignette element={el} miniature={false} />
          {/if}
          {#if (cat === 'video' || cat === 'audio') && aApercu(el)}
            <button class="pd-lire" aria-label="Lire {el.nom}" onclick={() => ouvrirApercu(el)}><Icone nom="lecture" /></button>
          {/if}
          {#if media?.duree}<span class="pd-duree">{horloge(media.duree)}</span>{/if}
        </div>

        <h2 id="titre-details" class="pd-nom">{el.nom}</h2>
        {#if ex.recherche.active}
          <button class="pd-lieu lien" onclick={() => retrouver(el)}><Icone nom="dossier" classe="ico-s" />{lieuDe(el.racine, el.chemin, { parent: true })}</button>
        {:else}
          <p class="pd-lieu"><Icone nom="dossier" classe="ico-s" />{lieuDe(el.racine, el.chemin, { parent: true })}</p>
        {/if}

        <dl class="pd-faits">
          <dt>Type</dt>
          <dd>{typeEl}</dd>
          {#if el.dossier}
            <dt>Contenu</dt>
            <dd>
              {#if d?.contenu?.fichiers !== null && d?.contenu?.fichiers !== undefined}
                {compte(d.contenu.fichiers, 'fichier')}{#if d.contenu.dossiers}, {compte(d.contenu.dossiers, 'dossier')}{/if}
              {:else if d?.contenu?.enfants !== null && d?.contenu?.enfants !== undefined}
                {compte(d.contenu.enfants, 'élément')}
              {:else if el.enfants !== null && el.enfants !== undefined}
                {compte(el.enfants, 'élément')}
              {:else}<span class="pd-attente"></span>{/if}
            </dd>
            {#if d?.contenu?.taille}<dt>Taille</dt><dd>{taille(d.contenu.taille)}</dd>{/if}
          {:else}
            <dt>Taille</dt>
            <dd>{taille(el.taille)}</dd>
          {/if}
          {#if el.modifie}<dt>Modifié</dt><dd title={dateLongue(el.modifie)}>{date(el.modifie)}</dd>{/if}
          {#if d?.element?.cree}<dt>Créé</dt><dd title={dateLongue(d.element.cree)}>{date(d.element.cree)}</dd>{/if}
          {#if media?.type === 'image' && media.largeur}
            <dt>Dimensions</dt>
            <dd>{media.largeur} × {media.hauteur} px</dd>
          {/if}
          {#if media?.video}
            <dt>Image</dt>
            <dd>{definition(media.video.largeur, media.video.hauteur)} · {codec(media.video.codec)}{#if media.video.hdr}&nbsp;· HDR{/if}</dd>
          {/if}
          {#if media?.duree && cat === 'audio'}<dt>Durée</dt><dd>{dureeLisible(media.duree)}</dd>{/if}
          {#if media?.pistes?.length}
            <dt>Son</dt>
            <dd class="pd-pistes">
              {#each media.pistes.slice(0, 3) as p (p.index)}
                <span>{nomPiste(p)}{#if !p.directe}&nbsp;<span class="pastille-mini">converti</span>{/if}</span>
              {/each}
              {#if media.pistes.length > 3}<span class="pd-plus">+{media.pistes.length - 3} autres</span>{/if}
            </dd>
          {/if}
          {#if media?.sousTitres?.length}<dt>Sous-titres</dt><dd>{compte(media.sousTitres.length, 'piste')}</dd>{/if}
        </dl>

        {#if bande.length}
          <div class="pd-bande" aria-label="Images du film">
            {#each bande as t (t)}
              <button onclick={() => ouvrirApercu(el, { debut: t })} aria-label="Lire à partir de {horloge(t)}" title="Lire à partir de {horloge(t)}">
                <img src={urlImageMedia(el.racine, el.chemin, el.modifie, { t, taille: 256 })} alt="" loading="lazy" decoding="async" />
                <span>{horloge(t)}</span>
              </button>
            {/each}
          </div>
        {/if}

        {#if erreur}
          <p class="message-erreur"><Icone nom="alerte" />{erreur}</p>
        {:else if !d}
          <div class="pd-squelette" aria-label="Chargement des détails"><i></i><i></i><i></i></div>
        {:else}
          <section class="pd-section" aria-labelledby="pd-droits">
            <h3 id="pd-droits">Vos droits</h3>
            <ul class="pd-droits">
              {#each DROITS as [cle, nom, ico] (cle)}
                <li class:oui={d.droits[cle]}><Icone nom={d.droits[cle] ? ico : 'croix'} classe="ico-s" />{nom}</li>
              {/each}
            </ul>
            <p class="pd-note">
              {#if d.admin}Administrateur : tous les droits{#if d.element.racine.lectureSeule}, sauf écrire et supprimer (racine en lecture seule){/if}.
              {:else if d.droits.traverse}Vous voyez ce dossier parce qu'il mène à un dossier partagé avec vous.
              {:else if d.droits.herite === el.chemin}Règle posée sur cet élément.
              {:else if d.droits.herite}Hérités de <b>{lieuDe(el.racine, d.droits.herite)}</b>.
              {/if}
            </p>
            {#if (d.admin || partager) && !el.estRacine}
              <button class="btn btn-s btn-fantome pd-lien" onclick={() => ouvrirDetails(el)}><Icone nom="utilisateur" classe="ico-s" />Donner accès</button>
            {/if}
          </section>

          {#if d.acces}
            <section class="pd-section" aria-labelledby="pd-acces">
              <h3 id="pd-acces">Qui y a accès <small>{d.acces.length}</small></h3>
              <ul class="pd-gens">
                {#each d.acces.slice(0, 5) as a (a.compte.id)}
                  <li>
                    <Avatar nom={a.compte.nom} classe="avatar-s" />
                    <span class="pd-qui">{a.compte.nom}</span>
                    <span class="pd-quoi">{a.compte.role === 'admin' ? 'admin' : niveau(a)}</span>
                  </li>
                {/each}
              </ul>
              {#if d.acces.length > 5}<p class="pd-note">et {compte(d.acces.length - 5, 'autre compte', 'autres comptes')}.</p>{/if}
              <button class="btn btn-s btn-fantome pd-lien" onclick={gererDroits}><Icone nom="cle" classe="ico-s" />Gérer les droits</button>
            </section>
          {/if}

          <section class="pd-section" aria-labelledby="pd-vu">
            <h3 id="pd-vu">Vu récemment</h3>
            {#if d.consultations}
              {#if d.consultations.length === 0}
                <p class="pd-note">Personne ne l'a encore ouvert.</p>
              {:else}
                <ul class="pd-gens">
                  {#each d.consultations as c (c.compte.id)}
                    <li>
                      <Avatar nom={c.compte.nom} classe="avatar-s" />
                      <span class="pd-qui">{c.compte.nom}{#if c.chemin}<small title={c.chemin}>{c.chemin.slice(c.chemin.lastIndexOf('/') + 1)}</small>{/if}</span>
                      <span class="pd-quoi" title={dateLongue(c.dernier)}
                        >{date(c.dernier)}{#if c.fois > 1}&nbsp;· {c.fois}×{/if}{#if c.telechargements > 0}&nbsp;<Icone nom="telecharger" classe="ico-s" />{/if}</span
                      >
                    </li>
                  {/each}
                </ul>
              {/if}
            {:else if d.totaux}
              {#if d.totaux.fois === 0}
                <p class="pd-note">Personne ne l'a encore ouvert.</p>
              {:else}
                <p class="pd-note">
                  Ouvert {compte(d.totaux.fois, 'fois', 'fois')} par {compte(d.totaux.personnes, 'personne')}, la dernière {date(d.totaux.dernier)}.
                  {#if d.totaux.moi}<br />Vous : {date(d.totaux.moi)}.{/if}
                </p>
              {/if}
            {/if}
            {#if d.publiques?.fois > 0}
              <p class="pd-note"><Icone nom="lien" classe="ico-s" />{compte(d.publiques.fois, 'visite')} par lien public, la dernière {date(d.publiques.dernier)}.</p>
            {/if}
          </section>

          {#if d.partages.length > 0 || partager}
            <section class="pd-section" aria-labelledby="pd-partages">
              <h3 id="pd-partages">Partages {#if d.partagesTotal}<small>{d.partagesTotal}</small>{/if}</h3>
              {#if d.partages.length === 0}
                <p class="pd-note">Aucun lien ni transfert ne donne accès à cet élément.</p>
              {:else}
                <ul class="pd-partages">
                  {#each d.partages.slice(0, 3) as p (p.id)}
                    <li class:inactif={p.statut !== 'actif'}>
                      <span class="histo-ico"><Icone nom={TYPES_PARTAGE[p.type]?.[1] ?? 'lien'} /></span>
                      <span class="pd-qui">
                        {p.titre || TYPES_PARTAGE[p.type]?.[0]}
                        <small>
                          {#if d.admin}{p.auteur.nom} · {/if}{date(p.cree)}
                          {#if p.via}· {viaTexte(p.via, el.chemin)}{/if}
                        </small>
                      </span>
                      <span class="pd-quoi">{p.statut === 'actif' ? `${p.vues} vue${p.vues > 1 ? 's' : ''}` : STATUTS[p.statut]}</span>
                    </li>
                  {/each}
                </ul>
              {/if}
            </section>
          {/if}
        {/if}

        <div class="pd-actions">
          {#if el.dossier}
            <button class="btn btn-accent btn-s" onclick={() => ouvrirElement(el)}><Icone nom="dossier" classe="ico-s" />Ouvrir</button>
          {:else if aApercu(el)}
            <button class="btn btn-accent btn-s" onclick={() => ouvrirApercu(el)}
              ><Icone nom={cat === 'video' || cat === 'audio' ? 'lecture' : 'oeil'} classe="ico-s" />{cat === 'video' || cat === 'audio' ? 'Lire' : 'Aperçu'}</button
            >
          {/if}
          {#if !el.estRacine}
            <button class="btn btn-s" aria-pressed={comptoir.contient(el)} onclick={(ev) => poser([el], { depuis: ev.currentTarget })}><Icone nom="comptoir" classe="ico-s" />Poser</button>
          {/if}
          {#if partager && !el.estRacine}
            <button class="btn btn-s" onclick={() => ouvrirRefiler('lien', { lot: lot(el) })}><Icone nom="lien" classe="ico-s" />Lien</button>
          {/if}
          <button class="btn-icone btn-s" aria-label={el.dossier ? 'Télécharger en zip' : 'Télécharger'} title={el.dossier ? 'Télécharger en zip' : 'Télécharger'} onclick={() => telecharger([el])}
            ><Icone nom={el.dossier ? 'archive' : 'telecharger'} /></button
          >
        </div>
        <button class="btn pd-tout" onclick={() => ouvrirDetails(el)}><Icone nom="info" classe="ico-s" />Tous les détails<kbd>Alt I</kbd></button>
      </div>
      {/if}
    {/key}
  {:else}
    <div class="pd-contenu">
      <div class="pd-mosaique" class:une={choisis.length === 1}>
        {#each choisis.slice(0, 8) as e (e.cle)}<Vignette element={e} />{/each}
        {#if choisis.length > 8}<span class="pd-reste">+{choisis.length - 8}</span>{/if}
      </div>
      <h2 id="titre-details" class="pd-nom">{compte(choisis.length, 'élément')}</h2>
      <p class="pd-lieu">
        {[resume.fichiers ? compte(resume.fichiers, 'fichier') : '', resume.dossiers ? compte(resume.dossiers, 'dossier') : ''].filter(Boolean).join(', ')}
        {#if resume.taille}&nbsp;· {taille(resume.taille)}{#if resume.dossiers}&nbsp;sans les dossiers{/if}{/if}
      </p>
      {#if resume.types.length > 0}
        <ul class="pd-types">
          {#each resume.types as [type, n] (type)}<li>{compte(n, NOMS_TYPES[type]?.[0] ?? type, NOMS_TYPES[type]?.[1] ?? type)}</li>{/each}
        </ul>
      {/if}
      <div class="pd-actions">
        <button class="btn btn-accent btn-s" onclick={(ev) => poser(choisis, { depuis: ev.currentTarget })}><Icone nom="comptoir" classe="ico-s" />Tout poser</button>
        {#if peutRefiler() && !choisis.some((e) => e.estRacine)}
          <button class="btn btn-s" onclick={() => ouvrirRefiler('lien', { lot: choisis.flatMap(lot) })}><Icone nom="lien" classe="ico-s" />Lien</button>
        {/if}
        <button class="btn btn-s" onclick={() => telecharger(choisis)}><Icone nom="archive" classe="ico-s" />Zip</button>
      </div>
      <button class="btn pd-tout" onclick={() => ex.deselectionner()}><Icone nom="croix" classe="ico-s" />Tout désélectionner<kbd>Échap</kbd></button>
    </div>
  {/if}
</aside>
