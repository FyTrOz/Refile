// Outils communs aux tests : arborescence temporaire, application en mémoire,
// client HTTP avec cookies, lecture du répertoire central d'un zip.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { creerApp, creerContexte } from '../src/app.js';
import { ouvrirBase } from '../src/base/connexion.js';
import { chargerConfig } from '../src/config.js';
import { hacher } from '../src/securite/mots-de-passe.js';

process.env.REFILE_JOURNAL = 'silence';

export const MDP = 'mot-de-passe-solide';

/** Crée des fichiers : { 'a/b.txt': 'contenu', 'vide/': null }. */
export function creerArbre(racine, arbre) {
  for (const [relatif, contenu] of Object.entries(arbre)) {
    const absolu = path.join(racine, ...relatif.split('/'));
    if (relatif.endsWith('/')) fs.mkdirSync(absolu, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(absolu), { recursive: true });
      fs.writeFileSync(absolu, contenu ?? '');
    }
  }
}

/** Lien symbolique de dossier : jonction sous Windows (pas de droit admin requis). */
export function lierDossier(cible, lien) {
  fs.symlinkSync(cible, lien, process.platform === 'win32' ? 'junction' : 'dir');
}

/** Lien symbolique de fichier, ou false si le système le refuse (Windows sans mode développeur). */
export function lierFichier(cible, lien) {
  try {
    fs.symlinkSync(cible, lien, 'file');
    return true;
  } catch (erreur) {
    if (erreur.code === 'EPERM') return false;
    throw erreur;
  }
}

export function dossierTemporaire() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'refile-test-'));
}

/**
 * Démarre une application de test. `env` complète la configuration.
 * Renvoie { url, ctx, fermer, tmp }.
 */
export async function demarrer(env = {}) {
  const tmp = dossierTemporaire();
  const config = chargerConfig({
    NODE_ENV: 'test',
    SESSION_SECRET: 'secret-de-test-suffisamment-long-pour-hkdf',
    REFILE_DOSSIER_DONNEES: path.join(tmp, 'donnees'),
    REFILE_RACINES: `Documents:${path.join(tmp, 'docs')}:rw;Médias:${path.join(tmp, 'medias')}:ro`,
    REFILE_INDEX_MINUTES: '0',
    ...env,
  });
  fs.mkdirSync(path.join(tmp, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'medias'), { recursive: true });
  const db = ouvrirBase(':memory:');
  const ctx = await creerContexte(config, db);
  const app = creerApp(ctx);
  const serveur = await new Promise((resoudre) => {
    const s = app.listen(0, '127.0.0.1', () => resoudre(s));
  });
  const url = `http://127.0.0.1:${serveur.address().port}`;
  return {
    url,
    ctx,
    tmp,
    db,
    async fermer() {
      await new Promise((r) => {
        serveur.closeAllConnections?.();
        serveur.close(r);
      });
      await ctx.index.arreter();
      db.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}

/** Crée un utilisateur directement en base. */
export async function creerUtilisateur(db, identifiant, role = 'utilisateur', mdp = MDP) {
  const r = db
    .prepare('INSERT INTO utilisateurs (identifiant, nom, hash_mdp, role, cree_le) VALUES (?, ?, ?, ?, ?)')
    .run(identifiant, identifiant, await hacher(mdp), role, Date.now());
  return Number(r.lastInsertRowid);
}

export function ajouterDroit(db, racine, chemin, sujetType, sujetId, droits) {
  db.prepare(
    `INSERT INTO droits (racine, chemin, sujet_type, sujet_id, lire, ecrire, supprimer, partager) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(racine, chemin, sujetType, sujetId, droits.lire ? 1 : 0, droits.ecrire ? 1 : 0, droits.supprimer ? 1 : 0, droits.partager ? 1 : 0);
}

/** Client HTTP qui garde ses cookies et son jeton CSRF. */
export function client(base) {
  const cookies = new Map();
  let csrf = null;

  /** `octets` : corps binaire envoyé tel quel (envois tus). */
  async function requete(methode, chemin, { corps, octets, entetes = {}, brut = false } = {}) {
    const h = { ...entetes };
    if (cookies.size > 0) h.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (corps !== undefined) h['content-type'] = 'application/json';
    if (csrf && !('x-csrf-token' in h) && methode !== 'GET') h['x-csrf-token'] = csrf;
    const reponse = await fetch(base + chemin, {
      method: methode,
      headers: h,
      body: octets ?? (corps === undefined ? undefined : JSON.stringify(corps)),
      redirect: 'manual',
    });
    for (const ligne of reponse.headers.getSetCookie()) {
      const [paire] = ligne.split(';');
      const i = paire.indexOf('=');
      const nom = paire.slice(0, i);
      const valeur = paire.slice(i + 1);
      if (valeur === '' || /max-age=0/i.test(ligne)) cookies.delete(nom);
      else cookies.set(nom, valeur);
    }
    if (brut) return reponse;
    const type = reponse.headers.get('content-type') ?? '';
    const donnees = type.includes('json') ? await reponse.json() : await reponse.text();
    if (donnees && typeof donnees === 'object' && typeof donnees.csrf === 'string') csrf = donnees.csrf;
    return { statut: reponse.status, donnees, entetes: reponse.headers };
  }

  return {
    cookies,
    get csrf() {
      return csrf;
    },
    set csrf(v) {
      csrf = v;
    },
    requete,
    get: (chemin, o) => requete('GET', chemin, o),
    post: (chemin, corps, o) => requete('POST', chemin, { ...o, corps }),
    async connecter(identifiant, mdp = MDP, extra = {}) {
      await requete('GET', '/api/session');
      return requete('POST', '/api/connexion', { corps: { identifiant, mot_de_passe: mdp, ...extra } });
    },
  };
}

/** Noms des entrées d'un zip, lus dans son répertoire central. */
export function entreesZip(tampon) {
  const fin = tampon.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (fin < 0) throw new Error('Pas de fin de répertoire central : zip invalide.');
  const total = tampon.readUInt16LE(fin + 10);
  let position = tampon.readUInt32LE(fin + 16);
  const noms = [];
  for (let i = 0; i < total; i += 1) {
    if (tampon.readUInt32LE(position) !== 0x02014b50) throw new Error('Entrée du répertoire central invalide.');
    const longueurNom = tampon.readUInt16LE(position + 28);
    const longueurExtra = tampon.readUInt16LE(position + 30);
    const longueurCommentaire = tampon.readUInt16LE(position + 32);
    noms.push(tampon.subarray(position + 46, position + 46 + longueurNom).toString('utf8'));
    position += 46 + longueurNom + longueurExtra + longueurCommentaire;
  }
  return noms;
}
