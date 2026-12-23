// =============================================================================
// Refile : configuration lue dans l'environnement.
// Toutes les variables sont documentées dans .env.example.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RACINE_PROJET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// En développement, un fichier .env à la racine est chargé s'il existe.
// Dans Docker, les variables viennent du compose.
const fichierEnv = path.join(RACINE_PROJET, '.env');
if (fs.existsSync(fichierEnv) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(fichierEnv);
}

function texte(env, nom, defaut = '') {
  const valeur = env[nom];
  return valeur === undefined || valeur.trim() === '' ? defaut : valeur.trim();
}

function entier(env, nom, defaut, min = -Infinity) {
  const valeur = Number.parseInt(env[nom] ?? '', 10);
  return Number.isFinite(valeur) ? Math.max(min, valeur) : defaut;
}

const MO = 1024 * 1024;

function booleen(env, nom, defaut) {
  const valeur = texte(env, nom).toLowerCase();
  if (valeur === '') return defaut;
  return ['1', 'true', 'oui', 'yes'].includes(valeur);
}

/** « Médias » → « medias » : identifiant stable d'une racine, utilisé dans les URL et les droits. */
export function identifiantRacine(nom) {
  return nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Lit REFILE_RACINES : « Nom:/chemin:rw;Autre:/chemin:ro ».
 * Le mode est facultatif (lecture seule par défaut). Le chemin peut contenir
 * des « : » (chemins Windows en développement) : seuls le premier et le
 * dernier séparent le nom et le mode.
 */
export function lireRacines(brut) {
  const racines = [];
  const vus = new Set();
  for (const morceau of brut.split(';').map((m) => m.trim()).filter(Boolean)) {
    const premier = morceau.indexOf(':');
    if (premier <= 0) throw new Error(`REFILE_RACINES : « ${morceau} » doit avoir la forme Nom:/chemin[:ro|rw].`);
    const nom = morceau.slice(0, premier).trim();
    let reste = morceau.slice(premier + 1).trim();
    let mode = 'ro';
    const fin = reste.match(/:(ro|rw)$/i);
    if (fin) {
      mode = fin[1].toLowerCase();
      reste = reste.slice(0, -fin[0].length);
    }
    const id = identifiantRacine(nom);
    if (!id) throw new Error(`REFILE_RACINES : nom de racine invalide « ${nom} ».`);
    if (vus.has(id)) throw new Error(`REFILE_RACINES : deux racines portent l'identifiant « ${id} ».`);
    if (!path.isAbsolute(reste)) throw new Error(`REFILE_RACINES : le chemin de « ${nom} » doit être absolu.`);
    vus.add(id);
    racines.push({ id, nom, chemin: path.resolve(reste), lectureSeule: mode === 'ro' });
  }
  return racines;
}

export function chargerConfig(env = process.env) {
  const dossierDonnees = path.resolve(RACINE_PROJET, texte(env, 'REFILE_DOSSIER_DONNEES', 'data'));
  const port = entier(env, 'PORT', 3000);
  const urlPublique = texte(env, 'REFILE_URL_PUBLIQUE', `http://127.0.0.1:${port}`).replace(/\/+$/, '');
  const enProduction = env.NODE_ENV === 'production';

  return {
    enProduction,
    port,
    hote: texte(env, 'HOST', '127.0.0.1'),
    derriereProxy: booleen(env, 'REFILE_DERRIERE_PROXY', false),
    urlPublique,
    // Cookies Secure dès que l'adresse publique est en HTTPS.
    cookiesSecure: booleen(env, 'REFILE_COOKIES_SECURISES', urlPublique.startsWith('https://')),

    nomServeur: texte(env, 'REFILE_NOM_SERVEUR', 'Mon serveur'),
    version: texte(env, 'REFILE_VERSION', 'dev'),

    dossierDonnees,
    cheminBase: path.join(dossierDonnees, 'refile.db'),
    dossierMiniatures: path.join(dossierDonnees, 'miniatures'),
    dossierTransferts: path.join(dossierDonnees, 'transferts'),

    racines: lireRacines(texte(env, 'REFILE_RACINES')),
    montrerCaches: booleen(env, 'REFILE_MONTRER_CACHES', false),
    indexMinutes: entier(env, 'REFILE_INDEX_MINUTES', 60, 0),
    corbeilleJours: entier(env, 'REFILE_CORBEILLE_JOURS', 30, 1),

    envoi: {
      // Morceaux tus : sous la limite de taille de requête du reverse proxy.
      morceauOctets: entier(env, 'REFILE_ENVOI_MORCEAU_MO', 8, 1) * MO,
      // Taille maximale d'un fichier envoyé (0 = illimitée).
      tailleMax: entier(env, 'REFILE_ENVOI_TAILLE_MAX_MO', 0, 0) * MO || null,
    },
    partage: {
      // Durée de vie d'un transfert par défaut, et durée maximale qu'on peut choisir (jours).
      transfertJours: entier(env, 'REFILE_TRANSFERT_JOURS', 7, 1),
      transfertJoursMax: entier(env, 'REFILE_TRANSFERT_JOURS_MAX', 30, 1),
      // Requêtes par minute et par adresse IP sur les pages publiques.
      debitPublic: entier(env, 'REFILE_DEBIT_PUBLIC', 120, 10),
    },
    // E-mail facultatif (smtp(s)://utilisateur:mot-de-passe@hote:port). Sans lui, on copie le lien.
    smtp: {
      url: texte(env, 'REFILE_SMTP_URL'),
      expediteur: texte(env, 'REFILE_SMTP_EXPEDITEUR'),
    },
    // Quota des comptes non administrateurs sans quota propre (0 = illimité).
    quotaDefaut: entier(env, 'REFILE_QUOTA_DEFAUT_GO', 0, 0) * 1024 * MO || null,

    sessionSecret: texte(env, 'SESSION_SECRET'),
    sessionDureeJours: entier(env, 'SESSION_DUREE_JOURS', 30, 1),
    codeInstallation: texte(env, 'REFILE_CODE_INSTALLATION'),

    connexion: {
      // Échecs tolérés par identifiant avant blocage, et durée du blocage.
      essais: entier(env, 'REFILE_CONNEXION_ESSAIS', 5, 1),
      blocageMinutes: entier(env, 'REFILE_CONNEXION_BLOCAGE_MINUTES', 15, 1),
    },

    // Vidéo : ffmpeg et ffprobe (images des films, son converti). Vide = désactivé.
    ffmpeg: texte(env, 'REFILE_FFMPEG', 'ffmpeg') === 'non' ? '' : texte(env, 'REFILE_FFMPEG', 'ffmpeg'),
    ffprobe: texte(env, 'REFILE_FFPROBE', 'ffprobe'),
    // Lectures converties en même temps (chacune occupe un processus ffmpeg).
    conversionsMax: entier(env, 'REFILE_CONVERSIONS_MAX', 3, 1),

    journal: texte(env, 'REFILE_JOURNAL', 'info'),
  };
}

export function verifierConfig(config) {
  const erreurs = [];
  if (!config.sessionSecret) {
    if (config.enProduction) erreurs.push('SESSION_SECRET est obligatoire.');
  } else if (config.sessionSecret.length < 32) {
    erreurs.push('SESSION_SECRET doit faire au moins 32 caractères.');
  }
  if (config.racines.length === 0) {
    erreurs.push('REFILE_RACINES doit déclarer au moins une racine (Nom:/chemin:ro).');
  }
  if (erreurs.length > 0) {
    throw new Error(`Configuration invalide :\n  - ${erreurs.join('\n  - ')}\nVoir .env.example.`);
  }
}
