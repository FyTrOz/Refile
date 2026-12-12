<script>
  import { tick } from 'svelte';

  import { api } from '../lib/api.js';
  import { comptoir } from '../lib/comptoir.svelte.js';
  import { dialogue } from '../lib/dialogue.js';
  import { basculerTheme, theme, ui } from '../lib/etat.svelte.js';
  import { cleDe, ex, parentDe } from '../lib/explorateur.svelte.js';
  import { ouvrirElement, poser, retrouver } from '../lib/actions.svelte.js';
  import { choisirEtEnvoyer } from '../lib/envois.svelte.js';
  import { ouvrirRefiler, peutRefiler } from '../lib/partages.svelte.js';
  import { nouveauDossier, peutEcrireIci, peutSupprimer, mettreALaCorbeille, rangerVers } from '../lib/fichiers.svelte.js';
  import { ONGLETS, estAdmin, ouvrirAdmin } from '../lib/admin.svelte.js';
  import Icone from './Icone.svelte';
  import Vignette from './Vignette.svelte';

  /**
   * @typedef {{ id: string, groupe: string, t: string, sous?: string, i?: string, k?: string, element?: any, faire: () => void }} Choix
   */

  let texte = $state('');
  let actif = $state(0);
  /** @type {any[]} */
  let fichiers = $state([]);
  /** @type {HTMLInputElement | undefined} */
  let champ = $state();

  /** @param {string} s */
  const simplifier = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  /** @returns {Choix[]} */
  function commandes() {
    /** @type {Choix[]} */
    const liste = [
      { id: 'accueil', groupe: 'Aller', t: "Aller à l'accueil", i: 'maison', faire: () => ex.ouvrir(null, '/') },
      ...ex.racines
        .filter((r) => r.disponible)
        .map((r) => ({ id: `r-${r.id}`, groupe: 'Aller', t: `Ouvrir ${r.nom}`, i: 'disque', faire: () => ex.ouvrir(r.id, '/') })),
      ...(estAdmin()
        ? [
            { id: 'admin', groupe: 'Administration', t: 'Administration', sous: 'Comptes, groupes, droits, racines, journal', i: 'bouclier', faire: () => ouvrirAdmin() },
            ...ONGLETS.slice(1).map(([id, libelle, i]) => ({ id: `admin-${id}`, groupe: 'Administration', t: `Administration : ${libelle.toLowerCase()}`, i, faire: () => ouvrirAdmin(id) })),
          ]
        : []),
      { id: 'parent', groupe: 'Aller', t: 'Dossier parent', i: 'fleche-haut', k: 'Alt ↑', faire: () => ex.remonter() },
      { id: 'liste', groupe: 'Affichage', t: 'Vue liste', i: 'liste', k: 'Alt G', faire: () => ex.changerVue('liste') },
      { id: 'grille', groupe: 'Affichage', t: 'Vue grille', i: 'grille', k: 'Alt G', faire: () => ex.changerVue('grille') },
      { id: 'tri-nom', groupe: 'Affichage', t: 'Trier par nom', i: 'tri', faire: () => (ex.tri = { cle: 'nom', sens: 1 }) },
      { id: 'tri-date', groupe: 'Affichage', t: 'Trier par date de modification', i: 'tri', faire: () => (ex.tri = { cle: 'modifie', sens: -1 }) },
      { id: 'tri-taille', groupe: 'Affichage', t: 'Trier par taille', i: 'tri', faire: () => (ex.tri = { cle: 'taille', sens: -1 }) },
      {
        id: 'theme',
        groupe: 'Affichage',
        t: theme.valeur === 'sombre' ? 'Passer en thème clair' : 'Passer en thème sombre',
        i: theme.valeur === 'sombre' ? 'soleil' : 'lune',
        k: 'Maj D',
        faire: basculerTheme,
      },
      ...(peutEcrireIci()
        ? [
            { id: 'nouveau', groupe: 'Fichiers', t: 'Nouveau dossier', sous: 'Dans le dossier ouvert', i: 'nouveau-dossier', k: 'Alt N', faire: nouveauDossier },
            { id: 'envoyer', groupe: 'Fichiers', t: 'Envoyer des fichiers ici', i: 'envoi', faire: choisirEtEnvoyer },
          ]
        : []),
      ...(ex.cibles().length > 0 && !ex.cibles().some((e) => e.estRacine)
        ? [
            { id: 'deplacer', groupe: 'Fichiers', t: 'Déplacer la sélection vers…', i: 'deplacer', faire: () => rangerVers(ex.cibles(), 'deplacer') },
            { id: 'copier', groupe: 'Fichiers', t: 'Copier la sélection vers…', i: 'copier', faire: () => rangerVers(ex.cibles(), 'copier') },
            ...(peutSupprimer(ex.cibles())
              ? [{ id: 'corbeille-sel', groupe: 'Fichiers', t: 'Mettre la sélection à la corbeille', i: 'corbeille', k: 'Suppr', faire: () => mettreALaCorbeille(ex.cibles()) }]
              : []),
          ]
        : []),
      { id: 'corbeille', groupe: 'Fichiers', t: 'Ouvrir la corbeille', i: 'corbeille', faire: () => (ui.corbeille = true) },
      { id: 'tout', groupe: 'Sélection', t: 'Tout sélectionner', i: 'coche', k: 'Ctrl A', faire: () => ex.toutSelectionner() },
      { id: 'poser', groupe: 'Comptoir', t: 'Poser la sélection sur le comptoir', i: 'comptoir', k: 'Alt C', faire: () => poser(ex.cibles()) },
      ...(comptoir.elements.length > 0
        ? [
            { id: 'c-deplacer', groupe: 'Comptoir', t: 'Déplacer le comptoir vers…', i: 'deplacer', faire: () => rangerVers(comptoir.elements, 'deplacer') },
            { id: 'c-copier', groupe: 'Comptoir', t: 'Copier le comptoir vers…', i: 'copier', faire: () => rangerVers(comptoir.elements, 'copier') },
          ]
        : []),
      ...(peutRefiler()
        ? [
            { id: 'lien', groupe: 'Refiler', t: 'Créer un lien pour le comptoir ou la sélection', i: 'lien', k: 'Alt L', faire: () => ouvrirRefiler('lien') },
            { id: 'transfert', groupe: 'Refiler', t: 'Transférer des fichiers', i: 'envoyer', k: 'Alt T', faire: () => ouvrirRefiler('transfert') },
            { id: 'filemoi', groupe: 'Refiler', t: 'Demander des fichiers (File-moi)', i: 'boite', faire: () => ouvrirRefiler('filemoi') },
          ]
        : []),
      { id: 'recus', groupe: 'Refiler', t: 'Partagés avec moi', i: 'boite', faire: () => (ui.recus = true) },
      { id: 'zip', groupe: 'Comptoir', t: 'Télécharger le comptoir en zip', i: 'archive', faire: () => comptoir.zipper() },
      { id: 'vider', groupe: 'Comptoir', t: 'Vider le comptoir', i: 'croix', k: 'Maj C', faire: () => comptoir.vider() },
      { id: 'aide', groupe: 'Aide', t: 'Raccourcis clavier', i: 'clavier', k: '?', faire: () => (ui.aide = true) },
      { id: 'compte', groupe: 'Aide', t: 'Mon compte et sécurité', i: 'cle', faire: () => (ui.compte = true) },
    ];
    for (const o of comptoir.elements.slice(0, 20)) {
      liste.push({
        id: `c-${o.racine}:${o.chemin}`,
        groupe: 'Sur le comptoir',
        t: o.nom,
        sous: `Retrouver dans ${o.origine}`,
        element: { ...o, cle: cleDe(o.racine, o.chemin) },
        faire: () => retrouver(o),
      });
    }
    return liste;
  }

  const choix = $derived.by(() => {
    const mots = simplifier(texte).split(/\s+/).filter(Boolean);
    const filtres = commandes().filter((c) => mots.every((m) => simplifier(`${c.t} ${c.sous ?? ''} ${c.groupe}`).includes(m)));
    /** @type {Choix[]} */
    const trouves = fichiers.map((f) => ({
      id: `f-${f.racine}:${f.chemin}`,
      groupe: 'Fichiers',
      t: f.nom,
      sous: `${ex.racines.find((r) => r.id === f.racine)?.nom ?? f.racine}${parentDe(f.chemin) === '/' ? '' : parentDe(f.chemin)}`,
      element: { ...f, cle: cleDe(f.racine, f.chemin) },
      faire: () => (f.dossier ? ex.ouvrir(f.racine, f.chemin) : retrouver(f).then(() => ouvrirElement({ ...f, cle: cleDe(f.racine, f.chemin) }))),
    }));
    return mots.length ? [...trouves, ...filtres] : filtres;
  });

  // Recherche de fichiers dans l'index, en parallèle des commandes.
  $effect(() => {
    const q = texte.trim();
    fichiers = [];
    if (q.length < 2) return;
    const controleur = new AbortController();
    const minuteur = setTimeout(() => {
      api(`/recherche?q=${encodeURIComponent(q)}`, { signal: controleur.signal })
        .then((r) => (fichiers = r.resultats.slice(0, 8)))
        .catch(() => {});
    }, 160);
    return () => {
      clearTimeout(minuteur);
      controleur.abort();
    };
  });

  $effect(() => {
    void choix.length;
    actif = 0;
  });

  $effect(() => {
    if (ui.palette) {
      texte = '';
      tick().then(() => champ?.focus());
    }
  });

  function fermer() {
    ui.palette = false;
  }

  /** @param {Choix} c */
  function executer(c) {
    fermer();
    c.faire();
  }

  /** @param {KeyboardEvent} e */
  function touche(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      actif = Math.min(choix.length - 1, actif + 1);
      document.getElementById(`pal-${actif}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      actif = Math.max(0, actif - 1);
      document.getElementById(`pal-${actif}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const c = choix[actif];
      if (c) executer(c);
    }
  }
