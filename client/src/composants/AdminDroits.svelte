<script>
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';

  import { adm } from '../lib/admin.svelte.js';
  import { api } from '../lib/api.js';
  import { annoncer, toast, toastErreur } from '../lib/etat.svelte.js';
  import { compte } from '../lib/format.js';
  import Avatar from './Avatar.svelte';
  import Icone from './Icone.svelte';

  /** @typedef {import('../lib/admin.svelte.js').Regle} Regle */
  /** @typedef {{ nom: string, chemin: string, enfants: number | null, regles: number, reglesDessous: boolean }} Dossier */
  /** @typedef {{ cle: string, racine: string, chemin: string, nom: string, niveau: number, parent: string | null, feuille: boolean }} Noeud */

  const DROITS = /** @type {const} */ ([
    ['lire', 'Lire'],
    ['ecrire', 'Écrire'],
    ['supprimer', 'Supprimer'],
    ['partager', 'Partager'],
  ]);

  const racines = $derived(adm.resume?.racines.filter((r) => r.disponible) ?? []);

  /** @type {{ racine: string, chemin: string } | null} */
  let sel = $state(null);
  const ouverts = new SvelteSet();
  /** Sous-dossiers chargés, par clé « racine|chemin ». */
  /** @type {SvelteMap<string, Dossier[]>} */
  const enfants = new SvelteMap();
  /** Nombre de règles posées sur chaque dossier, par clé. */
  /** @type {SvelteMap<string, number>} */
  const nbRegles = new SvelteMap();
  /** @type {SvelteMap<string, boolean>} */
  const dessous = new SvelteMap();
  /** @type {{ racine: string, chemin: string, lectureSeule: boolean, regles: Regle[] } | null} */
  let matrice = $state(null);
  let enCours = $state(false);
  /** Compte dont on teste les droits effectifs sur le dossier choisi. */
  let testeur = $state('');
  /** @type {{ lire: boolean, ecrire: boolean, supprimer: boolean, partager: boolean, herite: string | null, admin: boolean, traverse: boolean } | null} */
  let effectifs = $state(null);
  /** @type {HTMLUListElement | undefined} */
  let arbre = $state();

  const cle = (/** @type {string} */ racine, /** @type {string} */ chemin) => `${racine}|${chemin}`;
  const enfantDe = (/** @type {string} */ chemin, /** @type {string} */ nom) => (chemin === '/' ? `/${nom}` : `${chemin}/${nom}`);
  const nomRacine = (/** @type {string} */ id) => adm.resume?.racines.find((r) => r.id === id)?.nom ?? id;

  $effect(() => {
    if (racines.length === 0) return;
    const demande = adm.droitsCible;
    if (demande) {
      adm.droitsCible = null;
      choisir(demande.racine, demande.chemin);
    } else if (!sel) {
      choisir(racines[0].id, '/');
    }
  });

  /** @param {string} racine @param {string} chemin */
  async function charger(racine, chemin) {
    const k = cle(racine, chemin);
    if (enfants.has(k)) return;
    try {
      const r = await api(`/admin/arbre?racine=${encodeURIComponent(racine)}&chemin=${encodeURIComponent(chemin)}`);
      nbRegles.set(k, r.regles);
      for (const d of r.dossiers) {
        nbRegles.set(cle(racine, d.chemin), d.regles);
        dessous.set(cle(racine, d.chemin), d.reglesDessous);
      }
      enfants.set(k, r.dossiers);
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  /** Choisit un dossier : déplie ses parents, charge ses règles. @param {string} racine @param {string} chemin */
  async function choisir(racine, chemin) {
    sel = { racine, chemin };
    effectifs = null;
    const segments = chemin.split('/').filter(Boolean);
    for (let i = 0; i <= segments.length; i += 1) {
      const c = i === 0 ? '/' : `/${segments.slice(0, i).join('/')}`;
      ouverts.add(cle(racine, c));
      await charger(racine, c);
    }
    await chargerMatrice();
  }

  async function chargerMatrice() {
    if (!sel) return;
    enCours = true;
    try {
      matrice = await api(`/admin/droits?racine=${encodeURIComponent(sel.racine)}&chemin=${encodeURIComponent(sel.chemin)}`);
      majCompte();
      if (testeur) tester();
    } catch (erreur) {
      toastErreur(erreur);
    } finally {
      enCours = false;
    }
  }

  function majCompte() {
    if (!matrice) return;
    nbRegles.set(cle(matrice.racine, matrice.chemin), matrice.regles.filter((r) => !r.herite).length);
  }

  /** @param {string} racine @param {string} chemin */
  async function basculer(racine, chemin) {
    const k = cle(racine, chemin);
    if (ouverts.has(k)) ouverts.delete(k);
    else {
      ouverts.add(k);
      await charger(racine, chemin);
    }
  }

  /** Nœuds visibles, dans l'ordre (pour le clavier). */
  const visibles = $derived.by(() => {
    /** @type {Noeud[]} */
    const liste = [];
    /** @param {string} racine @param {string} chemin @param {string} nom @param {number} niveau @param {string | null} parent */
    const visiter = (racine, chemin, nom, niveau, parent) => {
      const k = cle(racine, chemin);
      const sous = enfants.get(k);
      liste.push({ cle: k, racine, chemin, nom, niveau, parent, feuille: sous !== undefined && sous.length === 0 });
      if (ouverts.has(k) && sous) for (const d of sous) visiter(racine, d.chemin, d.nom, niveau + 1, k);
    };
    for (const r of racines) visiter(r.id, '/', r.nom, 1, null);
    return liste;
  });

  /** Arbre au clavier (motif treeview). @param {KeyboardEvent} e */
  function toucheArbre(e) {
    const actuel = /** @type {HTMLElement} */ (e.target).closest('[role="treeitem"]');
    const i = visibles.findIndex((n) => n.cle === actuel?.getAttribute('data-cle'));
    if (i < 0) return;
    const n = visibles[i];
    /** @param {number} j */
    const focus = (j) => {
      const cible = visibles[Math.max(0, Math.min(visibles.length - 1, j))];
      /** @type {HTMLElement | null | undefined} */ (arbre?.querySelector(`[data-cle="${CSS.escape(cible.cle)}"]`))?.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
        focus(i + 1);
        break;
      case 'ArrowUp':
        focus(i - 1);
        break;
      case 'Home':
        focus(0);
        break;
      case 'End':
        focus(visibles.length - 1);
        break;
      case 'ArrowRight':
        if (n.feuille) break;
        if (!ouverts.has(n.cle)) basculer(n.racine, n.chemin);
        else focus(i + 1);
        break;
      case 'ArrowLeft':
        if (ouverts.has(n.cle) && !n.feuille) ouverts.delete(n.cle);
        else if (n.parent) focus(visibles.findIndex((x) => x.cle === n.parent));
        break;
      case 'Enter':
      case ' ':
        choisir(n.racine, n.chemin);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  /** Bascule un droit. Sur une ligne héritée, crée une règle ici. @param {Regle} l @param {'lire' | 'ecrire' | 'supprimer' | 'partager'} droit */
  async function cocher(l, droit) {
    if (!sel) return;
    const v = { lire: l.lire, ecrire: l.ecrire, supprimer: l.supprimer, partager: l.partager };
    v[droit] = !v[droit];
    // Lire est requis par les autres : le retirer retire tout ; cocher un autre droit coche lire.
    if (droit === 'lire' && !v.lire) v.ecrire = v.supprimer = v.partager = false;
    if (droit !== 'lire' && v[droit]) v.lire = true;
    await ecrire(l.sujet, v, l.herite);
    queueMicrotask(() => document.getElementById(`d-${l.sujet.type}-${l.sujet.id}-${droit}`)?.focus());
  }

  /**
   * @param {{ type: string, id: number }} sujet
   * @param {{ lire: boolean, ecrire: boolean, supprimer: boolean, partager: boolean }} v
   * @param {boolean} nouvelle  la règle remplace un héritage (ou une absence de règle)
   */
  async function ecrire(sujet, v, nouvelle) {
    if (!sel) return;
    try {
      matrice = await api('/admin/droits', {
        methode: 'PUT',
        corps: { racine: sel.racine, chemin: sel.chemin, sujet: { type: sujet.type, id: sujet.id }, ...v },
      });
      majCompte();
      if (testeur) tester();
      if (nouvelle) {
        const creee = matrice?.regles.find((r) => !r.herite && r.sujet.type === sujet.type && r.sujet.id === sujet.id);
        toast('Règle créée sur ce dossier', {
          ico: 'cle',
          sous: 'Elle remplace l’héritage ici et dans les sous-dossiers.',
          ...(creee ? { action: { libelle: 'Annuler', faire: () => retirer(creee, { silencieux: true }) } } : {}),
        });
      } else annoncer('Droits enregistrés');
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  /** @param {Regle} l @param {{ silencieux?: boolean }} [options] */
  async function retirer(l, { silencieux = false } = {}) {
    try {
      matrice = await api(`/admin/droits/${l.id}`, { methode: 'DELETE' });
      majCompte();
      if (testeur) tester();
      if (silencieux) annoncer('Règle retirée');
      else {
        toast(`Règle de ${l.sujet.nom} retirée`, {
          ico: 'cle',
          sous: 'Les droits hérités des dossiers parents s’appliquent de nouveau.',
          action: { libelle: 'Annuler', faire: () => ecrire(l.sujet, { lire: l.lire, ecrire: l.ecrire, supprimer: l.supprimer, partager: l.partager }, false) },
        });
      }
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  /** Sujets qui n'ont encore aucune ligne ici. */
  const candidats = $derived.by(() => {
    const deja = new Set(matrice?.regles.map((r) => `${r.sujet.type}:${r.sujet.id}`) ?? []);
    return {
      groupes: adm.groupes.filter((g) => !deja.has(`groupe:${g.id}`)),
      comptes: adm.utilisateurs.filter((u) => u.role !== 'admin' && !deja.has(`utilisateur:${u.id}`)),
    };
  });

  /** @param {Event} e */
  function ajouter(e) {
    const select = /** @type {HTMLSelectElement} */ (e.currentTarget);
    const [type, id] = select.value.split(':');
    select.value = '';
    if (!type) return;
    ecrire({ type, id: Number(id) }, { lire: true, ecrire: false, supprimer: false, partager: false }, false);
  }

  async function tester() {
    if (!sel || !testeur) {
      effectifs = null;
      return;
    }
    try {
      const r = await api(
        `/admin/effectifs?compte=${testeur}&racine=${encodeURIComponent(sel.racine)}&chemin=${encodeURIComponent(sel.chemin)}`,
      );
      effectifs = r.droits;
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  const titre = $derived(sel ? (sel.chemin === '/' ? nomRacine(sel.racine) : sel.chemin.split('/').at(-1)) : '');
  const fil = $derived(sel && sel.chemin !== '/' ? `${nomRacine(sel.racine)}${sel.chemin}` : '');
  const nomTesteur = $derived(adm.utilisateurs.find((u) => String(u.id) === testeur)?.nom ?? '');
  const accordes = $derived(
    effectifs
      ? DROITS.filter(([k]) => effectifs?.[k])
          .map(([, l]) => l.toLowerCase())
          .join(', ')
      : '',
  );
</script>

{#if racines.length === 0}
  <div class="vide vide-admin">
    <Icone nom="disque" classe="vide-ico" />
    <h2 class="vide-titre">Aucune racine disponible</h2>
    <p>Déclarez des dossiers dans REFILE_RACINES pour y donner des droits.</p>
  </div>
{:else}
  <div class="droits-mise">
    <div class="droits-arbre">
      <ul class="arbre" role="tree" aria-label="Dossiers" bind:this={arbre} onkeydown={toucheArbre}>
        {#each racines as r (r.id)}
          {@render noeud(r.id, '/', r.nom, 1)}
        {/each}
      </ul>
    </div>

    <div class="droits-detail">
      <h2 class="droits-titre">{titre}</h2>
      {#if fil}<p class="droits-fil">{fil}</p>{/if}
      <p class="histo-sous">
        Les règles valent aussi pour les sous-dossiers. La règle la plus proche l'emporte ; à égalité, celle de la personne passe avant celles
        de ses groupes.
        {#if matrice?.lectureSeule}<strong>Cette racine est en lecture seule : écrire et supprimer y sont impossibles pour tous.</strong>{/if}
      </p>

      <div class="tableau-defile">
        <table class="tableau matrice" aria-busy={enCours}>
          <caption class="vh">Droits sur {titre}</caption>
          <thead>
            <tr>
              <th scope="col">Qui</th>
              {#each DROITS as [k, l] (k)}<th scope="col" class="c">{l}</th>{/each}
              <th scope="col">Origine</th>
            </tr>
          </thead>
          <tbody>
            <tr class="toujours">
              <td>
                <div class="qui">
                  <span class="avatar avatar-s groupe" style:--h={38} aria-hidden="true"><Icone nom="bouclier" classe="ico-s" /></span>
                  <div><b>Administrateurs</b><small>rôle</small></div>
                </div>
              </td>
              {#each DROITS as [k] (k)}
                <td class="c"><span class="coche-droit fixe" role="img" aria-label="Autorisé"><Icone nom="coche" /></span></td>
              {/each}
              <td><span class="source"><Icone nom="bouclier" />toujours tout</span></td>
            </tr>
            {#each matrice?.regles ?? [] as l (`${l.sujet.type}:${l.sujet.id}`)}
              <tr class:herite={l.herite}>
                <td>
                  <div class="qui">
                    {#if l.sujet.type === 'groupe'}
                      <span class="avatar avatar-s groupe" style:--h={l.sujet.couleur} aria-hidden="true"><Icone nom="groupe" classe="ico-s" /></span>
                    {:else}
                      <Avatar nom={l.sujet.nom} classe="avatar-s" />
                    {/if}
                    <div>
                      <b>{l.sujet.nom}</b><small>{l.sujet.type === 'groupe' ? compte(l.sujet.membres ?? 0, 'membre') : l.sujet.identifiant}</small>
                    </div>
                  </div>
                </td>
                {#each DROITS as [k, libelle] (k)}
                  <td class="c">
                    <button
                      class="coche-droit"
                      id="d-{l.sujet.type}-{l.sujet.id}-{k}"
                      role="checkbox"
                      aria-checked={l[k]}
                      aria-label="{l.sujet.nom} : {libelle.toLowerCase()}{l.herite ? ' (hérité, cliquer crée une règle ici)' : ''}"
                      onclick={() => cocher(l, k)}><Icone nom="coche" /></button
                    >
                  </td>
                {/each}
                <td>
                  {#if l.herite}
                    <span class="source"
                      ><Icone nom="fleche-haut" />hérité de {l.chemin === '/' ? nomRacine(matrice?.racine ?? '') : l.chemin}</span
                    >
                  {:else}
                    <span class="origine-directe">
                      <span class="pastille accent">{l.lire ? 'règle directe' : 'accès refusé'}</span>
                      <button class="btn-icone" aria-label="Retirer la règle de {l.sujet.nom}" title="Retirer la règle" onclick={() => retirer(l)}
                        ><Icone nom="croix" classe="ico-s" /></button
                      >
                    </span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

      {#if matrice && matrice.regles.length === 0}
        <p class="droits-rien">Aucune règle ici ni au-dessus : seuls les administrateurs voient ce dossier.</p>
      {/if}

      <div class="droits-outils">
        {#if candidats.groupes.length + candidats.comptes.length > 0}
          <label class="vh" for="droit-ajout">Donner l'accès à ce dossier</label>
          <select class="select" id="droit-ajout" value="" onchange={ajouter}>
            <option value="">+ Donner l'accès à…</option>
            {#if candidats.groupes.length > 0}
              <optgroup label="Groupes">
                {#each candidats.groupes as g (g.id)}<option value="groupe:{g.id}">{g.nom}</option>{/each}
              </optgroup>
            {/if}
            {#if candidats.comptes.length > 0}
              <optgroup label="Personnes">
                {#each candidats.comptes as u (u.id)}<option value="utilisateur:{u.id}">{u.nom}</option>{/each}
              </optgroup>
            {/if}
          </select>
        {/if}
        <label class="vh" for="droit-test">Vérifier les droits d'une personne</label>
        <select class="select" id="droit-test" bind:value={testeur} onchange={tester}>
          <option value="">Vérifier les droits de…</option>
          {#each adm.utilisateurs as u (u.id)}<option value={String(u.id)}>{u.nom}</option>{/each}
        </select>
      </div>
      {#if effectifs}
        <p class="droits-effectifs" aria-live="polite">
          <Icone nom="info" />
          {#if effectifs.admin}
            {nomTesteur} est administrateur : tous les droits{matrice?.lectureSeule ? ', sauf écrire et supprimer (racine en lecture seule)' : ''}.
          {:else if accordes}
            {nomTesteur} peut ici : <strong>{accordes}</strong>{effectifs.herite
              ? ` (règle sur ${effectifs.herite === '/' ? nomRacine(sel?.racine ?? '') : effectifs.herite})`
              : ''}.
          {:else if effectifs.traverse}
            {nomTesteur} voit ce dossier sans pouvoir l'ouvrir : il mène à un sous-dossier qui lui est ouvert.
          {:else}
            {nomTesteur} ne voit pas ce dossier.
          {/if}
        </p>
      {/if}
    </div>
  </div>
{/if}

{#snippet noeud(/** @type {string} */ racine, /** @type {string} */ chemin, /** @type {string} */ nom, /** @type {number} */ niveau)}
  {@const k = cle(racine, chemin)}
  {@const sous = enfants.get(k)}
  {@const ouvert = ouverts.has(k)}
  {@const choisi = sel?.racine === racine && sel?.chemin === chemin}
  {@const feuille = sous !== undefined && sous.length === 0}
  <li
    role="treeitem"
    data-cle={k}
    aria-level={niveau}
    aria-selected={choisi}
    aria-expanded={feuille ? undefined : ouvert}
    tabindex={choisi ? 0 : -1}
  >
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="noeud" onclick={() => choisir(racine, chemin)}>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <span
        class="fleche"
        class:rien={feuille}
        onclick={(e) => {
          e.stopPropagation();
          basculer(racine, chemin);
        }}><Icone nom="chevron-d" classe="ico-s" /></span
      >
      <Icone nom={niveau === 1 ? 'disque' : 'dossier'} classe="d" />
      <span class="noeud-nom">{nom}</span>
      {#if (nbRegles.get(k) ?? 0) > 0}
        <span class="pastille accent pastille-xs">règle</span>
      {:else if dessous.get(k) && !ouvert}
        <span class="point-regle" title="Des règles plus bas"></span>
      {/if}
    </div>
    {#if ouvert && sous && sous.length > 0}
      <ul role="group">
        {#each sous as d (d.chemin)}
          {@render noeud(racine, enfantDe(chemin, d.nom), d.nom, niveau + 1)}
        {/each}
      </ul>
    {/if}
  </li>
{/snippet}
