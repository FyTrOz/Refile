<script>
  import { adm, modifierCompte, ROLES, supprimerCompte } from '../lib/admin.svelte.js';
  import { session, ui } from '../lib/etat.svelte.js';
  import { compte, date, dateLongue, taille } from '../lib/format.js';
  import Avatar from './Avatar.svelte';
  import Icone from './Icone.svelte';

  /** @typedef {import('../lib/admin.svelte.js').CompteAdmin} CompteAdmin */

  const moiId = $derived(session.utilisateur?.id);

  /** @param {CompteAdmin} c @param {Event} e */
  function changerRole(c, e) {
    const select = /** @type {HTMLSelectElement} */ (e.currentTarget);
    const avant = c.role;
    const libelle = select.options[select.selectedIndex].text;
    modifierCompte(c, { role: select.value }, { message: `Rôle de ${c.nom} : ${libelle.toLowerCase()}`, annulable: { role: avant } });
  }

  /** @param {CompteAdmin} c */
  function basculerActif(c) {
    const actif = !c.actif;
    modifierCompte(c, { actif }, {
      message: actif ? `Compte de ${c.nom} réactivé` : `Compte de ${c.nom} désactivé`,
      annulable: { actif: !actif },
    });
  }

  /** @param {CompteAdmin} c @param {MouseEvent} e */
  function menu(c, e) {
    const bouton = /** @type {HTMLElement} */ (e.currentTarget);
    const r = bouton.getBoundingClientRect();
    const moi = c.id === moiId;
    ui.menu = {
      x: r.right - 250,
      y: r.bottom + 4,
      titre: c.nom,
      origine: bouton,
      entrees: [
        { t: 'Modifier le compte…', i: 'reglages', faire: () => (adm.fiche = { type: 'compte', compte: c }) },
        {
          t: 'Nouveau mot de passe provisoire',
          i: 'cle',
          desactive: moi,
          faire: () =>
            confirmer({
              titre: `Nouveau mot de passe pour ${c.nom} ?`,
              texte: `L'ancien ne fonctionnera plus et ${c.nom} sera déconnecté partout. Un mot de passe provisoire vous sera montré une seule fois : ${c.nom} devra le changer à sa prochaine connexion.`,
              verbe: 'Générer',
              faire: () => modifierCompte(c, { motDePasse: true }),
            }),
        },
        ...(c.totp
          ? [
              {
                t: 'Retirer la double authentification',
                i: 'bouclier',
                desactive: moi,
                faire: () =>
                  confirmer({
                    titre: `Retirer la double authentification de ${c.nom} ?`,
                    texte: `À utiliser si ${c.nom} a perdu son téléphone. Le mot de passe seul suffira jusqu'à ce qu'il la réactive.`,
                    verbe: 'Retirer',
                    faire: () => modifierCompte(c, { totp: false }, { message: `Double authentification retirée pour ${c.nom}` }),
                  }),
              },
            ]
          : []),
        '-',
        {
          t: 'Supprimer le compte…',
          i: 'corbeille',
          danger: true,
          desactive: moi,
          faire: () =>
            confirmer({
              titre: `Supprimer le compte de ${c.nom} ?`,
              texte: `Ses liens, transferts et demandes File-moi sont supprimés avec lui. Ses fichiers restent en place et le journal garde ses traces. Pour seulement bloquer l'accès, désactivez plutôt le compte.`,
              verbe: 'Supprimer',
              danger: true,
              faire: () => supprimerCompte(c),
            }),
        },
      ],
    };
  }

  /** @param {{ titre: string, texte: string, verbe: string, danger?: boolean, faire: () => unknown }} c */
  function confirmer(c) {
    adm.fiche = /** @type {any} */ ({ type: 'confirmer', ...c });
  }

  /** @param {CompteAdmin} c */
  const part = (c) => (c.limite ? Math.min(1, c.utilise / c.limite) : 0);
</script>

<div class="admin-barre">
  <p class="admin-compte">{compte(adm.utilisateurs.length, 'compte')}</p>
  <button class="btn btn-accent" onclick={() => (adm.fiche = { type: 'compte', compte: null })}><Icone nom="plus" />Nouveau compte</button>
</div>

<div class="tableau-defile">
  <table class="tableau comptes">
    <caption class="vh">Comptes</caption>
    <thead>
      <tr>
        <th scope="col">Personne</th>
        <th scope="col">Rôle</th>
        <th scope="col">Quota</th>
        <th scope="col">2FA</th>
        <th scope="col">Dernière connexion</th>
        <th scope="col">Actif</th>
        <th scope="col"><span class="vh">Actions</span></th>
      </tr>
    </thead>
    <tbody>
      {#each adm.utilisateurs as c (c.id)}
        {@const moi = c.id === moiId}
        <tr class:desactive={!c.actif}>
          <td>
            <div class="qui">
              <Avatar nom={c.nom} />
              <div>
                <b>{c.nom}{#if moi}<span class="pastille neutre pastille-xs">vous</span>{/if}</b>
                <small>{c.identifiant}{#if c.email}&nbsp;· {c.email}{/if}</small>
                {#if c.mdpProvisoire}<small class="avertir"><Icone nom="cle" classe="ico-s" />Mot de passe provisoire</small>{/if}
              </div>
            </div>
          </td>
          <td>
            <label class="vh" for="role-{c.id}">Rôle de {c.nom}</label>
            <select
              class="select"
              id="role-{c.id}"
              value={c.role}
              disabled={moi}
              title={moi ? 'Vous ne pouvez pas changer votre propre rôle' : undefined}
              onchange={(e) => changerRole(c, e)}
            >
              {#each ROLES as [valeur, libelle] (valeur)}<option value={valeur}>{libelle}</option>{/each}
            </select>
          </td>
          <td>
            <div class="quota">
              {#if c.limite !== null}
                <div
                  class="jauge"
                  class:alerte={part(c) > 0.8}
                  role="meter"
                  aria-label="Quota de {c.nom}"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={Math.round(part(c) * 100)}
                >
                  <i style:--p={part(c)}></i>
                </div>
                <small><span>{taille(c.utilise)}</span><span>{taille(c.limite)}{c.quota === null ? ' (défaut)' : ''}</span></small>
              {:else}
                <small><span>{taille(c.utilise)} · illimité</span></small>
              {/if}
            </div>
          </td>
          <td>
            {#if c.totp}<span class="pastille ok"><Icone nom="bouclier" />Activée</span>{:else}<span class="pastille neutre">Non</span>{/if}
          </td>
          <td class="discret" title={c.derniereConnexion ? dateLongue(c.derniereConnexion) : undefined}>
            {c.derniereConnexion ? date(c.derniereConnexion) : 'Jamais'}
          </td>
          <td>
            <button
              class="interrupteur"
              role="switch"
              aria-checked={c.actif}
              aria-label="Compte de {c.nom} actif"
              disabled={moi}
              title={moi ? 'Vous ne pouvez pas désactiver votre propre compte' : undefined}
              onclick={() => basculerActif(c)}
            ></button>
          </td>
          <td>
            <button class="btn-icone" aria-label="Actions sur le compte de {c.nom}" aria-haspopup="menu" onclick={(e) => menu(c, e)}
              ><Icone nom="points" /></button
            >
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
