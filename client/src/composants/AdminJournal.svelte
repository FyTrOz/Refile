<script>
  import { onDestroy, untrack } from 'svelte';

  import { ACTIONS, adm } from '../lib/admin.svelte.js';
  import { api } from '../lib/api.js';
  import { toastErreur } from '../lib/etat.svelte.js';
  import { compte, dateLongue, taille } from '../lib/format.js';
  import Avatar from './Avatar.svelte';
  import Icone from './Icone.svelte';

  /** @typedef {import('../lib/admin.svelte.js').Evenement} Evenement */

  const FILTRES = /** @type {const} */ ([
    ['tout', 'Tout'],
    ['partages', 'Partages'],
    ['fichiers', 'Fichiers'],
    ['securite', 'Sécurité'],
  ]);

  let type = $state('tout');
  let qui = $state('');
  let texte = $state('');
  /** @type {Evenement[]} */
  let evenements = $state([]);
  /** @type {number | null} */
  let suite = $state(null);
  let chargement = $state(false);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteur;
  /** @type {AbortController | null} */
  let controleur = null;

  /** @param {{ plus?: boolean }} [options] */
  async function charger({ plus = false } = {}) {
    controleur?.abort();
    const c = new AbortController();
    controleur = c;
    chargement = true;
    /** @type {Record<string, string>} */
    const p = { type, limite: '100' };
    if (qui) p.compte = qui;
    if (texte.trim()) p.texte = texte.trim();
    if (plus && suite) p.avant = String(suite);
    const q = Object.entries(p)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&');
    try {
      const r = await api(`/admin/journal?${q}`, { signal: c.signal });
      evenements = plus ? [...evenements, ...r.evenements] : r.evenements;
      suite = r.suite;
    } catch (erreur) {
      if (/** @type {Error} */ (erreur).name !== 'AbortError') toastErreur(erreur);
    } finally {
      if (controleur === c) chargement = false;
    }
  }

  $effect(() => {
    // Filtres immédiats ; le texte attend une courte pause de frappe.
    void type;
    void qui;
    clearTimeout(minuteur);
    untrack(() => charger());
  });

  function surTexte() {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => charger(), 250);
  }

  onDestroy(() => {
    clearTimeout(minuteur);
    controleur?.abort();
  });

  /** Puces radio : flèches pour passer d'un filtre à l'autre. @param {KeyboardEvent} e */
  function touchePuces(e) {
    const i = FILTRES.findIndex((f) => f[0] === type);
    let j = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % FILTRES.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + FILTRES.length) % FILTRES.length;
    if (j < 0) return;
    e.preventDefault();
    type = FILTRES[j][0];
    queueMicrotask(() => document.getElementById(`jf-${type}`)?.focus());
  }

  const nomSujet = (/** @type {{ type: string, id: number }} */ s) =>
    s.type === 'groupe' ? (adm.groupes.find((g) => g.id === s.id)?.nom ?? `groupe n°${s.id}`) : (adm.utilisateurs.find((u) => u.id === s.id)?.nom ?? `compte n°${s.id}`);

  /** Où l'action a eu lieu. @param {Evenement} e */
  function sur(e) {
    if (e.chemin) return `${e.lieu ?? ''}${e.chemin === '/' ? '' : e.chemin}`;
    if (e.partage) return e.partage.titre || `${e.partage.type === 'transfert' ? 'Transfert' : e.partage.type === 'demande' ? 'Demande' : 'Lien'} n°${e.partage.id}`;
    const d = e.detail ?? {};
    if (d.identifiant && d.nom && d.groupe) return d.nom;
    if (d.identifiant) return d.identifiant;
    if (d.nom) return d.nom;
    return '';
  }

  /** Précisions lisibles, tirées du détail. @param {Evenement} e */
  function precisions(e) {
    const d = e.detail ?? {};
    /** @type {string[]} */
    const p = [];
    switch (e.action) {
      case 'connexion_refusee':
        if (d.totp) p.push('code à usage unique erroné');
        else if (d.identifiant) p.push(`identifiant « ${d.identifiant} »`);
        break;
      case 'compte_cree':
        p.push(d.role === 'admin' ? 'administrateur' : d.role === 'invite' ? 'invité' : 'utilisateur');
        break;
      case 'compte_modifie':
        if ('role' in d) p.push(`rôle : ${d.role}`);
        if ('actif' in d) p.push(d.actif ? 'réactivé' : 'désactivé');
        if (d.motDePasse) p.push('nouveau mot de passe');
        if (d.totp === false) p.push('double authentification retirée');
        if ('quota' in d) p.push(d.quota === null ? 'quota par défaut' : `quota : ${taille(d.quota)}`);
        if ('nom' in d) p.push(`nom : ${d.nom}`);
        if ('email' in d) p.push(`e-mail : ${d.email ?? 'aucun'}`);
        break;
      case 'membre_ajoute':
      case 'membre_retire':
        if (d.identifiant) p.push(d.identifiant);
        break;
      case 'droits':
        if (d.sujet) {
          const droits = ['lire', 'ecrire', 'supprimer', 'partager'].filter((k) => d[k]);
          p.push(`${nomSujet(d.sujet)} : ${d.retire ? 'règle retirée' : droits.length ? droits.join(', ').replace('ecrire', 'écrire') : 'accès refusé'}`);
        }
        break;
      case 'modification':
        if (typeof d.taille === 'number') p.push(taille(d.taille));
        break;
      case 'renommage':
        if (d.ancien) p.push(`était ${d.ancien.split('/').at(-1)}`);
        break;
      case 'deplacement':
      case 'copie':
        if (d.depuis) p.push(`depuis ${d.depuis.chemin}`);
        break;
      case 'partage':
        if (d.elements > 1) p.push(compte(d.elements, 'élément'));
        if (d.protege) p.push('protégé par mot de passe');
        break;
      case 'transfert':
        if (d.fichiers) p.push(compte(d.fichiers, 'fichier'));
        if (d.emails) p.push(`${compte(d.emails, 'destinataire')} prévenu${d.emails > 1 ? 's' : ''}`);
        break;
      case 'zip':
        if (d.total) p.push(compte(d.total, 'élément'));
        break;
      case 'telechargement-public':
        if (d.nom) p.push(d.nom);
        if (d.zip) p.push('archive zip');
        break;
      case 'suppression':
        if (d.purge) p.push('purge automatique de la corbeille');
        break;
      default:
    }
    if (typeof d.taille === 'number' && !['compte_modifie'].includes(e.action)) p.push(taille(d.taille));
    return p.join(' · ');
  }

  const heure = (/** @type {number} */ ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const jour = (/** @type {number} */ ms) => {
    const d = new Date(ms);
    const auj = new Date();
    const hier = new Date(Date.now() - 864e5);
    if (d.toDateString() === auj.toDateString()) return "Aujourd'hui";
    if (d.toDateString() === hier.toDateString()) return 'Hier';
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: d.getFullYear() === auj.getFullYear() ? undefined : 'numeric' });
  };
