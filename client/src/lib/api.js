// Appels à l'API : JSON, jeton CSRF sur toute requête qui modifie, erreurs
// lisibles. Le jeton est renouvelé à chaque réponse qui en porte un.

let jetonCsrf = null;
const surSessionPerdue = new Set();

export class ErreurApi extends Error {
  /**
   * @param {string} message
   * @param {number} statut
   * @param {any} donnees
   */
  constructor(message, statut, donnees) {
    super(message);
    this.name = 'ErreurApi';
    this.statut = statut;
    this.donnees = donnees;
  }
}

/** @param {() => void} rappel */
export function quandSessionPerdue(rappel) {
  surSessionPerdue.add(rappel);
  return () => surSessionPerdue.delete(rappel);
}

/** @param {string | null} jeton */
export function definirCsrf(jeton) {
  jetonCsrf = jeton;
}

/** Jeton courant, pour les requêtes qui ne passent pas par api() (envois tus). */
export const jetonCsrfActuel = () => jetonCsrf;

/**
 * @param {string} chemin  adresse sous /api (« /dossier?racine=… »)
 * @param {{ methode?: string, corps?: any, signal?: AbortSignal }} [options]
 * @returns {Promise<any>}
 */
export async function api(chemin, { methode = 'GET', corps, signal } = {}) {
  /** @type {Record<string, string>} */
  const entetes = { accept: 'application/json' };
  if (corps !== undefined) entetes['content-type'] = 'application/json';
  if (methode !== 'GET' && jetonCsrf) entetes['x-csrf-token'] = jetonCsrf;
  let reponse;
  try {
    reponse = await fetch(`/api${chemin}`, {
      method: methode,
      headers: entetes,
      body: corps === undefined ? undefined : JSON.stringify(corps),
      credentials: 'same-origin',
      signal,
    });
  } catch (erreur) {
    if (/** @type {Error} */ (erreur).name === 'AbortError') throw erreur;
    throw new ErreurApi('Serveur injoignable. Vérifiez votre connexion.', 0, null);
  }
  let donnees;
  try {
    donnees = await reponse.json();
  } catch {
    donnees = null;
  }
  if (donnees && typeof donnees.csrf === 'string') jetonCsrf = donnees.csrf;
  if (!reponse.ok) {
    if (reponse.status === 401 && donnees?.reconnexion) for (const rappel of surSessionPerdue) rappel();
    throw new ErreurApi(donnees?.erreur ?? `Erreur ${reponse.status}`, reponse.status, donnees);
  }
  return donnees;
}

const enc = encodeURIComponent;

/**
 * @param {string} racine
 * @param {string} chemin
 * @param {{ telecharger?: boolean }} [options]
 */
export function urlContenu(racine, chemin, { telecharger = false } = {}) {
  return `/api/contenu?racine=${enc(racine)}&chemin=${enc(chemin)}${telecharger ? '&telecharger=1' : ''}`;
}

/**
 * @param {string} racine
 * @param {string} chemin
 * @param {number | null | undefined} modifie
 * @param {number} [taille]
 */
export function urlMiniature(racine, chemin, modifie, taille = 256) {
  return `/api/miniature?racine=${enc(racine)}&chemin=${enc(chemin)}&taille=${taille}&v=${modifie ?? 0}`;
}

/**
 * Image d'une vidéo : miniature par défaut, ou à l'instant `t` (s).
 * @param {string} racine @param {string} chemin @param {number | null | undefined} modifie
 * @param {{ t?: number | null, taille?: number }} [options]
 */
export function urlImageMedia(racine, chemin, modifie, { t = null, taille = 256 } = {}) {
  // « r » : version des images du serveur, pour ne pas garder d'anciennes images en cache.
  return `/api/media/image?racine=${enc(racine)}&chemin=${enc(chemin)}&taille=${taille}${t === null ? '' : `&t=${Math.round(t)}`}&v=${modifie ?? 0}&r=2`;
}

/**
 * Flux converti (son AAC) à partir de `debut` (s), avec la piste son `piste`.
 * `convertir` : image réencodée en H.264 (le navigateur ne décode pas l'original).
 * @param {string} racine @param {string} chemin @param {{ debut?: number, piste?: number | null, convertir?: boolean }} [options]
 */
export function urlFlux(racine, chemin, { debut = 0, piste = null, convertir = false } = {}) {
  return `/api/media/flux?racine=${enc(racine)}&chemin=${enc(chemin)}&debut=${Math.max(0, Math.floor(debut))}${piste === null ? '' : `&piste=${piste}`}${convertir ? '&video=convertir' : ''}`;
}

/** Lance un téléchargement par le navigateur (gestionnaire de téléchargements, pas de mémoire). */
export function telechargerUrl(url, nom = '') {
  const a = document.createElement('a');
  a.href = url;
  if (nom) a.download = nom;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}
