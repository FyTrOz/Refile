// Envoi de fichiers du bureau vers un dossier, par le protocole tus : par
// morceaux, repris après une coupure (même après un rechargement de la page,
// le navigateur se souvient de l'adresse de l'envoi). Les dossiers glissés
// sont recréés avec leur arborescence.

import { api, jetonCsrfActuel } from './api.js';
import { annoncer, majToast, retirerToast, session, toast, toastErreur } from './etat.svelte.js';
import { ex } from './explorateur.svelte.js';
import { effacer, nomLieu, rafraichirQuota } from './fichiers.svelte.js';
import { compte, taille } from './format.js';

/** Envois simultanés. */
const PARALLELES = 3;

/** @typedef {{ fichier: File, dossier: string }} AEnvoyer  `dossier` : chemin relatif (« Photos/Noël »), '' à la racine du dépôt */

/** Envois en cours, pour prévenir avant de quitter la page. */
export const envois = $state({ actifs: 0 });

addEventListener('beforeunload', (e) => {
  if (envois.actifs > 0) e.preventDefault();
});

/* ---------- Lecture d'un dépôt ---------- */

/**
 * Lit un dépôt du bureau : fichiers et dossiers (parcourus en entier).
 * À appeler pendant l'événement drop : les entrées ne sont lisibles qu'à ce moment.
 * @param {DataTransfer} dt
 * @returns {Promise<{ fichiers: AEnvoyer[], dossiers: string[] }>}
 */
export async function lireDepot(dt) {
  /** @type {any[]} */
  const entrees = [];
  /** @type {File[]} */
  const simples = [];
  for (const item of dt.items ?? []) {
    if (item.kind !== 'file') continue;
    const entree = /** @type {any} */ (item).webkitGetAsEntry?.();
    if (entree) entrees.push(entree);
    else {
      const f = item.getAsFile();
      if (f) simples.push(f);
    }
  }
  if (entrees.length === 0 && simples.length === 0) return { fichiers: [...dt.files].map((fichier) => ({ fichier, dossier: '' })), dossiers: [] };
  /** @type {AEnvoyer[]} */
  const fichiers = simples.map((fichier) => ({ fichier, dossier: '' }));
  /** @type {string[]} */
  const dossiers = [];
  await Promise.all(entrees.map((e) => parcourir(e, '', fichiers, dossiers)));
  return { fichiers, dossiers };
}

/**
 * @param {any} entree FileSystemEntry
 * @param {string} dossier
 * @param {AEnvoyer[]} fichiers
 * @param {string[]} dossiers
 */
async function parcourir(entree, dossier, fichiers, dossiers) {
  if (entree.isFile) {
    const fichier = await new Promise((resoudre, rejeter) => entree.file(resoudre, rejeter));
    fichiers.push({ fichier, dossier });
    return;
  }
  if (!entree.isDirectory) return;
  const chemin = dossier ? `${dossier}/${entree.name}` : entree.name;
  dossiers.push(chemin);
  const lecteur = entree.createReader();
  // readEntries rend les entrées par lots : on lit jusqu'à un lot vide.
  for (;;) {
    /** @type {any[]} */
    const lot = await new Promise((resoudre, rejeter) => lecteur.readEntries(resoudre, rejeter));
    if (lot.length === 0) break;
    await Promise.all(lot.map((e) => parcourir(e, chemin, fichiers, dossiers)));
  }
}

/* ---------- Envoi ---------- */

/** @param {any} erreur */
function messageDe(erreur) {
  const reponse = erreur?.originalResponse;
  if (reponse) {
    try {
      const corps = JSON.parse(reponse.getBody());
      if (typeof corps?.erreur === 'string') return corps.erreur;
    } catch {
      // Corps illisible.
    }
    return `Erreur ${reponse.getStatus()}`;
  }
  return 'Connexion perdue pendant l’envoi.';
}

/**
 * Envoie des fichiers (et crée les dossiers) dans un dossier du serveur.
 * @param {AEnvoyer[]} fichiers
 * @param {string[]} dossiers chemins relatifs des dossiers à créer
 * @param {{ racine: string, chemin: string }} dest
 */