</script>

<div class="filtres">
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="puces" role="radiogroup" aria-label="Type d'activité" onkeydown={touchePuces}>
    {#each FILTRES as [id, libelle] (id)}
      <button class="puce" id="jf-{id}" role="radio" aria-checked={type === id} tabindex={type === id ? 0 : -1} onclick={() => (type = id)}
        >{libelle}</button
      >
    {/each}
  </div>
  <label class="vh" for="j-qui">Personne</label>
  <select class="select" id="j-qui" bind:value={qui}>
    <option value="">Tout le monde</option>
    {#each adm.utilisateurs as u (u.id)}<option value={String(u.id)}>{u.nom}</option>{/each}
    <option value="visiteur">Visiteurs sans compte</option>
  </select>
  <label class="vh" for="j-texte">Filtrer par fichier, dossier ou adresse IP</label>
  <input class="entree" id="j-texte" type="search" placeholder="Fichier, dossier, adresse IP…" bind:value={texte} oninput={surTexte} />
  <span class="pastille neutre" aria-live="polite">{compte(evenements.length, 'événement')}{suite ? ' et plus' : ''}</span>
</div>

{#if evenements.length === 0 && !chargement}
  <div class="vide vide-admin">
    <Icone nom="journal" classe="vide-ico" />
    <h2 class="vide-titre">Aucun événement</h2>
    <p>Aucune activité ne correspond à ces filtres. Le journal garde un an d'historique.</p>
  </div>
{:else}
  <div class="tableau-defile">
    <table class="tableau journal" aria-busy={chargement}>
      <caption class="vh">Journal d'activité</caption>
      <thead>
        <tr>
          <th scope="col">Quand</th>
          <th scope="col">Qui</th>
          <th scope="col">Action</th>
          <th scope="col">Sur</th>
        </tr>
      </thead>
      <tbody>
        {#each evenements as e (e.id)}
          {@const a = ACTIONS[e.action] ?? [e.action, 'info']}
          {@const detail = precisions(e)}
          <tr>
            <td class="discret quand" title={dateLongue(e.quand)}>{jour(e.quand)}<br /><small>{heure(e.quand)}</small></td>
            <td>
              {#if e.compte}
                <div class="qui"><Avatar nom={e.compte.nom} classe="avatar-s" /><b>{e.compte.nom}</b></div>
              {:else}
                <div><b>Visiteur</b><br /><span class="ip">{e.ip ?? ''}</span></div>
              {/if}
            </td>
            <td><span class="journal-action" class:danger={a[2]}><Icone nom={a[1]} />{a[0]}</span></td>
            <td class="journal-sur">
              {sur(e)}
              {#if detail}<br /><small class="discret">{detail}</small>{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if suite}
    <div class="journal-suite">
      <button class="btn" disabled={chargement} onclick={() => charger({ plus: true })}>{chargement ? 'Chargement…' : 'Afficher les plus anciens'}</button>
    </div>
  {/if}
{/if}
