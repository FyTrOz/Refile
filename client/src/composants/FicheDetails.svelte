<script>
  import { aMiniature } from '../../../src/commun/types.js';
  import { api, urlImageMedia, urlMiniature } from '../lib/api.js';
  import { capacites } from '../lib/capacites.svelte.js';
  import { dialogue } from '../lib/dialogue.js';
  import { annoncer, toastErreur, ui } from '../lib/etat.svelte.js';
  import { compte, date, dateLongue, taille } from '../lib/format.js';
  import { aApercu, copierChemin, ouvrirApercu } from '../lib/actions.svelte.js';
  import { adm, ouvrirAdmin } from '../lib/admin.svelte.js';
  import {
    ACTIONS,
    DROITS,
    STATUTS,
    TYPES_PARTAGE,
    canaux,
    chargerDetails,
    codec,
    definition,
    dureeLisible,
    horloge,
    langue,
    lieuDe,
    niveau,
    oublierDetails,
    typeLisible,
    viaTexte,
  } from '../lib/details.js';
  import Avatar from './Avatar.svelte';
  import BoutonCopier from './BoutonCopier.svelte';
  import DonnerAcces from './DonnerAcces.svelte';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';

  /** Fiche « Tous les détails » d'un fichier ou d'un dossier. */

  const cible = $derived(ui.details);
  const ouvert = $derived(cible !== null);

  /** @type {any} */
  let d = $state(null);
  /** @type {string | null} */
  let erreur = $state(null);
  /** Relecture après un accès donné ou retiré : l'affichage reste en place. */
  let version = $state(0);
  let vueVersion = 0;

  $effect(() => {
    const c = cible;
    const v = version;
    if (v === vueVersion) d = null;
    vueVersion = v;
    erreur = null;
    if (!c) return;
    const controleur = new AbortController();
    chargerDetails(c, { complet: true, signal: controleur.signal })
      .then((r) => (d = r))
      .catch((e) => {
        if (e.name !== 'AbortError') erreur = e.message;
      });
    return () => controleur.abort();
  });

  function fermer() {
    ui.details = null;
  }

  const el = $derived(d?.element ?? null);
  const media = $derived(d?.media ?? null);
  const cat = $derived(el ? el.categorie : null);
  const visuel = $derived.by(() => {
    if (!el || el.dossier) return null;
    if (cat === 'image' && aMiniature(el.nom)) return urlMiniature(el.racine.id, el.chemin, el.modifie, 640);
    if (cat === 'video' && capacites.medias && media?.video) return urlImageMedia(el.racine.id, el.chemin, el.modifie, { taille: 640 });
    return null;
  });

  /** Élément au format de l'explorateur (aperçu, vignette). */
  const element = $derived(el ? { racine: el.racine.id, chemin: el.chemin, nom: el.nom, dossier: el.dossier, taille: el.taille, modifie: el.modifie, cle: `${el.racine.id}:${el.chemin}` } : null);

  function gererDroits() {
    if (!el) return;
    const chemin = el.dossier ? el.chemin : el.chemin.slice(0, el.chemin.lastIndexOf('/')) || '/';
    adm.droitsCible = { racine: el.racine.id, chemin };
    fermer();
    ouvrirAdmin('droits');
  }

  /** Retire une règle posée sur l'élément même (les héritées se gèrent sur leur dossier). @param {any} r */
  async function retirerRegle(r) {
    try {
      await api(`/admin/droits/${r.id}`, { methode: 'DELETE' });
      annoncer(`Règle de ${r.sujet.nom} retirée`);
      oublierDetails();
      version += 1;
    } catch (e) {
      toastErreur(e);
    }
  }

  /** @param {any} h */
  function complement(h) {
    if (h.action === 'renommage' && h.detail?.ancien) return `ancien nom : ${h.detail.ancien.slice(h.detail.ancien.lastIndexOf('/') + 1)}`;
    if (h.action === 'droits' && h.detail) return h.detail.retire ? 'règle retirée' : niveau(h.detail);
    if (h.action === 'consultation' && h.detail?.converti) return 'lecture convertie';
    if ((h.action === 'telechargement' || h.action === 'envoi') && h.detail?.taille) return taille(h.detail.taille);
    return '';
  }
</script>