export async function envoyer(fichiers, dossiers, dest) {
  if (fichiers.length === 0 && dossiers.length === 0) return;
  const nomDest = nomLieu(dest);
  const max = session.envoi.tailleMax;
  const tropGros = max ? fichiers.filter((f) => f.fichier.size > max) : [];
  const liste = max ? fichiers.filter((f) => f.fichier.size <= max) : fichiers;
  if (tropGros.length > 0) {
    toast(`${compte(tropGros.length, 'fichier dépasse', 'fichiers dépassent')} la taille permise (${taille(max)})`, {
      ico: 'alerte',
      sous: tropGros.slice(0, 3).map((f) => f.fichier.name).join(', '),
    });
  }

  const total = liste.reduce((s, f) => s + f.fichier.size, 0);
  const texte = `Envoi de ${compte(liste.length, 'fichier')} dans « ${nomDest} »`;
  /** Envois en cours, chacun avec de quoi l'arrêter. */
  // Variables locales, sans réactivité : SvelteSet/SvelteMap seraient inutiles ici.
  /** @type {Set<{ arreter: () => void }>} */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const enCours = new Set();
  let arrete = false;
  const idToast = toast(texte, {
    ico: 'envoi',
    sous: `0 % · ${taille(total)}`,
    progres: 0,
    persistant: true,
    action: {
      libelle: 'Arrêter',
      faire: () => {
        arrete = true;
        for (const t of enCours) t.arreter();
      },
    },
  });
  envois.actifs += 1;

  /** Chemins créés au premier niveau du dépôt (pour « Annuler » et la sélection). */
  /** @type {{ racine: string, chemin: string, nom: string }[]} */
  const crees = [];
  /** @type {string[]} */
  const erreurs = [];
  let envoyes = 0;

  try {
    // 1. Dossiers, du moins profond au plus profond ; un nom pris au premier niveau devient « Photos (2) ».
    /** @type {Record<string, string>} */
    // Sans prototype : un dossier nommé « constructor » ne doit rien trouver d'hérité.
    const correspondance = /** @type {Record<string, string>} */ (Object.create(null));
    correspondance[''] = dest.chemin;
    const uniques = dossiers.filter((d, i) => dossiers.indexOf(d) === i);
    for (const relatif of uniques.sort((a, b) => a.split('/').length - b.split('/').length)) {
      if (arrete) break;
      const i = relatif.lastIndexOf('/');
      const parent = correspondance[i < 0 ? '' : relatif.slice(0, i)];
      if (parent === undefined) continue;
      try {
        const { element } = await api('/dossier/creer', {
          methode: 'POST',
          corps: { racine: dest.racine, chemin: parent, nom: relatif.slice(i + 1), libre: true },
        });
        correspondance[relatif] = element.chemin;
        if (i < 0) crees.push(element);
      } catch (erreur) {
        erreurs.push(/** @type {Error} */ (erreur).message);
      }
    }

    // 2. Fichiers, quelques-uns à la fois.
    const { Upload } = await import('tus-js-client');
    /** @type {number[]} */
    const recus = liste.map(() => 0);
    const majProgression = () => {
      const fait = recus.reduce((s, n) => s + n, 0);
      const p = total > 0 ? fait / total : envoyes / Math.max(1, liste.length);
      majToast(idToast, { progres: p, sous: `${Math.floor(p * 100)} % · ${taille(fait)} sur ${taille(total)}` });
    };

    let suivant = 0;
    const ouvrier = async () => {
      while (!arrete && suivant < liste.length) {
        const k = suivant;
        suivant += 1;
        const { fichier, dossier } = liste[k];
        const cheminDossier = correspondance[dossier];
        if (cheminDossier === undefined) continue;
        try {
          const chemin = await envoyerUn(Upload, fichier, dest.racine, cheminDossier, enCours, (n) => {
            recus[k] = n;
            majProgression();
          });
          envoyes += 1;
          if (dossier === '' && chemin) crees.push({ racine: dest.racine, chemin, nom: chemin.slice(chemin.lastIndexOf('/') + 1) });
        } catch (erreur) {
          if (!arrete) erreurs.push(`${fichier.name} : ${messageDe(erreur)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLELES, liste.length) }, ouvrier));
  } catch (erreur) {
    toastErreur(erreur);
  } finally {
    envois.actifs -= 1;
    retirerToast(idToast);
  }

  const ici = dest.racine === ex.racine && dest.chemin === ex.chemin && !ex.recherche.active;
  if (ici) await ex.actualiser({ noms: crees.map((c) => c.nom) });
  rafraichirQuota();

  if (arrete) {
    toast('Envoi arrêté', {
      ico: 'pause',
      sous: envoyes > 0 ? `${compte(envoyes, 'fichier déjà envoyé reste', 'fichiers déjà envoyés restent')} dans « ${nomDest} ».` : undefined,
    });
    return;
  }
  if (erreurs.length > 0) {
    toast(`${compte(erreurs.length, 'envoi a échoué', 'envois ont échoué')}`, { ico: 'alerte', sous: erreurs[0], duree: 8000 });
  }
  if (envoyes > 0 || crees.length > 0) {
    const n = envoyes;
    toast(`${compte(n, 'fichier envoyé', 'fichiers envoyés')} dans « ${nomDest} »`, {
      ico: 'envoi',
      action: { libelle: 'Annuler', faire: () => effacer(crees) },
    });
    annoncer(`${n} fichier${n > 1 ? 's' : ''} envoyé${n > 1 ? 's' : ''}`);
  }
}

/**
 * Un fichier : reprend un envoi interrompu s'il en existe un, sinon le crée.
 * Rend le chemin final (le serveur a pu ajouter « (2) » au nom).
 * @param {typeof import('tus-js-client').Upload} Upload
 * @param {File} fichier
 * @param {string} racine
 * @param {string} dossier
 * @param {Set<{ arreter: () => void }>} enCours
 * @param {(octets: number) => void} progression
 * @returns {Promise<string | null>}
 */
async function envoyerUn(Upload, fichier, racine, dossier, enCours, progression) {
  return new Promise((resoudre, rejeter) => {
    // abort() n'appelle ni onSuccess ni onError : l'arrêt rejette lui-même la promesse.
    const tache = {
      arreter: () => {
        enCours.delete(tache);
        envoi.abort(true).catch(() => {});
        rejeter(new Error('Envoi arrêté.'));
      },
    };
    const envoi = new Upload(fichier, {
      endpoint: `${location.origin}/api/televersements`,
      chunkSize: session.envoi.morceau,
      retryDelays: [0, 1000, 3000, 6000, 12000, 20000],
      metadata: { racine, dossier, nom: fichier.name, modifie: String(fichier.lastModified || Date.now()) },
      // Un même fichier vers un autre dossier est un autre envoi.
      fingerprint: async (f) => ['refile', racine, dossier, f.name, f.type, f.size, f.lastModified].join('|'),
      storeFingerprintForResuming: true,
      removeFingerprintOnSuccess: true,
      onBeforeRequest: (req) => req.setHeader('x-csrf-token', jetonCsrfActuel() ?? ''),
      onShouldRetry: (erreur) => {
        const statut = erreur.originalResponse?.getStatus() ?? 0;
        return statut === 0 || statut >= 500 || statut === 409 || statut === 423;
      },
      onProgress: (envoye) => progression(envoye),
      onSuccess: ({ lastResponse }) => {
        enCours.delete(tache);
        progression(fichier.size);
        const chemin = lastResponse.getHeader('Refile-Chemin');
        resoudre(chemin ? decodeURIComponent(chemin) : null);
      },
      onError: (erreur) => {
        enCours.delete(tache);
        rejeter(erreur);
      },
    });
    enCours.add(tache);
    envoi
      .findPreviousUploads()
      .then((precedents) => {
        if (precedents.length > 0) envoi.resumeFromPreviousUpload(precedents[0]);
        envoi.start();
      })
      .catch(() => envoi.start());
  });
}

/* ---------- Choisir des fichiers (bouton « Envoyer ici ») ---------- */

/** @type {HTMLInputElement | null} */
let champ = null;

/** Ouvre le sélecteur de fichiers du système, puis envoie dans le dossier ouvert. */
export function choisirEtEnvoyer() {
  if (!ex.racine || ex.recherche.active) return;
  const dest = { racine: ex.racine, chemin: ex.chemin };
  if (!champ) {
    champ = document.createElement('input');
    champ.type = 'file';
    champ.multiple = true;
    champ.hidden = true;
    champ.setAttribute('aria-hidden', 'true');
    champ.tabIndex = -1;
    document.body.append(champ);
  }
  const c = champ;
  c.value = '';
  c.onchange = () => {
    const fichiers = [...(c.files ?? [])].map((fichier) => ({ fichier, dossier: '' }));
    if (fichiers.length > 0) envoyer(fichiers, [], dest);
  };
  c.click();
}
