<script>
  import { onMount } from 'svelte';

  import { aMiniature, categorie, extension, typeEnLigne } from '../../../src/commun/types.js';
  import { api } from '../lib/api.js';
  import { toast } from '../lib/etat.svelte.js';
  import { compte, date, taille } from '../lib/format.js';
  import Avatar from '../composants/Avatar.svelte';
  import Icone from '../composants/Icone.svelte';
  import Vignette from '../composants/Vignette.svelte';
  import PubApercu from './PubApercu.svelte';

  /**
   * Lien ou transfert vu par le destinataire : le comptoir de l'expéditeur
   * avec les fichiers posés dessus, puis la liste à télécharger.
   * @type {{ partage: any, base: string, echouer: (statut: number, message: string) => void }}
   */
  let { partage, base, echouer } = $props();

  /**
   * @typedef {{ cle: string, nom: string, dossier: boolean, taille: number | null, modifie?: number, absent?: boolean,
   *   url?: string, mini?: string, zip?: string, ouvrir?: () => void }} Objet
   */

  const enc = encodeURIComponent;
  const racineApi = $derived(`/api${base}`);
  /** Dossier d'un lien ouvert dans la liste. @type {{ n: number, chemin: string, nom: string, elements: Objet[] } | null} */
  let nav = $state(null);
  let telechargements = $state(0);

  /** @param {string} chemin @param {string} nom */
  const joindre = (chemin, nom) => (chemin === '/' ? `/${nom}` : `${chemin}/${nom}`);

  /** Objets du premier niveau. */
  const objets = $derived.by(() => {
    if (partage.type === 'transfert') {
      return partage.fichiers.map((/** @type {any} */ f) => ({
        cle: `f${f.id}`,
        nom: f.nom.split('/').at(-1),
        dossier: false,
        taille: f.taille,
        modifie: f.modifie,
        url: `${racineApi}/fichier?f=${f.id}`,
        mini: `${racineApi}/miniature?f=${f.id}&taille=256`,
      }));
    }
    return partage.elements.map((/** @type {any} */ e) => {
      if (e.absent) return { cle: `e${e.n}`, nom: e.nom, dossier: false, taille: null, absent: true };
      if (e.dossier) {
        return { cle: `e${e.n}`, nom: e.nom, dossier: true, taille: null, zip: `${racineApi}/zip?e=${e.n}`, ouvrir: () => ouvrirDossier(e.n, '/', e.nom) };
      }
      return {
        cle: `e${e.n}`,
        nom: e.nom,
        dossier: false,
        taille: e.taille,
        modifie: e.modifie,
        url: `${racineApi}/fichier?e=${e.n}`,
        mini: `${racineApi}/miniature?e=${e.n}&taille=256`,
      };
    });
  });

  const presents = $derived(objets.filter((/** @type {Objet} */ o) => !o.absent));
  const total = $derived(presents.reduce((/** @type {number} */ s, /** @type {Objet} */ o) => s + (o.taille ?? 0), 0));
  const avecDossiers = $derived(presents.some((/** @type {Objet} */ o) => o.dossier));
  const seul = $derived(presents.length === 1 && !presents[0].dossier ? presents[0] : null);
  const liste = $derived(nav ? nav.elements : objets);
  const prenom = $derived(String(partage.auteur).split(/\s+/)[0]);
  const POSITIONS = [
    [4, -5, 10],
    [26, 4, 18],
    [48, -2, 26],
    [14, 7, 40],
  ];

  onMount(() => {
    telechargements = partage.telechargements;
    // Un seul dossier partagé : on l'ouvre directement.
    if (partage.type === 'lien' && partage.elements.length === 1 && partage.elements[0].dossier) {
      ouvrirDossier(partage.elements[0].n, '/', partage.elements[0].nom);
    }
  });

  /** @param {number} n @param {string} chemin @param {string} nom */
  async function ouvrirDossier(n, chemin, nom) {
    try {
      const r = await api(`${base}/liste?e=${n}&chemin=${enc(chemin)}`);
      nav = {
        n,
        chemin: r.chemin,
        nom,
        elements: r.elements.map((/** @type {any} */ x) => {
          const sous = joindre(r.chemin, x.nom);
          const q = `e=${n}&chemin=${enc(sous)}`;
          return x.dossier
            ? { cle: sous, nom: x.nom, dossier: true, taille: null, zip: `${racineApi}/zip?${q}`, ouvrir: () => ouvrirDossier(n, sous, x.nom) }
            : { cle: sous, nom: x.nom, dossier: false, taille: x.taille, modifie: x.modifie, url: `${racineApi}/fichier?${q}`, mini: `${racineApi}/miniature?${q}&taille=256` };
        }),
      };
    } catch (e) {
      const x = /** @type {import('../lib/api.js').ErreurApi} */ (e);
      if (x.statut === 410 || x.statut === 401) echouer(x.statut, x.message);
      else toast(x.message, { ico: 'alerte' });
    }
  }

  function remonter() {
    if (!nav) return;
    if (nav.chemin === '/') {
      nav = null;
      return;
    }
    const parent = nav.chemin.slice(0, nav.chemin.lastIndexOf('/')) || '/';
    const e = partage.elements.find((/** @type {any} */ x) => x.n === nav?.n);
    ouvrirDossier(nav.n, parent, parent === '/' ? e?.nom ?? '' : parent.split('/').at(-1) ?? '');
  }

  /** Le téléchargement compte (une fois, côté serveur) : le compteur suit. */
  function compter() {
    telechargements += 1;
    if (partage.max && telechargements >= partage.max) {
      toast('Dernier téléchargement autorisé', { ico: 'info', sous: 'Le lien se ferme maintenant.' });
    }
  }

  /** @param {Objet} o */
  const apercu = (o) => partage.apercu && !o.dossier && o.url && typeEnLigne(o.nom) !== null;
  /** Image, vidéo ou son : aperçu dans la page (le texte s'ouvre dans un onglet). @param {Objet} o */
  const dansLaPage = (o) => ['image', 'video', 'audio'].includes(categorie(o.nom));
  /** @type {Objet | null} */
  let enApercu = $state(null);
  /** @param {Objet} o */
  const vignette = (o) => ({ racine: '', chemin: '', nom: o.nom, dossier: o.dossier, modifie: o.modifie });
  /** @param {number} ms */
  const jour = (ms) => new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
