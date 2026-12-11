<script>
  import { api } from '../lib/api.js';
  import { appliquerSession, basculerTheme, session, theme, toastErreur, ui } from '../lib/etat.svelte.js';
  import { ex } from '../lib/explorateur.svelte.js';
  import { initiales, teinte } from '../lib/format.js';
  import Icone from './Icone.svelte';
  import Marque from './Marque.svelte';
  import { estAdmin, ouvrirAdmin } from '../lib/admin.svelte.js';

  /** @type {HTMLInputElement | undefined} */
  let champ = $state();
  let ouverteMobile = $state(false);

  $effect(() => {
    if (ui.focusRecherche > 0) {
      ouverteMobile = true;
      queueMicrotask(() => champ?.focus());
    }
  });

  const moi = $derived(session.utilisateur);

  /** @param {KeyboardEvent} e */
  function toucheRecherche(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      ex.chercher(ex.recherche.texte, { immediat: true });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      ex.fermerRecherche();
      ouverteMobile = false;
      champ?.blur();
    } else if (e.key === 'ArrowDown' && ex.recherche.active) {
      e.preventDefault();
      ui.focusListe += 1;
    }
  }

  async function deconnecter() {
    try {
      appliquerSession(await api('/deconnexion', { methode: 'POST', corps: {} }));
      history.replaceState(null, '', '/');
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  /** @param {MouseEvent} e */
  function menuCompte(e) {
    const bouton = /** @type {HTMLElement} */ (e.currentTarget);
    const r = bouton.getBoundingClientRect();
    ui.menu = {
      x: r.right - 240,
      y: r.bottom + 6,
      titre: moi ? `${moi.nom} · ${moi.role === 'admin' ? 'administrateur' : moi.identifiant}` : '',
      origine: bouton,
      entrees: [
        { t: 'Mon compte et sécurité', i: 'cle', faire: () => (ui.compte = true) },
        ...(estAdmin() ? [{ t: 'Administration', i: 'bouclier', faire: () => ouvrirAdmin() }] : []),
        { t: theme.valeur === 'sombre' ? 'Thème clair' : 'Thème sombre', i: theme.valeur === 'sombre' ? 'soleil' : 'lune', k: 'Maj D', faire: basculerTheme },
        { t: 'Raccourcis clavier', i: 'clavier', k: '?', faire: () => (ui.aide = true) },
        '-',
        { t: 'Se déconnecter', i: 'sortie', faire: deconnecter },
      ],
    };
  }
</script>

<header class="tete">
  <button
    class="btn-icone seulement-mobile"
    aria-label="Ouvrir les lieux"
    aria-expanded={ui.tiroir}
    aria-controls="lieux"
    onclick={() => (ui.tiroir = !ui.tiroir)}><Icone nom="menu" /></button
  >
  <a
    class="marque"
    href="/"
    aria-label="Re:File, retour à l'accueil"
    onclick={(e) => {
      e.preventDefault();
      ex.ouvrir(null, '/');
    }}><Marque /></a
  >
  <div class="recherche" class:ouverte={ouverteMobile} role="search">
    <Icone nom="recherche" />
    <label for="champ-recherche" class="vh">Rechercher un fichier ou un dossier</label>
    <input
      id="champ-recherche"
      type="search"
      placeholder="Chercher partout sur {session.serveur}"
      autocomplete="off"
      spellcheck="false"
      bind:this={champ}
      value={ex.recherche.texte}
      oninput={(e) => ex.chercher(e.currentTarget.value)}
      onkeydown={toucheRecherche}
      onblur={() => {
        if (!ex.recherche.texte) ouverteMobile = false;
      }}
    />
    {#if ex.recherche.chargement}
      <span class="recherche-attente" aria-hidden="true"></span>
    {:else}
      <kbd class="raccourci-champ" aria-hidden="true">/</kbd>
    {/if}
  </div>
  <div class="tete-actions">
    <button class="btn-icone" id="btn-recherche-mobile" aria-label="Rechercher" onclick={() => (ui.focusRecherche += 1)}
      ><Icone nom="recherche" /></button
    >
    <button class="btn-palette" aria-label="Palette de commandes (Ctrl+K)" onclick={() => (ui.palette = true)}
      ><Icone nom="etincelle" /><span class="cache-mobile">Commandes</span><kbd class="cache-mobile">Ctrl K</kbd></button
    >
    <button class="btn-icone cache-mobile" aria-label="Raccourcis clavier (?)" onclick={() => (ui.aide = true)}><Icone nom="clavier" /></button>
    <button
      class="btn-icone btn-theme"
      aria-label={theme.valeur === 'sombre' ? 'Passer en thème clair' : 'Passer en thème sombre'}
      aria-pressed={theme.valeur === 'sombre'}
      onclick={basculerTheme}><Icone nom="soleil" classe="ico-soleil" /><Icone nom="lune" classe="ico-lune" /></button
    >
    <div class="moi">
      <button
        class="avatar-btn"
        aria-haspopup="menu"
        aria-expanded={ui.menu?.origine?.classList.contains('avatar-btn') ?? false}
        aria-label="Mon compte : {moi?.nom ?? ''}"
        onclick={menuCompte}><span class="avatar" style:--h={teinte(moi?.identifiant ?? '')}>{initiales(moi?.nom)}</span></button
      >
    </div>
  </div>
</header>