</script>

<dialog class="palette" aria-label="Palette de commandes" use:dialogue={{ ouvert: ui.palette, fermer }}>
  {#if ui.palette}
    <div class="palette-boite">
      <div class="palette-champ">
        <Icone nom="etincelle" />
        <input
          bind:this={champ}
          bind:value={texte}
          onkeydown={touche}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-liste"
          aria-activedescendant={choix.length ? `pal-${actif}` : undefined}
          aria-label="Commande ou nom de fichier"
          placeholder="Une commande, un fichier, un dossier…"
          autocomplete="off"
          spellcheck="false"
        />
      </div>
      <div class="palette-liste" id="palette-liste" role="listbox" aria-label="Suggestions">
        {#each choix as c, i (c.id)}
          {#if i === 0 || choix[i - 1].groupe !== c.groupe}
            <div class="palette-groupe" role="presentation">{c.groupe}</div>
          {/if}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div
            class="palette-el"
            id="pal-{i}"
            role="option"
            tabindex="-1"
            aria-selected={i === actif}
            onclick={() => executer(c)}
            onmousemove={() => (actif = i)}
          >
            {#if c.element}
              <Vignette element={c.element} />
            {:else}
              <span class="palette-ico"><Icone nom={c.i ?? 'etincelle'} /></span>
            {/if}
            <span class="t"><b>{c.t}</b>{#if c.sous}<small>{c.sous}</small>{/if}</span>
            {#if c.k}<kbd>{c.k}</kbd>{/if}
          </div>
        {:else}
          <p class="palette-vide">Aucune commande ni aucun fichier pour « {texte} ».</p>
        {/each}
      </div>
      <div class="palette-pied">
        <span><kbd>↑</kbd><kbd>↓</kbd> choisir</span>
        <span><kbd>Entrée</kbd> valider</span>
        <span><kbd>Échap</kbd> fermer</span>
      </div>
    </div>
  {/if}
</dialog>