<dialog class="fiche-details" aria-labelledby="fiche-details-titre" use:dialogue={{ ouvert, fermer }}>
  {#if cible}
    <div class="carte-dlg fd-boite">
      <div class="dlg-tete">
        <Vignette element={{ ...cible, racine: cible.racine }} miniature={false} />
        <div class="fd-titre">
          <h2 id="fiche-details-titre">{cible.nom}</h2>
          <p>{lieuDe(cible.racine, cible.chemin, { parent: true })}</p>
        </div>
        <!-- svelte-ignore a11y_autofocus -->
        <button class="btn-icone" aria-label="Fermer (Échap)" onclick={fermer} autofocus><Icone nom="croix" /></button>
      </div>

      <div class="fd-corps">
        {#if erreur}
          <p class="message-erreur"><Icone nom="alerte" />{erreur}</p>
        {:else if !d || !el}
          <div class="pd-squelette" aria-label="Chargement des détails"><i></i><i></i><i></i><i></i></div>
        {:else}
          <div class="fd-grille">
            <section class="fd-bloc" aria-labelledby="fd-general">
              {#if visuel}
                <div class="pd-visuel" class:sombre={cat === 'video'}>
                  <img src={visuel} alt="" decoding="async" />
                  {#if element && aApercu(element) && cat === 'video'}
                    <button class="pd-lire" aria-label="Lire" onclick={() => element && (fermer(), ouvrirApercu(element))}><Icone nom="lecture" /></button>
                  {/if}
                  {#if media?.duree}<span class="pd-duree">{horloge(media.duree)}</span>{/if}
                </div>
              {/if}
              <h3 id="fd-general">Général</h3>
              <dl class="pd-faits">
                <dt>Emplacement</dt>
                <dd class="fd-chemin">
                  <span>{lieuDe(el.racine.id, el.chemin)}</span>
                  <button class="btn-icone btn-s" aria-label="Copier le chemin" title="Copier le chemin" onclick={() => copierChemin({ racine: el.racine.id, chemin: el.chemin })}
                    ><Icone nom="copier" classe="ico-s" /></button
                  >
                </dd>
                <dt>Type</dt>
                <dd>{typeLisible(el.nom, el.dossier, el.categorie)}{#if el.type && !el.type.startsWith('text/')}&nbsp;<small>({el.type})</small>{/if}{#if el.lien}&nbsp;(lien symbolique){/if}</dd>
                {#if el.dossier && d.contenu}
                  <dt>Contenu</dt>
                  <dd>
                    {#if d.contenu.enfants !== null}{compte(d.contenu.enfants, 'élément')} au premier niveau{/if}
                    {#if d.contenu.fichiers !== null}<br />{compte(d.contenu.fichiers, 'fichier')} et {compte(d.contenu.dossiers ?? 0, 'dossier')} en tout{/if}
                  </dd>
                  {#if d.contenu.taille !== null}<dt>Taille</dt><dd>{taille(d.contenu.taille)} <small>({d.contenu.taille.toLocaleString('fr-FR')} octets)</small></dd>{/if}
                  {#if d.contenu.indexe}<dt>Compté le</dt><dd>{dateLongue(d.contenu.indexe)}</dd>{/if}
                {:else if !el.dossier}
                  <dt>Taille</dt>
                  <dd>{taille(el.taille)} <small>({(el.taille ?? 0).toLocaleString('fr-FR')} octets)</small></dd>
                {/if}
                <dt>Modifié</dt>
                <dd>{dateLongue(el.modifie)}</dd>
                {#if el.cree}<dt>Créé</dt><dd>{dateLongue(el.cree)}</dd>{/if}
                <dt>Racine</dt>
                <dd>{el.racine.nom}{#if el.racine.lectureSeule}&nbsp;· lecture seule{/if}</dd>
              </dl>
            </section>

            {#if media}
              <section class="fd-bloc" aria-labelledby="fd-media">
                <h3 id="fd-media">{media.type === 'image' ? 'Image' : media.type === 'audio' ? 'Son' : 'Vidéo'}</h3>
                <dl class="pd-faits">
                  {#if media.type === 'image'}
                    <dt>Dimensions</dt><dd>{media.largeur} × {media.hauteur} px{#if media.largeur && media.hauteur}&nbsp;· {((media.largeur * media.hauteur) / 1e6).toFixed(1).replace('.', ',')} Mpx{/if}</dd>
                    {#if media.format}<dt>Format</dt><dd>{media.format.toUpperCase()}{#if media.transparence}&nbsp;· transparence{/if}</dd>{/if}
                    {#if media.espace}<dt>Couleurs</dt><dd>{media.espace}</dd>{/if}
                    {#if media.pages > 1}<dt>Images</dt><dd>{media.pages}</dd>{/if}
                  {:else}
                    {#if media.duree}<dt>Durée</dt><dd>{dureeLisible(media.duree)} <small>({horloge(media.duree)})</small></dd>{/if}
                    {#if media.titre}<dt>Titre</dt><dd>{media.titre}</dd>{/if}
                    <dt>Conteneur</dt><dd>{media.conteneur.split(',')[0].toUpperCase()}</dd>
                    {#if media.debit}<dt>Débit</dt><dd>{(media.debit / 1e6).toFixed(1).replace('.', ',')} Mbit/s</dd>{/if}
                    {#if media.video}
                      <dt>Image</dt>
                      <dd>
                        {definition(media.video.largeur, media.video.hauteur)}<br />
                        {codec(media.video.codec)}{#if media.video.profil}&nbsp;({media.video.profil}){/if}{#if media.video.ips}&nbsp;· {String(media.video.ips).replace('.', ',')} i/s{/if}{#if media.video.hdr}&nbsp;· HDR{/if}
                      </dd>
                    {/if}
                    {#if media.pistes.length}
                      <dt>Pistes son</dt>
                      <dd class="pd-pistes">
                        {#each media.pistes as p (p.index)}
                          <span>
                            {p.titre ?? langue(p.langue) ?? `Piste ${p.index + 1}`} · {codec(p.codec)}{#if p.canaux}&nbsp;{canaux(p.canaux)}{/if}
                            {#if p.defaut}<span class="pastille-mini neutre">par défaut</span>{/if}
                            {#if !p.directe}<span class="pastille-mini">converti</span>{/if}
                          </span>
                        {/each}
                      </dd>
                    {/if}
                    {#if media.sousTitres.length}
                      <dt>Sous-titres</dt>
                      <dd class="pd-pistes">
                        {#each media.sousTitres as s, i (i)}<span>{s.titre ?? langue(s.langue) ?? `Piste ${i + 1}`} · {codec(s.codec)}</span>{/each}
                      </dd>
                    {/if}
                    <dt>Lecture</dt>
                    <dd>{media.direct ? 'Directe dans le navigateur' : 'Convertie à la volée par le serveur'}</dd>
                  {/if}
                </dl>
              </section>
            {/if}

            <section class="fd-bloc" aria-labelledby="fd-droits">
              <h3 id="fd-droits">Droits</h3>
              <p class="fd-sous">Les vôtres</p>
              <ul class="pd-droits">
                {#each DROITS as [cle, nom, ico] (cle)}
                  <li class:oui={d.droits[cle]}><Icone nom={d.droits[cle] ? ico : 'croix'} classe="ico-s" />{nom}</li>
                {/each}
              </ul>
              <p class="pd-note">
                {#if d.admin}Administrateur : tous les droits{#if el.racine.lectureSeule}, sauf écrire et supprimer (racine en lecture seule){/if}.
                {:else if d.droits.traverse}Visible parce qu'il mène à un dossier partagé avec vous.
                {:else if d.droits.herite === el.chemin}Règle posée sur cet élément.
                {:else if d.droits.herite}Hérités de <b>{lieuDe(el.racine.id, d.droits.herite)}</b>.
                {/if}
              </p>

              {#if d.acces}
                <p class="fd-sous">Qui y a accès ({d.acces.length})</p>
                <div class="tableau-defile">
                  <table class="fd-table">
                    <thead>
                      <tr><th scope="col">Compte</th>{#each DROITS as [cle, nom] (cle)}<th scope="col" class="c">{nom}</th>{/each}<th scope="col">Origine</th></tr>
                    </thead>
                    <tbody>
                      {#each d.acces as a (a.compte.id)}
                        <tr>
                          <th scope="row"><span class="fd-compte"><Avatar nom={a.compte.nom} classe="avatar-s" />{a.compte.nom}</span></th>
                          {#each DROITS as [cle, nom] (cle)}
                            <td class="c">{#if a[cle]}<Icone nom="coche" classe="ico-s" /><span class="vh">{nom}</span>{:else}<span class="fd-non" aria-label="non">·</span>{/if}</td>
                          {/each}
                          <td class="fd-origine">
                            {#if a.compte.role === 'admin'}administrateur{:else if a.herite === el.chemin}cet élément{:else if a.herite}{lieuDe(el.racine.id, a.herite)}{/if}
                          </td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
                {#if d.regles?.length}
                  <p class="fd-sous">Règles qui s'appliquent ({d.regles.length})</p>
                  <ul class="pd-gens">
                    {#each d.regles as r (r.id)}
                      <li>
                        <Avatar nom={r.sujet.nom} type={r.sujet.type} classe="avatar-s" />
                        <span class="pd-qui">{r.sujet.nom}<small>{r.herite ? `héritée de ${lieuDe(el.racine.id, r.chemin)}` : 'posée ici'}</small></span>
                        <span class="pd-quoi">{niveau(r)}</span>
                        {#if !r.herite}
                          <button type="button" class="btn btn-s btn-fantome" aria-label="Retirer la règle de {r.sujet.nom}" onclick={() => retirerRegle(r)}>Retirer</button>
                        {/if}
                      </li>
                    {/each}
                  </ul>
                {/if}
                <button class="btn btn-s btn-fantome" onclick={gererDroits}><Icone nom="cle" classe="ico-s" />Modifier dans l'administration</button>
              {/if}
              <DonnerAcces {d} maj={() => (version += 1)} {fermer} />
            </section>

            <section class="fd-bloc" aria-labelledby="fd-consult">
              <h3 id="fd-consult">Consultations</h3>
              {#if d.totaux}
                <p class="pd-note">
                  {#if d.totaux.fois === 0}Personne ne l'a encore ouvert.
                  {:else}Ouvert {compte(d.totaux.fois, 'fois', 'fois')} par {compte(d.totaux.personnes, 'personne')}, la dernière {date(d.totaux.dernier)}.{/if}
                  {#if d.totaux.moi}<br />Vous : {dateLongue(d.totaux.moi)}.{/if}
                </p>
              {/if}
              {#if d.publiques?.fois > 0}
                <p class="pd-note"><Icone nom="lien" classe="ico-s" />{compte(d.publiques.fois, 'visite')} par lien public, la dernière {date(d.publiques.dernier)}.</p>
              {/if}
              {#if d.consultations?.length}
                <ul class="pd-gens">
                  {#each d.consultations as c (c.compte.id)}
                    <li>
                      <Avatar nom={c.compte.nom} classe="avatar-s" />
                      <span class="pd-qui">{c.compte.nom}{#if c.chemin}<small>{c.chemin.slice(c.chemin.lastIndexOf('/') + 1)}</small>{/if}</span>
                      <span class="pd-quoi" title={dateLongue(c.dernier)}>{date(c.dernier)} · {c.fois}×{#if c.telechargements}&nbsp;dont {c.telechargements} téléch.{/if}</span>
                    </li>
                  {/each}
                </ul>
              {:else if !d.admin}
                <p class="pd-note">Le détail par personne est réservé à l'administration.</p>
              {/if}
            </section>

            <section class="fd-bloc fd-large" aria-labelledby="fd-partages">
              <h3 id="fd-partages">Partages {#if d.partagesTotal}<small>{d.partagesTotal}</small>{/if}</h3>
              {#if d.partages.length === 0}
                <p class="pd-note">{d.admin ? 'Aucun' : 'Vous n’avez créé aucun'} lien, transfert ou File-moi qui donne accès à cet élément.</p>
              {:else}
                <ul class="pd-partages">
                  {#each d.partages as p (p.id)}
                    <li class:inactif={p.statut !== 'actif'}>
                      <span class="histo-ico"><Icone nom={TYPES_PARTAGE[p.type]?.[1] ?? 'lien'} /></span>
                      <span class="pd-qui">
                        {p.titre || TYPES_PARTAGE[p.type]?.[0]}
                        <small>
                          {TYPES_PARTAGE[p.type]?.[0]}{#if d.admin}&nbsp;de {p.auteur.nom}{/if} · {dateLongue(p.cree)}
                          {#if p.via}· {viaTexte(p.via, el.chemin)}{/if}
                          {#if p.expire && p.statut === 'actif'}· expire {date(p.expire)}{/if}
                          {#if p.protege}· protégé{/if}
                        </small>
                      </span>
                      <span class="pd-quoi">
                        {#if p.type === 'demande'}{compte(p.depots ?? 0, 'dépôt')}{:else}{compte(p.vues, 'vue')} · {p.telechargements}{p.max ? `/${p.max}` : ''} téléch.{/if}
                        <span class="pastille-mini" class:neutre={p.statut !== 'actif'}>{STATUTS[p.statut] ?? p.statut}</span>
                      </span>
                      {#if p.url}<BoutonCopier texte={p.url} classe="btn btn-s" />{/if}
                    </li>
                  {/each}
                </ul>
              {/if}
            </section>

            {#if d.historique}
              <section class="fd-bloc fd-large" aria-labelledby="fd-histo">
                <h3 id="fd-histo">Historique {#if !d.admin}<small>vos actions</small>{/if}</h3>
                {#if d.historique.length === 0}
                  <p class="pd-note">Rien à signaler pour l'instant.</p>
                {:else}
                  <ol class="fd-histo">
                    {#each d.historique as h (h.id)}
                      {@const [verbe, ico] = ACTIONS[h.action] ?? [h.action, 'info']}
                      <li>
                        <span class="fd-histo-ico"><Icone nom={ico} classe="ico-s" /></span>
                        <span class="pd-qui">
                          <b>{h.compte?.nom ?? 'Quelqu’un'}</b> {verbe}{#if h.chemin}&nbsp;<em>{h.chemin.slice(h.chemin.lastIndexOf('/') + 1)}</em>{/if}
                          {#if complement(h)}<small>{complement(h)}</small>{/if}
                        </span>
                        <time class="pd-quoi" datetime={new Date(h.quand).toISOString()} title={dateLongue(h.quand)}>{date(h.quand)}</time>
                      </li>
                    {/each}
                  </ol>
                {/if}
              </section>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {/if}
</dialog>
