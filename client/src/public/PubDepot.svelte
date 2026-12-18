<script>
  import { jetonCsrfActuel } from '../lib/api.js';
  import { lireDepot } from '../lib/envois.svelte.js';
  import { annoncer } from '../lib/etat.svelte.js';
  import { compte, taille } from '../lib/format.js';
  import Avatar from '../composants/Avatar.svelte';
  import Icone from '../composants/Icone.svelte';
  import Vignette from '../composants/Vignette.svelte';

  /**
   * Demande File-moi : le visiteur dépose des fichiers sans compte. Chaque
   * fichier part tout de suite (tus, reprise après coupure) et se range
   * dans le dossier choisi par l'auteur. Le visiteur ne voit que ses dépôts.
   * @type {{ partage: any, jeton: string, echouer: (statut: number, message: string) => void }}
   */
  let { partage, jeton, echouer } = $props();

  /**
   * @typedef {{ cle: number, nom: string, taille: number, envoye: number,
   *   etat: 'attente' | 'envoi' | 'fini' | 'erreur', erreur?: string, coupure?: boolean, rangeComme?: string }} Depot
   */
  /** @type {Depot[]} */
  let depots = $state([]);
  let survol = $state(false);
  let merci = $state(false);
  /** @type {HTMLInputElement | undefined} */
  let champ = $state();
  let cle = 1;
  let actifs = 0;
  /** @type {Map<number, File>} */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- registre interne, jamais affiché.
  const fichiers = new Map();

  const prenom = $derived(String(partage.auteur).split(/\s+/)[0]);
  const enCours = $derived(depots.filter((d) => d.etat === 'attente' || d.etat === 'envoi').length);
  const recus = $derived(depots.filter((d) => d.etat === 'fini').length);
  /** @param {number} ms */
  const jour = (ms) => new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

  /** @param {File[]} liste */
  function ajouter(liste) {
    merci = false;
    for (const f of liste) {
      const c = cle++;
      const trop = partage.tailleMax !== null && f.size > partage.tailleMax;
      depots.push({ cle: c, nom: f.name, taille: f.size, envoye: 0, etat: trop ? 'erreur' : 'attente', erreur: trop ? `Trop volumineux (max ${taille(partage.tailleMax)})` : undefined });
      if (!trop) fichiers.set(c, f);
    }
    annoncer(`${compte(liste.length, 'fichier')} en route`);
    lancer();
  }

  /** @param {number} c */
  const parCle = (c) => depots.find((d) => d.cle === c);

  async function lancer() {
    const { Upload } = await import('tus-js-client');
    while (actifs < 3) {
      const d = depots.find((x) => x.etat === 'attente');
      if (!d) break;
      actifs += 1;
      envoyer(Upload, d).finally(() => {
        actifs -= 1;
        lancer();
      });
    }
  }

  /** @param {any} erreur */
  function messageDe(erreur) {
    const reponse = erreur?.originalResponse;
    if (!reponse) return 'Connexion perdue.';
    if (reponse.getStatus() === 410) echouer(410, 'Cette demande vient de se fermer.');
    try {
      const corps = JSON.parse(reponse.getBody());
      if (typeof corps?.erreur === 'string') return corps.erreur;
    } catch {
      // Corps illisible.
    }
    return `Erreur ${reponse.getStatus()}`;
  }

  /**
   * @param {typeof import('tus-js-client').Upload} Upload
   * @param {Depot} d
   */
  function envoyer(Upload, d) {
    const fichier = fichiers.get(d.cle);
    if (!fichier) return Promise.resolve();
    d.etat = 'envoi';
    return new Promise((resoudre) => {
      const envoi = new Upload(fichier, {
        endpoint: `${location.origin}/api/public/${jeton}/televersements`,
        chunkSize: partage.morceau,
        retryDelays: [0, 1000, 3000, 6000, 12000, 20000],
        metadata: { nom: fichier.name, modifie: String(fichier.lastModified || Date.now()) },
        fingerprint: async (f) => ['refile-depot', jeton, f.name, f.type, f.size, f.lastModified].join('|'),
        storeFingerprintForResuming: true,
        removeFingerprintOnSuccess: true,
        onBeforeRequest: (req) => req.setHeader('x-csrf-token', jetonCsrfActuel() ?? ''),
        onShouldRetry: (erreur) => {
          const statut = erreur.originalResponse?.getStatus() ?? 0;
          const relance = statut === 0 || statut >= 500 || statut === 409 || statut === 423;
          const x = parCle(d.cle);
          if (x && relance) x.coupure = true;
          return relance;
        },
        onProgress: (envoye) => {
          const x = parCle(d.cle);
          if (x) {
            x.envoye = envoye;
            x.coupure = false;
          }
        },
        onSuccess: ({ lastResponse }) => {
          const x = parCle(d.cle);
          if (x) {
            x.etat = 'fini';
            x.envoye = x.taille;
            const nom = lastResponse.getHeader('Refile-Nom');
            if (nom && decodeURIComponent(nom) !== x.nom) x.rangeComme = decodeURIComponent(nom);
          }
          fichiers.delete(d.cle);
          resoudre(undefined);
        },
        onError: (erreur) => {
          const x = parCle(d.cle);
          if (x) {
            x.etat = 'erreur';
            x.erreur = messageDe(erreur);
          }
          resoudre(undefined);
        },
      });
      envoi
        .findPreviousUploads()
        .then((precedents) => {
          if (precedents.length > 0) envoi.resumeFromPreviousUpload(precedents[0]);
          envoi.start();
        })
        .catch(() => envoi.start());
    });
  }

  /** @param {Depot} d */
  function reessayer(d) {
    if (!fichiers.has(d.cle)) return;
    d.etat = 'attente';
    d.erreur = undefined;
    lancer();
  }

  /** @param {DragEvent} ev */
  async function deposer(ev) {
    ev.preventDefault();
    survol = false;
    if (!ev.dataTransfer) return;
    const { fichiers: lus } = await lireDepot(ev.dataTransfer);
    ajouter(lus.map((f) => f.fichier));
  }

  /** @param {DragEvent} ev */
  function passage(ev) {
    if (!ev.dataTransfer?.types.includes('Files')) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
    survol = true;
  }

  /** @param {Depot} d */
  function etatDe(d) {
    if (d.etat === 'fini') return d.rangeComme ? `Reçu · rangé sous « ${d.rangeComme} »` : `${taille(d.taille)} · reçu`;
    if (d.etat === 'erreur') return d.erreur ?? 'Échec';
    if (d.coupure) return 'Connexion perdue, reprise automatique…';
    if (d.etat === 'attente') return `En attente · ${taille(d.taille)}`;
    return `${taille(d.envoye)} sur ${taille(d.taille)}`;
  }