</script>

<section class="dest-scene" aria-labelledby="dest-titre">
  <div class="dest-intro">
    <div class="dest-de">
      <Avatar nom={partage.auteur} />
      <div><b>{partage.auteur}</b>vous refile {compte(presents.length, partage.type === 'transfert' ? 'fichier' : 'élément')}</div>
    </div>
    <h1 id="dest-titre">{partage.titre}<span class="doux">.</span></h1>
    {#if partage.message}
      <blockquote class="dest-mot">{partage.message}<cite>{prenom}, {date(partage.cree)}</cite></blockquote>
    {/if}
    <div class="dest-faits">
      <span><Icone nom="archive" /><strong>{total > 0 || !avecDossiers ? `${taille(total)}${avecDossiers ? ' + dossiers' : ''}` : compte(presents.length, 'dossier')}</strong></span>
      <span><Icone nom="horloge" />{#if partage.expire}Disponible jusqu'au&nbsp;<strong>{jour(partage.expire)}</strong>{:else}Sans date d'expiration{/if}</span>
      <span><Icone nom="telecharger" />{compte(telechargements, 'téléchargement')}{partage.max ? ` sur ${partage.max}` : ''}</span>
    </div>
    <div class="dest-cta">
      {#if seul}
        <a class="btn btn-accent btn-l btn-dl" href="{seul.url}&telecharger=1" download onclick={compter}><Icone nom="telecharger" /><span>Télécharger</span></a>
      {:else if presents.length > 0}
        <a class="btn btn-accent btn-l btn-dl" href="{racineApi}/zip" download onclick={compter}><Icone nom="telecharger" /><span>Tout télécharger (.zip)</span></a>
      {/if}
      {#if presents.length > 1}
        <a class="btn btn-l" href="#dest-fichiers"><Icone nom="liste" /><span>Voir les fichiers</span></a>
      {/if}
    </div>
  </div>
  <div class="dest-comptoir" aria-hidden="true">
    <div class="plan"></div>
    <div class="dest-pile">
      {#each presents.slice(0, 4) as o, i (o.cle)}
        <div class="dest-carte-f" style:left="{POSITIONS[i][0]}%" style:top="{POSITIONS[i][2]}%" style:--r="{POSITIONS[i][1]}deg" style:--d="{150 + i * 120}ms" style:z-index={i + 1}>
          <Vignette element={vignette(o)} miniature={partage.apercu && Boolean(o.mini)} source={o.mini} />
          <b>{o.nom}</b><small>{o.dossier ? 'dossier' : taille(o.taille ?? 0)}</small>
        </div>
      {/each}
    </div>
  </div>
</section>

<section class="dest-fichiers" id="dest-fichiers" aria-labelledby="dest-liste-titre">
  <div class="dest-fichiers-in">
    <div>
      <h2 id="dest-liste-titre">
        {#if nav}
          <button type="button" class="btn-icone" aria-label="Revenir au dossier parent" onclick={remonter}><Icone nom="retour" /></button>
          {nav.nom}
          <small>{compte(nav.elements.length, 'élément')}</small>
        {:else}
          Les fichiers <small>{compte(presents.length, 'élément')} · {taille(total)}</small>
        {/if}
      </h2>
      {#if nav && nav.elements.length === 0}
        <p class="histo-sous">Ce dossier est vide.</p>
      {/if}
      <ul class="dest-liste">
        {#each liste as o, i (o.cle)}
          <li class="dest-el" class:absent={o.absent} style:--i={Math.min(i, 12)}>
            <Vignette element={vignette(o)} miniature={partage.apercu && Boolean(o.mini) && aMiniature(o.nom)} source={o.mini} />
            <div class="dest-el-t">
              {#if o.dossier}
                <button type="button" class="lien-texte" onclick={o.ouvrir}><b>{o.nom}</b></button>
                <small>Dossier</small>
              {:else}
                <b>{o.nom}</b>
                <small>{o.absent ? "N'est plus disponible" : `${taille(o.taille ?? 0)} · ${extension(o.nom).toUpperCase() || 'fichier'}`}</small>
              {/if}
            </div>
            <div class="gestes">
              {#if o.dossier}
                <button type="button" class="btn btn-fantome" aria-label="Ouvrir {o.nom}" onclick={o.ouvrir}><Icone nom="dossier" /><span class="btn-texte">Ouvrir</span></button>
                <a class="btn btn-dl" href={o.zip} download aria-label="Télécharger {o.nom} en zip" onclick={compter}><Icone nom="archive" /><span class="btn-texte">Zip</span></a>
              {:else if !o.absent}
                {#if apercu(o) && dansLaPage(o)}
                  <button type="button" class="btn btn-fantome" aria-label="Aperçu de {o.nom}" onclick={() => (enApercu = o)}
                    ><Icone nom="oeil" /><span class="btn-texte">Aperçu</span></button
                  >
                {:else if apercu(o)}
                  <a class="btn btn-fantome" href={o.url} target="_blank" rel="noopener noreferrer" aria-label="Aperçu de {o.nom}"><Icone nom="oeil" /><span class="btn-texte">Aperçu</span></a>
                {/if}
                <a class="btn btn-dl" href="{o.url}&telecharger=1" download aria-label="Télécharger {o.nom}" onclick={compter}><Icone nom="telecharger" /><span class="btn-texte">Télécharger</span></a>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    </div>
    <aside class="dest-cote">
      <div class="dest-encart">
        <h3><Icone nom="bouclier" />En toute confiance</h3>
        <p>Ces fichiers viennent directement de chez {prenom}, sans passer par un service tiers. Le lien est privé{partage.expire ? ' et expire automatiquement' : ''}.</p>
      </div>
      <div class="dest-encart">
        <h3><Icone nom="envoi" />Lui répondre avec des fichiers ?</h3>
        <p>Demandez-lui un lien « File-moi » : vous pourrez déposer vos fichiers sans créer de compte.</p>
      </div>
    </aside>
  </div>
</section>

<PubApercu objet={enApercu} fermer={() => (enApercu = null)} telecharge={compter} />
