// Transfert façon WeTransfer : les fichiers de l'appareil partent tout de
// suite (tus, par morceaux, repris après une coupure), ceux du serveur sont
// copiés côté serveur. Le transfert reste un brouillon jusqu'à « Refiler » :
// il devient alors un lien, envoyé par e-mail si on a donné des adresses.
// L'état vit hors du dialogue : le fermer n'interrompt pas les envois.

import { api, jetonCsrfActuel } from './api.js';
import { envois } from './envois.svelte.js';
import { annoncer, session, toast, toastErreur } from './etat.svelte.js';
import { rafraichirQuota } from './fichiers.svelte.js';
import { noterPartage } from './partages.svelte.js';

const PARALLELES = 3;
const JOUR = 86_400_000;

/**
 * @typedef {{ cle: number, nom: string, taille: number, envoye: number, local: boolean,
 *   etat: 'attente' | 'envoi' | 'pause' | 'fini' | 'erreur', erreur?: string, id?: number, coupure?: boolean }} FichierTransfert
 */

let cleSuivante = 1;
/** Fichiers de l'appareil et leur envoi tus (hors état réactif). */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- registre interne, jamais affiché.
const registre = new Map();

export const transfert = $state({
  /** @type {number | null} brouillon côté serveur */
  id: null,
  /** @type {FichierTransfert[]} */
  fichiers: [],
  /** @type {string[]} */
  emails: [],
  titre: '',
  message: '',
  jours: 7,
  protege: false,
  motDePasse: '',
  /** « Refiler » demandé pendant l'envoi : part dès la fin. */
  demande: false,
  enCours: false,
  /** @type {import('./partages.svelte.js').Partage | null} */
  resultat: null,
  /** @type {string | null} */
  erreur: null,
});

export const totalTransfert = () => transfert.fichiers.reduce((s, f) => s + f.taille, 0);
export const envoyeTransfert = () => transfert.fichiers.reduce((s, f) => s + (f.etat === 'fini' ? f.taille : f.envoye), 0);
export const restants = () => transfert.fichiers.filter((f) => f.etat !== 'fini' && f.etat !== 'erreur').length;

async function assurerBrouillon() {
  if (transfert.id !== null) return transfert.id;
  const r = await api('/transferts', { methode: 'POST', corps: {} });
  transfert.id = r.id;
  return r.id;
}

/** @param {number} cle */
const parCle = (cle) => transfert.fichiers.find((f) => f.cle === cle);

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
  return 'Connexion perdue.';
}

/** Fichiers de l'appareil : ajoutés et envoyés aussitôt. @param {File[]} liste */
export async function ajouterLocaux(liste) {
  if (liste.length === 0) return;
  transfert.resultat = null;
  const max = session.envoi.tailleMax;
  for (const fichier of liste) {
    const cle = cleSuivante++;
    const trop = max !== null && fichier.size > max;
    transfert.fichiers.push({
      cle,
      nom: fichier.name,
      taille: fichier.size,
      envoye: 0,
      local: true,
      etat: trop ? 'erreur' : 'attente',
      erreur: trop ? 'Trop volumineux' : undefined,
    });
    if (!trop) registre.set(cle, { fichier, envoi: null });
  }
  annoncer(`${liste.length} fichier${liste.length > 1 ? 's' : ''} ajouté${liste.length > 1 ? 's' : ''} au transfert`);
  try {
    await assurerBrouillon();
  } catch (erreur) {
    toastErreur(erreur);
    return;
  }
  lancer();
}