</script>

<svelte:window ondragover={(ev) => ev.preventDefault()} ondrop={(ev) => ev.preventDefault()} />

<input
  bind:this={champ}
  type="file"
  multiple
  hidden
  aria-hidden="true"
  tabindex="-1"
  onchange={(ev) => {
    const c = /** @type {HTMLInputElement} */ (ev.currentTarget);
    ajouter([...(c.files ?? [])]);
    c.value = '';
  }}
/>

{#if merci}
  <section class="dest-scene dest-scene-seule" aria-labelledby="dest-titre">
    <div class="depot-merci">
      <span class="fin-badge"><Icone nom="coche" /></span>
      <h1 id="dest-titre">Merci, c'est déposé !</h1>
      <p class="histo-sous">{compte(recus, 'fichier')} rangé{recus > 1 ? 's' : ''} chez {prenom}. Vous pouvez fermer cette page.</p>
      <button type="button" class="btn" onclick={() => ((merci = false), (depots = depots.filter((d) => d.etat !== 'fini')))}
        ><Icone nom="plus" />Déposer d'autres fichiers</button
      >
    </div>
  </section>
{:else}
  <section class="dest-scene" aria-labelledby="dest-titre">
    <div class="dest-intro">
      <div class="dest-de">
        <Avatar nom={partage.auteur} />
        <div><b>{partage.auteur}</b>vous demande des fichiers</div>
      </div>
      <h1 id="dest-titre">{partage.titre}<span class="doux">.</span></h1>
      {#if partage.message}<blockquote class="dest-mot">{partage.message}<cite>{prenom}</cite></blockquote>{/if}
      <div class="dest-faits">
        <span><Icone nom="archive" />{#if partage.tailleMax}Jusqu'à&nbsp;<strong>{taille(partage.tailleMax)}</strong>&nbsp;par fichier{:else}Sans limite de taille{/if}</span>
        {#if partage.expire}<span><Icone nom="horloge" />Ouvert jusqu'au&nbsp;<strong>{jour(partage.expire)}</strong></span>{/if}
        <span><Icone nom="cadenas" />Vous ne voyez pas les dépôts des autres</span>
      </div>
    </div>
    <div class="depot-cote">
      <div class="depot-grande" class:survol role="group" aria-label="Zone de dépôt" ondragover={passage} ondragleave={() => (survol = false)} ondrop={deposer}>
        <Icone nom="envoi" /><strong>Glissez vos fichiers ici</strong><span>photos, vidéos, documents : tout ce que vous voulez</span>
        <button type="button" class="btn btn-accent" onclick={() => champ?.click()}><Icone nom="plus" />Choisir des fichiers</button>
      </div>
      {#if depots.length > 0}
        <ul class="envoi-liste" aria-label="Vos dépôts">
          {#each depots as d (d.cle)}
            <li class="envoi-el" class:fini={d.etat === 'fini'} class:coupure={d.coupure}>
              <Vignette element={{ racine: '', chemin: '', nom: d.nom, dossier: false }} miniature={false} />
              <b title={d.nom}>{d.nom}</b>
              <small class:ok={d.etat === 'fini'} class:alerte={d.etat === 'erreur' || d.coupure}>{etatDe(d)}</small>
              <span class="gestes">
                {#if d.etat === 'erreur' && fichiers.has(d.cle)}
                  <button type="button" class="btn-icone" aria-label="Réessayer {d.nom}" onclick={() => reessayer(d)}><Icone nom="regenerer" /></button>
                {/if}
              </span>
              <span class="barre-p" aria-hidden="true"><i style:transform="scaleX({d.etat === 'fini' ? 1 : d.envoye / Math.max(1, d.taille)})"></i></span>
            </li>
          {/each}
        </ul>
        <button type="button" class="btn btn-accent btn-l depot-fin" disabled={enCours > 0 || recus === 0} onclick={() => (merci = true)}
          ><Icone nom="coche" />{enCours > 0 ? `Envoi en cours (${enCours})…` : "C'est tout"}</button
        >
      {/if}
    </div>
  </section>
{/if}
