// =============================================================================
// Refile : administration (comptes, groupes, règles de droits, journal).
//
//   - Un administrateur ne peut ni se rétrograder, ni se désactiver, ni se
//     supprimer : il reste toujours au moins un administrateur actif.
//   - Désactiver un compte ou lui donner un nouveau mot de passe ferme ses
//     sessions. Ses liens sont révoqués à leur prochain accès (partages.js).
//   - Une règle peut tout refuser : elle masque alors un sous-dossier qu'une
//     règle plus haute ouvrait. La supprimer rend la main à l'héritage.
// =============================================================================

import crypto from 'node:crypto';

import { ErreurChemin, estInterne, normaliserChemin, segmentsDe } from '../securite/chemins.js';
import { hacher, validerMotDePasse } from '../securite/mots-de-passe.js';

const ROLES = new Set(['admin', 'utilisateur', 'invite']);
const DROITS = ['lire', 'ecrire', 'supprimer', 'partager'];
const IDENTIFIANT = /^[a-z0-9][a-z0-9._-]{1,31}$/i;
const EMAIL = /^[^\s@<>()[\],;:"\\]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const ALPHABET_MDP = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const QUOTA_MAX = 2 ** 53 - 1;

/** Familles d'actions du journal (filtre « type »). */
export const FAMILLES = {
  partages: ['partage', 'transfert', 'demande', 'revocation', 'acces-public', 'telechargement-public', 'depot'],
  fichiers: ['consultation', 'telechargement', 'zip', 'envoi', 'creation', 'modification', 'renommage', 'deplacement', 'copie', 'corbeille', 'restauration', 'suppression'],
  securite: [
    'connexion',
    'connexion_refusee',
    'deconnexion',
    'installation',
    'mot_de_passe_change',
    'totp_active',
    'totp_desactive',
    'compte_cree',
    'compte_modifie',
    'compte_supprime',
    'groupe_cree',
    'groupe_modifie',
    'groupe_supprime',
    'membre_ajoute',
    'membre_retire',
    'droits',
  ],
};

/** Mot de passe provisoire lisible : 16 caractères, sans 0/O ni 1/l. */
export function motDePasseProvisoire() {
  return Array.from(crypto.randomBytes(16), (o) => ALPHABET_MDP[o % ALPHABET_MDP.length])
    .join('')
    .replace(/(.{4})(?!$)/g, '$1-');
}

function texte(valeur, nom, { max = 120, requis = true } = {}) {
  if (valeur === undefined || valeur === null || (typeof valeur === 'string' && valeur.trim() === '')) {
    if (requis) throw new ErreurChemin(`${nom} requis.`, 400);
    return null;
  }
  if (typeof valeur !== 'string') throw new ErreurChemin(`${nom} invalide.`, 400);
  const t = valeur.trim();
  // eslint-disable-next-line no-control-regex -- caractères de contrôle refusés dans les noms affichés.
  if (t.length > max || /[\u0000-\u001f\u007f]/.test(t)) throw new ErreurChemin(`${nom} invalide.`, 400);
  return t;
}

function lireQuota(valeur) {
  if (valeur === null) return null;
  if (!Number.isSafeInteger(valeur) || valeur < 0 || valeur > QUOTA_MAX) throw new ErreurChemin('Quota invalide.', 400);
  return valeur;
}

function lireEmail(valeur) {
  const e = texte(valeur, 'E-mail', { max: 254, requis: false });
  if (e !== null && !EMAIL.test(e)) throw new ErreurChemin('Adresse e-mail invalide.', 400);
  return e === null ? null : e.toLowerCase();
}

function lireId(valeur) {
  const n = Number(valeur);
  if (!Number.isSafeInteger(n) || n <= 0) throw new ErreurChemin('Introuvable.', 404);
  return n;
}

export function creerAdministration({ db, racines, quotas, droits, explorateur, activite }) {
  const lireUtilisateur = db.prepare('SELECT * FROM utilisateurs WHERE id = ?');
  const listeUtilisateurs = db.prepare(`
    SELECT id, identifiant, nom, email, role, actif, totp_actif, quota_octets, mdp_provisoire, cree_le, derniere_connexion
    FROM utilisateurs ORDER BY actif DESC, nom COLLATE NOCASE
  `);
  const groupesDe = db.prepare('SELECT groupe_id FROM membres WHERE utilisateur_id = ?');
  const adminsActifs = db.prepare("SELECT COUNT(*) AS n FROM utilisateurs WHERE role = 'admin' AND actif = 1 AND id <> ?");
  const insererUtilisateur = db.prepare(`
    INSERT INTO utilisateurs (identifiant, nom, email, hash_mdp, role, quota_octets, mdp_provisoire, cree_le)
    VALUES (@identifiant, @nom, @email, @hash, @role, @quota, 1, @maintenant)
  `);
  const parIdentifiant = db.prepare('SELECT id FROM utilisateurs WHERE identifiant = ?');
  const majUtilisateur = db.prepare(`
    UPDATE utilisateurs SET nom = @nom, email = @email, role = @role, actif = @actif, quota_octets = @quota WHERE id = @id
  `);
  const majMdp = db.prepare('UPDATE utilisateurs SET hash_mdp = ?, mdp_provisoire = 1 WHERE id = ?');
  const retirerTotp = db.prepare('UPDATE utilisateurs SET totp_secret_chiffre = NULL, totp_actif = 0, totp_dernier_pas = NULL WHERE id = ?');
  const supprimerUtilisateur = db.prepare('DELETE FROM utilisateurs WHERE id = ?');
  const fermerSessions = db.prepare('DELETE FROM sessions WHERE utilisateur_id = ?');
  const effacerTentatives = db.prepare('DELETE FROM tentatives WHERE cle = ?');

  const listeGroupes = db.prepare('SELECT id, nom, description, couleur FROM groupes ORDER BY nom COLLATE NOCASE');
  const membresDe = db.prepare('SELECT utilisateur_id FROM membres WHERE groupe_id = ? ORDER BY utilisateur_id');
  const lireGroupe = db.prepare('SELECT * FROM groupes WHERE id = ?');
  const groupeParNom = db.prepare('SELECT id FROM groupes WHERE nom = ?');
  const insererGroupe = db.prepare('INSERT INTO groupes (nom, description, couleur) VALUES (?, ?, ?)');
  const majGroupe = db.prepare('UPDATE groupes SET nom = ?, description = ?, couleur = ? WHERE id = ?');
  const supprimerGroupe = db.prepare('DELETE FROM groupes WHERE id = ?');
  const ajouterMembre = db.prepare('INSERT OR IGNORE INTO membres (groupe_id, utilisateur_id) VALUES (?, ?)');
  const retirerMembre = db.prepare('DELETE FROM membres WHERE groupe_id = ? AND utilisateur_id = ?');

  const reglesRacine = db.prepare('SELECT * FROM droits WHERE racine = ?');
  const lireRegle = db.prepare('SELECT * FROM droits WHERE id = ?');
  const ecrireRegle = db.prepare(`
    INSERT INTO droits (racine, chemin, sujet_type, sujet_id, lire, ecrire, supprimer, partager)
    VALUES (@racine, @chemin, @type, @sujet, @lire, @ecrire, @supprimer, @partager)
    ON CONFLICT (racine, chemin, sujet_type, sujet_id) DO UPDATE SET
      lire = excluded.lire, ecrire = excluded.ecrire, supprimer = excluded.supprimer, partager = excluded.partager
  `);
  const supprimerRegle = db.prepare('DELETE FROM droits WHERE id = ?');
  const comptesRegles = db.prepare('SELECT racine, chemin, COUNT(*) AS n FROM droits GROUP BY racine, chemin');

  const nomsUtilisateurs = db.prepare('SELECT id, nom, identifiant FROM utilisateurs');

  /* ---------- Comptes ---------- */

  function decrireUtilisateur(u) {
    const quota = quotas.etat(u.id);
    return {
      id: u.id,
      identifiant: u.identifiant,
      nom: u.nom,
      email: u.email,
      role: u.role,
      actif: Boolean(u.actif),
      totp: Boolean(u.totp_actif),
      mdpProvisoire: Boolean(u.mdp_provisoire),
      quota: u.quota_octets,
      limite: quota.limite,
      utilise: quota.utilise,
      cree: u.cree_le,
      derniereConnexion: u.derniere_connexion,
      groupes: groupesDe.all(u.id).map((g) => g.groupe_id),
    };
  }

  function utilisateurs() {
    return listeUtilisateurs.all().map(decrireUtilisateur);
  }

  function chargerUtilisateur(id) {
    const u = lireUtilisateur.get(lireId(id));
    if (!u) throw new ErreurChemin('Compte introuvable.', 404);
    return u;
  }

  async function creerUtilisateur(req, corps) {
    const identifiant = texte(corps.identifiant, 'Identifiant', { max: 32 });
    if (!IDENTIFIANT.test(identifiant)) {
      throw new ErreurChemin('Identifiant : 2 à 32 caractères, lettres, chiffres, point, tiret ou soulignement.', 400);
    }
    if (parIdentifiant.get(identifiant)) throw new ErreurChemin('Cet identifiant est déjà pris.', 409);
    const role = corps.role ?? 'utilisateur';
    if (!ROLES.has(role)) throw new ErreurChemin('Rôle invalide.', 400);
    const genere = corps.motDePasse === undefined || corps.motDePasse === null || corps.motDePasse === '';
    const mdp = genere ? motDePasseProvisoire() : corps.motDePasse;
    const probleme = validerMotDePasse(mdp);
    if (probleme) throw new ErreurChemin(probleme, 400);
    const r = insererUtilisateur.run({
      identifiant,
      nom: texte(corps.nom, 'Nom'),
      email: lireEmail(corps.email),
      hash: await hacher(mdp),
      role,
      quota: corps.quota === undefined ? null : lireQuota(corps.quota),
      maintenant: Date.now(),
    });
    const id = Number(r.lastInsertRowid);
    activite.noter(req, 'compte_cree', { detail: { compte: id, identifiant, role } });
    return { utilisateur: decrireUtilisateur(lireUtilisateur.get(id)), motDePasse: genere ? mdp : undefined };
  }

  async function modifierUtilisateur(req, id, corps) {
    const u = chargerUtilisateur(id);
    const moi = u.id === req.utilisateur.id;
    const role = corps.role ?? u.role;
    const actif = corps.actif === undefined ? Boolean(u.actif) : corps.actif;
    if (!ROLES.has(role)) throw new ErreurChemin('Rôle invalide.', 400);
    if (typeof actif !== 'boolean') throw new ErreurChemin('« actif » invalide.', 400);
    if (moi && (role !== 'admin' || !actif)) {
      throw new ErreurChemin('Vous ne pouvez ni retirer votre propre rôle d’administrateur, ni désactiver votre compte.', 409);
    }
    if (u.role === 'admin' && u.actif && (role !== 'admin' || !actif) && adminsActifs.get(u.id).n === 0) {
      throw new ErreurChemin('Il doit rester au moins un administrateur actif.', 409);
    }
    const changements = {};
    const suivant = {
      id: u.id,
      nom: corps.nom === undefined ? u.nom : texte(corps.nom, 'Nom'),
      email: corps.email === undefined ? u.email : lireEmail(corps.email),
      role,
      actif: actif ? 1 : 0,
      quota: corps.quota === undefined ? u.quota_octets : lireQuota(corps.quota),
    };
    for (const cle of ['nom', 'email', 'role', 'quota']) {
      const avant = cle === 'quota' ? u.quota_octets : u[cle];
      if (suivant[cle] !== avant) changements[cle] = suivant[cle];
    }
    if (suivant.actif !== u.actif) changements.actif = Boolean(suivant.actif);

    let motDePasse;
    if (corps.motDePasse !== undefined) {
      if (moi) throw new ErreurChemin('Changez votre propre mot de passe depuis « Mon compte ».', 409);
      motDePasse = corps.motDePasse === true || corps.motDePasse === '' ? motDePasseProvisoire() : corps.motDePasse;
      const probleme = validerMotDePasse(motDePasse);
      if (probleme) throw new ErreurChemin(probleme, 400);
    }
    const hash = motDePasse === undefined ? null : await hacher(motDePasse);

    db.transaction(() => {
      majUtilisateur.run(suivant);
      if (hash) {
        majMdp.run(hash, u.id);
        effacerTentatives.run(`id:${u.identifiant.toLowerCase()}`);
        changements.motDePasse = true;
      }
      if (corps.totp === false && u.totp_actif) {
        if (moi) throw new ErreurChemin('Désactivez votre double authentification depuis « Mon compte ».', 409);
        retirerTotp.run(u.id);
        changements.totp = false;
      }
      // Un compte désactivé, ou dont le mot de passe change, est déconnecté partout.
      if (!suivant.actif || hash) fermerSessions.run(u.id);
    })();
    if (Object.keys(changements).length > 0) {
      activite.noter(req, 'compte_modifie', { detail: { compte: u.id, identifiant: u.identifiant, ...changements } });
    }
    return { utilisateur: decrireUtilisateur(lireUtilisateur.get(u.id)), motDePasse: corps.motDePasse === true || corps.motDePasse === '' ? motDePasse : undefined };
  }

  function supprimer(req, id) {
    const u = chargerUtilisateur(id);
    if (u.id === req.utilisateur.id) throw new ErreurChemin('Vous ne pouvez pas supprimer votre propre compte.', 409);
    if (u.role === 'admin' && u.actif && adminsActifs.get(u.id).n === 0) {
      throw new ErreurChemin('Il doit rester au moins un administrateur actif.', 409);
    }
    supprimerUtilisateur.run(u.id);
    activite.noter(req, 'compte_supprime', { detail: { compte: u.id, identifiant: u.identifiant, nom: u.nom } });
  }

  /* ---------- Groupes ---------- */

  function decrireGroupe(g) {
    return { id: g.id, nom: g.nom, description: g.description, couleur: g.couleur, membres: membresDe.all(g.id).map((m) => m.utilisateur_id) };
  }

  function groupes() {
    return listeGroupes.all().map(decrireGroupe);
  }

  function chargerGroupe(id) {
    const g = lireGroupe.get(lireId(id));
    if (!g) throw new ErreurChemin('Groupe introuvable.', 404);
    return g;
  }

  function lireCouleur(valeur, defaut) {
    if (valeur === undefined) return defaut;
    if (!Number.isInteger(valeur) || valeur < 0 || valeur > 359) throw new ErreurChemin('Couleur invalide (0 à 359).', 400);
    return valeur;
  }

  function creerGroupe(req, corps) {
    const nom = texte(corps.nom, 'Nom', { max: 60 });
    if (groupeParNom.get(nom)) throw new ErreurChemin('Un groupe porte déjà ce nom.', 409);
    const r = insererGroupe.run(nom, texte(corps.description, 'Description', { max: 200, requis: false }), lireCouleur(corps.couleur, crypto.randomInt(360)));
    const id = Number(r.lastInsertRowid);
    activite.noter(req, 'groupe_cree', { detail: { groupe: id, nom } });
    return decrireGroupe(lireGroupe.get(id));
  }

  function modifierGroupe(req, id, corps) {
    const g = chargerGroupe(id);
    const nom = corps.nom === undefined ? g.nom : texte(corps.nom, 'Nom', { max: 60 });
    const autre = groupeParNom.get(nom);
    if (autre && autre.id !== g.id) throw new ErreurChemin('Un groupe porte déjà ce nom.', 409);
    const description = corps.description === undefined ? g.description : texte(corps.description, 'Description', { max: 200, requis: false });
    majGroupe.run(nom, description, lireCouleur(corps.couleur, g.couleur), g.id);
    activite.noter(req, 'groupe_modifie', { detail: { groupe: g.id, nom } });
    return decrireGroupe(lireGroupe.get(g.id));
  }

  function supprimerUnGroupe(req, id) {
    const g = chargerGroupe(id);
    supprimerGroupe.run(g.id);
    activite.noter(req, 'groupe_supprime', { detail: { groupe: g.id, nom: g.nom } });
  }

  function membre(req, groupeId, utilisateurId, ajouter) {
    const g = chargerGroupe(groupeId);
    const u = chargerUtilisateur(utilisateurId);
    if (ajouter) ajouterMembre.run(g.id, u.id);
    else retirerMembre.run(g.id, u.id);
    activite.noter(req, ajouter ? 'membre_ajoute' : 'membre_retire', { detail: { groupe: g.id, nom: g.nom, compte: u.id, identifiant: u.identifiant } });
    return decrireGroupe(lireGroupe.get(g.id));
  }

  /* ---------- Droits ---------- */

  function lireRacine(id) {
    const r = racines.get(id);
    return r;
  }

  function lireCheminDossier(brut) {
    const chemin = normaliserChemin(brut);
    if (estInterne(segmentsDe(chemin)[0])) throw new ErreurChemin('Introuvable.', 404);
    return chemin;
  }

  /** Préfixes du chemin, du plus profond au plus court. */
  function prefixes(chemin) {
    const s = segmentsDe(chemin);
    const liste = [];
    for (let i = s.length; i > 0; i -= 1) liste.push(`/${s.slice(0, i).join('/')}`);
    liste.push('/');
    return liste;
  }

  function sujetDe(type, id, noms) {
    if (type === 'groupe') {
      const g = lireGroupe.get(id);
      return g ? { type, id, nom: g.nom, couleur: g.couleur, membres: membresDe.all(id).length } : null;
    }
    const u = noms.get(id);
    return u ? { type, id, nom: u.nom, identifiant: u.identifiant } : null;
  }

  function decrireRegle(r) {
    const d = { lire: Boolean(r.lire), ecrire: Boolean(r.ecrire), supprimer: Boolean(r.supprimer), partager: Boolean(r.partager) };
    d.lire = d.lire || d.ecrire || d.supprimer || d.partager;
    return { id: r.id, chemin: r.chemin, ...d };
  }

  /**
   * Règles qui s'appliquent à un dossier : pour chaque sujet, la plus proche
   * (sur le dossier lui-même, ou héritée d'un parent).
   */
  function reglesSur(racineId, cheminBrut) {
    const racine = lireRacine(racineId);
    const chemin = lireCheminDossier(cheminBrut);
    const noms = new Map(nomsUtilisateurs.all().map((u) => [u.id, u]));
    const parChemin = new Map();
    for (const r of reglesRacine.all(racine.id)) {
      if (!parChemin.has(r.chemin)) parChemin.set(r.chemin, []);
      parChemin.get(r.chemin).push(r);
    }
    const vus = new Set();
    const lignes = [];
    for (const prefixe of prefixes(chemin)) {
      for (const r of parChemin.get(prefixe) ?? []) {
        const cle = `${r.sujet_type}:${r.sujet_id}`;
        if (vus.has(cle)) continue;
        vus.add(cle);
        const sujet = sujetDe(r.sujet_type, r.sujet_id, noms);
        if (!sujet) continue;
        lignes.push({ ...decrireRegle(r), sujet, herite: prefixe !== chemin });
      }
    }
    lignes.sort((a, b) => Number(a.herite) - Number(b.herite) || a.sujet.type.localeCompare(b.sujet.type) || a.sujet.nom.localeCompare(b.sujet.nom, 'fr'));
    return { racine: racine.id, chemin, lectureSeule: racine.lectureSeule, regles: lignes };
  }

  /** Sous-dossiers d'un dossier, pour l'arbre de la matrice (vus en administrateur). */
  async function sousDossiers(racineId, cheminBrut) {
    const racine = lireRacine(racineId);
    const chemin = lireCheminDossier(cheminBrut);
    const admin = droits.pour({ id: 0, role: 'admin' });
    const r = await explorateur.lister(admin, racine.id, chemin);
    const compteRegles = new Map(comptesRegles.all().filter((x) => x.racine === racine.id).map((x) => [x.chemin, x.n]));
    const dossiers = r.elements
      .filter((e) => e.dossier)
      .map((e) => {
        const c = chemin === '/' ? `/${e.nom}` : `${chemin}/${e.nom}`;
        const dessous = [...compteRegles.keys()].some((k) => k.startsWith(`${c}/`));
        return { nom: e.nom, chemin: c, enfants: e.enfants ?? null, regles: compteRegles.get(c) ?? 0, reglesDessous: dessous };
      });
    return { dossiers, regles: compteRegles.get(chemin) ?? 0 };
  }

  function lireSujet(s) {
    if (!s || (s.type !== 'utilisateur' && s.type !== 'groupe')) throw new ErreurChemin('Sujet invalide.', 400);
    const id = lireId(s.id);
    if (s.type === 'groupe') chargerGroupe(id);
    else chargerUtilisateur(id);
    return { type: s.type, id };
  }

  function ecrireDroit(req, corps) {
    const racine = lireRacine(corps.racine);
    const chemin = lireCheminDossier(corps.chemin);
    const sujet = lireSujet(corps.sujet);
    const valeurs = {};
    for (const d of DROITS) {
      if (typeof corps[d] !== 'boolean') throw new ErreurChemin(`« ${d} » doit valoir vrai ou faux.`, 400);
      valeurs[d] = corps[d];
    }
    // Écrire, supprimer et partager impliquent lire.
    if (valeurs.ecrire || valeurs.supprimer || valeurs.partager) valeurs.lire = true;
    ecrireRegle.run({
      racine: racine.id,
      chemin,
      type: sujet.type,
      sujet: sujet.id,
      lire: valeurs.lire ? 1 : 0,
      ecrire: valeurs.ecrire ? 1 : 0,
      supprimer: valeurs.supprimer ? 1 : 0,
      partager: valeurs.partager ? 1 : 0,
    });
    activite.noter(req, 'droits', { racine: racine.id, chemin, detail: { sujet, ...valeurs } });
    return reglesSur(racine.id, chemin);
  }

  function retirerDroit(req, id) {
    const r = lireRegle.get(lireId(id));
    if (!r) throw new ErreurChemin('Règle introuvable.', 404);
    supprimerRegle.run(r.id);
    activite.noter(req, 'droits', { racine: r.racine, chemin: r.chemin, detail: { sujet: { type: r.sujet_type, id: r.sujet_id }, retire: true } });
    return r;
  }

  /** Droits effectifs d'un compte sur un dossier, et la règle qui les donne. */
  function effectifs(utilisateurId, racineId, cheminBrut) {
    const u = chargerUtilisateur(utilisateurId);
    const racine = lireRacine(racineId);
    const chemin = lireCheminDossier(cheminBrut);
    const d = droits.pour(u);
    const e = d.effectifs(racine.id, chemin);
    return {
      lire: e.lire,
      ecrire: e.ecrire,
      supprimer: e.supprimer,
      partager: e.partager,
      herite: e.herite,
      admin: u.role === 'admin',
      traverse: !e.lire && d.visible(racine.id, chemin),
    };
  }

  /* ---------- Racines ---------- */

  async function listeRacines() {
    const admin = droits.pour({ id: 0, role: 'admin' });
    const liste = await explorateur.listerRacines(admin);
    const regles = new Map();
    for (const x of comptesRegles.all()) regles.set(x.racine, (regles.get(x.racine) ?? 0) + x.n);
    return racines.liste.map((r) => {
      const vue = liste.find((x) => x.id === r.id);
      return {
        id: r.id,
        nom: r.nom,
        source: r.chemin,
        lectureSeule: r.lectureSeule,
        disponible: Boolean(r.reel),
        espace: vue?.espace ?? null,
        regles: regles.get(r.id) ?? 0,
      };
    });
  }

  /* ---------- Journal ---------- */

  /**
   * Événements du journal, du plus récent au plus ancien, par pages.
   * Filtres : famille, compte (id, ou « visiteur » pour les pages publiques),
   * texte (chemin, détail), avant (id du dernier événement de la page précédente).
   */
  function journal({ famille, compte, texte: recherche, avant, limite = 100 }) {
    const conditions = [];
    const params = {};
    if (famille && famille !== 'tout') {
      const actions = FAMILLES[famille];
      if (!actions) throw new ErreurChemin('Filtre inconnu.', 400);
      conditions.push(`j.action IN (${actions.map((_, i) => `@a${i}`).join(', ')})`);
      actions.forEach((a, i) => {
        params[`a${i}`] = a;
      });
    }
    if (compte === 'visiteur') conditions.push('j.utilisateur_id IS NULL');
    else if (compte !== undefined && compte !== '') {
      conditions.push('j.utilisateur_id = @compte');
      params.compte = lireId(compte);
    }
    if (recherche) {
      if (typeof recherche !== 'string' || recherche.length > 200) throw new ErreurChemin('Recherche invalide.', 400);
      conditions.push("(j.chemin LIKE @texte ESCAPE '\\' OR j.detail LIKE @texte ESCAPE '\\' OR p.titre LIKE @texte ESCAPE '\\' OR j.ip LIKE @texte ESCAPE '\\')");
      params.texte = `%${recherche.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    }
    if (avant !== undefined && avant !== '') {
      conditions.push('j.id < @avant');
      params.avant = lireId(avant);
    }
    const max = Math.min(200, Math.max(1, Number.parseInt(String(limite), 10) || 100));
    const lignes = db
      .prepare(`
        SELECT j.id, j.quand, j.utilisateur_id, j.ip, j.action, j.racine, j.chemin, j.detail, j.partage_id,
               u.nom AS nom, u.identifiant AS identifiant, p.titre AS partage_titre, p.type AS partage_type
        FROM journal j
        LEFT JOIN utilisateurs u ON u.id = j.utilisateur_id
        LEFT JOIN partages p ON p.id = j.partage_id
        ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
        ORDER BY j.id DESC LIMIT ${max + 1}
      `)
      .all(params);
    const suite = lignes.length > max;
    const page = lignes.slice(0, max);
    const nomsRacines = new Map(racines.liste.map((r) => [r.id, r.nom]));
    return {
      evenements: page.map((l) => {
        let detail;
        try {
          detail = l.detail ? JSON.parse(l.detail) : null;
        } catch {
          detail = null;
        }
        return {
          id: l.id,
          quand: l.quand,
          compte: l.utilisateur_id === null ? null : { id: l.utilisateur_id, nom: l.nom ?? `Compte supprimé n°${l.utilisateur_id}`, identifiant: l.identifiant },
          ip: l.ip,
          action: l.action,
          racine: l.racine,
          lieu: l.racine ? (nomsRacines.get(l.racine) ?? l.racine) : null,
          chemin: l.chemin,
          detail,
          partage: l.partage_id === null ? null : { id: l.partage_id, titre: l.partage_titre, type: l.partage_type },
        };
      }),
      suite: suite ? page.at(-1).id : null,
    };
  }

  return {
    utilisateurs,
    creerUtilisateur,
    modifierUtilisateur,
    supprimer,
    groupes,
    creerGroupe,
    modifierGroupe,
    supprimerUnGroupe,
    membre,
    reglesSur,
    sousDossiers,
    ecrireDroit,
    retirerDroit,
    effectifs,
    listeRacines,
    journal,
  };
}