/** Fichiers et dossiers du serveur : copiés dans le transfert. @param {{ racine: string, chemin: string }[]} lot */
export async function ajouterServeur(lot) {
  if (lot.length === 0) return;
  transfert.resultat = null;
  try {
    const id = await assurerBrouillon();
    const r = await api(`/transferts/${id}/elements`, { methode: 'POST', corps: { elements: lot.map(({ racine, chemin }) => ({ racine, chemin })) } });
    fusionner(r.fichiers);
    rafraichirQuota();
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/** Ajoute les fichiers du serveur pas encore connus. @param {{ id: number, nom: string, taille: number }[]} liste */
function fusionner(liste) {
  const connus = new Set(transfert.fichiers.map((f) => f.id).filter((id) => id !== undefined));
  for (const f of liste) {
    if (connus.has(f.id)) continue;
    transfert.fichiers.push({ cle: cleSuivante++, nom: f.nom, taille: f.taille, envoye: f.taille, local: false, etat: 'fini', id: f.id });
  }
}

let actifs = 0;

/** Démarre les envois en attente, quelques-uns à la fois. */
async function lancer() {
  const { Upload } = await import('tus-js-client');
  while (actifs < PARALLELES) {
    const f = transfert.fichiers.find((x) => x.etat === 'attente');
    if (!f) break;
    actifs += 1;
    if (actifs === 1) envois.actifs += 1;
    transfert.enCours = true;
    envoyerUn(Upload, f).finally(() => {
      actifs -= 1;
      if (actifs === 0) {
        envois.actifs -= 1;
        transfert.enCours = false;
        rafraichirQuota();
        if (transfert.demande && restants() === 0) finaliser();
      }
      lancer();
    });
  }
}

/**
 * @param {typeof import('tus-js-client').Upload} Upload
 * @param {FichierTransfert} f
 */
function envoyerUn(Upload, f) {
  const entree = registre.get(f.cle);
  if (!entree || transfert.id === null) return Promise.resolve();
  const id = transfert.id;
  f.etat = 'envoi';
  return new Promise((resoudre) => {
    const envoi = new Upload(entree.fichier, {
      endpoint: `${location.origin}/api/televersements`,
      chunkSize: session.envoi.morceau,
      retryDelays: [0, 1000, 3000, 6000, 12000, 20000],
      metadata: { transfert: String(id), nom: entree.fichier.name, modifie: String(entree.fichier.lastModified || Date.now()) },
      fingerprint: async (fi) => ['refile-transfert', id, fi.name, fi.type, fi.size, fi.lastModified].join('|'),
      storeFingerprintForResuming: true,
      removeFingerprintOnSuccess: true,
      onBeforeRequest: (req) => req.setHeader('x-csrf-token', jetonCsrfActuel() ?? ''),
      onShouldRetry: (erreur) => {
        const statut = erreur.originalResponse?.getStatus() ?? 0;
        const relance = statut === 0 || statut >= 500 || statut === 409 || statut === 423;
        const x = parCle(f.cle);
        if (x && relance) x.coupure = true;
        return relance;
      },
      onProgress: (envoye) => {
        const x = parCle(f.cle);
        if (x) {
          x.envoye = envoye;
          x.coupure = false;
        }
      },
      onSuccess: ({ lastResponse }) => {
        const x = parCle(f.cle);
        if (x) {
          x.etat = 'fini';
          x.envoye = x.taille;
          const fid = Number(lastResponse.getHeader('Refile-Fichier'));
          if (Number.isSafeInteger(fid)) x.id = fid;
        }
        registre.delete(f.cle);
        resoudre(undefined);
      },
      onError: (erreur) => {
        const x = parCle(f.cle);
        if (x) {
          x.etat = 'erreur';
          x.erreur = messageDe(erreur);
        }
        resoudre(undefined);
      },
    });
    entree.envoi = envoi;
    // abort() n'appelle ni onSuccess ni onError : la pause résout elle-même.
    entree.resoudre = resoudre;
    envoi
      .findPreviousUploads()
      .then((precedents) => {
        if (precedents.length > 0) envoi.resumeFromPreviousUpload(precedents[0]);
        envoi.start();
      })
      .catch(() => envoi.start());
  });
}

/** @param {FichierTransfert} f */
export function pause(f) {
  const entree = registre.get(f.cle);
  if (!entree?.envoi || f.etat !== 'envoi') return;
  entree.envoi.abort(false).catch(() => {});
  f.etat = 'pause';
  entree.resoudre?.();
}

/** @param {FichierTransfert} f */
export function reprendre(f) {
  if (f.etat !== 'pause' && f.etat !== 'erreur') return;
  if (!registre.has(f.cle)) return;
  f.etat = 'attente';
  f.erreur = undefined;
  lancer();
}

export function toutEnPause() {
  for (const f of transfert.fichiers) if (f.etat === 'envoi' || f.etat === 'attente') {
    if (f.etat === 'attente') f.etat = 'pause';
    else pause(f);
  }
}

export function toutReprendre() {
  for (const f of transfert.fichiers) if (f.etat === 'pause') f.etat = 'attente';
  lancer();
}

/** @param {FichierTransfert} f */
export async function retirer(f) {
  const entree = registre.get(f.cle);
  if (entree?.envoi && (f.etat === 'envoi' || f.etat === 'pause')) {
    await entree.envoi.abort(true).catch(() => {});
    entree.resoudre?.();
  }
  registre.delete(f.cle);
  if (f.id !== undefined && transfert.id !== null) {
    try {
      await api(`/transferts/${transfert.id}/fichiers/${f.id}`, { methode: 'DELETE' });
    } catch (erreur) {
      toastErreur(erreur);
      return;
    }
  }
  transfert.fichiers = transfert.fichiers.filter((x) => x.cle !== f.cle);
  rafraichirQuota();
}

/** « Refiler » : finalise, ou attend la fin des envois. */
export async function finaliser() {
  transfert.erreur = null;
  if (transfert.fichiers.filter((f) => f.etat === 'fini').length === 0 && restants() === 0) {
    transfert.erreur = 'Ajoutez au moins un fichier.';
    return;
  }
  if (transfert.protege && transfert.motDePasse.trim().length < 4) {
    transfert.erreur = 'Mot de passe : 4 caractères au moins.';
    return;
  }
  if (restants() > 0) {
    transfert.demande = true;
    if (transfert.fichiers.some((f) => f.etat === 'pause')) toutReprendre();
    return;
  }
  transfert.demande = false;
  try {
    const { partage } = await api(`/transferts/${transfert.id}/finaliser`, {
      methode: 'POST',
      corps: {
        titre: transfert.titre.trim() || undefined,
        message: transfert.message.trim() || undefined,
        emails: transfert.emails,
        motDePasse: transfert.protege ? transfert.motDePasse : undefined,
        expire: Date.now() + transfert.jours * JOUR,
      },
    });
    transfert.resultat = partage;
    noterPartage(partage);
    annoncer(`Transfert prêt. ${partage.emails.length > 0 ? 'E-mail en route.' : 'Lien prêt à copier.'}`);
    // Le brouillon est parti : un nouvel envoi en commencera un autre.
    transfert.id = null;
    transfert.fichiers = transfert.fichiers.filter((f) => f.etat === 'erreur');
    rafraichirQuota();
  } catch (erreur) {
    transfert.erreur = /** @type {Error} */ (erreur).message;
  }
}

/** Abandonne le brouillon : envois arrêtés, fichiers effacés du serveur. */
export async function abandonner() {
  for (const [, entree] of registre) {
    await entree.envoi?.abort(true).catch(() => {});
    entree.resoudre?.();
  }
  registre.clear();
  const id = transfert.id;
  nouveau();
  if (id !== null) {
    try {
      await api(`/transferts/${id}`, { methode: 'DELETE' });
      toast('Transfert abandonné', { ico: 'croix', sous: 'Les fichiers déjà envoyés sont effacés.' });
    } catch (erreur) {
      toastErreur(erreur);
    }
    rafraichirQuota();
  }
}

/** Repart d'un transfert vide. */
export function nouveau() {
  transfert.id = null;
  transfert.fichiers = [];
  transfert.emails = [];
  transfert.titre = '';
  transfert.message = '';
  transfert.jours = 7;
  transfert.protege = false;
  transfert.motDePasse = '';
  transfert.demande = false;
  transfert.resultat = null;
  transfert.erreur = null;
}
