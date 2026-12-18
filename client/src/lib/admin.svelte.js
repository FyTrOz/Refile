// Administration : état de l'écran (onglet, comptes, groupes, matrice des
// droits, journal) et appels à /api/admin. L'adresse suit l'onglet :
// /admin/utilisateurs, /admin/droits…

import { api } from './api.js';
import { annoncer, session, toast, toastErreur, transition, ui } from './etat.svelte.js';

/**
 * @typedef {{ id: number, identifiant: string, nom: string, email: string | null, role: 'admin' | 'utilisateur' | 'invite',
 *   actif: boolean, totp: boolean, mdpProvisoire: boolean, quota: number | null, limite: number | null, utilise: number,
 *   cree: number, derniereConnexion: number | null, groupes: number[] }} CompteAdmin
 * @typedef {{ id: number, nom: string, description: string | null, couleur: number, membres: number[] }} GroupeAdmin
 * @typedef {{ type: 'utilisateur' | 'groupe', id: number, nom: string, identifiant?: string, couleur?: number, membres?: number }} Sujet
 * @typedef {{ id: number, chemin: string, lire: boolean, ecrire: boolean, supprimer: boolean, partager: boolean, herite: boolean, sujet: Sujet }} Regle
 * @typedef {{ id: string, nom: string, source: string, lectureSeule: boolean, disponible: boolean,
 *   espace: { total: number, libre: number } | null, regles: number }} RacineAdmin
 * @typedef {{ id: number, quand: number, compte: { id: number, nom: string, identifiant: string | null } | null, ip: string | null,
 *   action: string, racine: string | null, lieu: string | null, chemin: string | null, detail: any,
 *   partage: { id: number, titre: string | null, type: string } | null }} Evenement
 */

export const ONGLETS = /** @type {const} */ ([
  ['utilisateurs', 'Utilisateurs', 'utilisateur'],
  ['groupes', 'Groupes', 'groupe'],
  ['droits', 'Droits', 'cle'],
  ['racines', 'Racines', 'disque'],
  ['journal', 'Journal', 'journal'],
]);

export const ROLES = /** @type {const} */ ([
  ['admin', 'Administrateur'],
  ['utilisateur', 'Utilisateur'],
  ['invite', 'Invité'],
]);

export const adm = $state({
  onglet: 'utilisateurs',
  chargement: false,
  /** @type {{ serveur: string, quotaDefaut: number | null, comptes: number, actifs: number, racines: RacineAdmin[] } | null} */
  resume: null,
  /** @type {CompteAdmin[]} */
  utilisateurs: [],
  /** @type {GroupeAdmin[]} */
  groupes: [],
  /** Fiche ouverte : création ou modification d'un compte ou d'un groupe, ou confirmation. */
  /** @type {{ type: 'compte', compte: CompteAdmin | null } | { type: 'groupe', groupe: GroupeAdmin | null }
   *   | { type: 'confirmer', titre: string, texte: string, verbe: string, danger?: boolean, faire: () => unknown } | null} */
  fiche: null,
  /** Mot de passe provisoire à transmettre, montré une seule fois. */
  /** @type {{ nom: string, identifiant: string, motDePasse: string } | null} */
  secret: null,
  /** Dossier à montrer dans l'onglet Droits (depuis le panneau de détails). */
  /** @type {{ racine: string, chemin: string } | null} */
  droitsCible: null,
});

export const estAdmin = () => session.utilisateur?.role === 'admin';

/** @param {string} onglet */
const urlAdmin = (onglet) => `/admin/${onglet}`;

/** Onglet demandé par l'adresse, ou null si ce n'est pas une page d'administration. */
export function ongletDeUrl() {
  const m = /^\/admin(?:\/([a-z]+))?\/?$/.exec(location.pathname);
  if (!m) return null;
  return ONGLETS.some((o) => o[0] === m[1]) ? /** @type {string} */ (m[1]) : 'utilisateurs';
}

/**
 * Ouvre l'administration (ou change d'onglet).
 * @param {string} [onglet]
 * @param {{ historique?: 'push' | 'replace' | null, animer?: boolean }} [options]
 */
export function ouvrirAdmin(onglet = adm.onglet, { historique = 'push', animer = true } = {}) {
  if (!estAdmin()) return;
  const deja = ui.admin;
  const changer = () => {
    ui.admin = true;
    ui.tiroir = false;
    adm.onglet = onglet;
  };
  if (deja || !animer) changer();
  else transition(changer);
  const url = urlAdmin(onglet);
  if (historique === 'push' && location.pathname !== url) history.pushState(null, '', url);
  else if (historique === 'replace') history.replaceState(null, '', url);
  document.title = `Administration · Re:File`;
  if (!deja) {
    chargerResume();
    chargerComptes();
  }
}

export async function chargerResume() {
  try {
    const r = await api('/admin/resume');
    adm.resume = { serveur: r.serveur, quotaDefaut: r.quotaDefaut, comptes: r.comptes, actifs: r.actifs, racines: r.racines };
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/** Comptes et groupes (utiles à presque tous les onglets). */
export async function chargerComptes() {
  adm.chargement = true;
  try {
    const [u, g] = await Promise.all([api('/admin/utilisateurs'), api('/admin/groupes')]);
    adm.utilisateurs = u.utilisateurs;
    adm.groupes = g.groupes;
  } catch (erreur) {
    toastErreur(erreur);
  } finally {
    adm.chargement = false;
  }
}

/** @param {CompteAdmin} c */
function remplacerCompte(c) {
  const i = adm.utilisateurs.findIndex((x) => x.id === c.id);
  if (i >= 0) adm.utilisateurs[i] = c;
  else adm.utilisateurs.push(c);
}

/** @param {GroupeAdmin} g */
function remplacerGroupe(g) {
  const i = adm.groupes.findIndex((x) => x.id === g.id);
  if (i >= 0) adm.groupes[i] = g;
  else adm.groupes.push(g);
}

/* ---------- Comptes ---------- */

/** @param {Record<string, any>} corps */
export async function creerCompte(corps) {
  const r = await api('/admin/utilisateurs', { methode: 'POST', corps });
  remplacerCompte(r.utilisateur);
  chargerResume();
  if (r.motDePasse) adm.secret = { nom: r.utilisateur.nom, identifiant: r.utilisateur.identifiant, motDePasse: r.motDePasse };
  toast(`Compte de ${r.utilisateur.nom} créé`, { ico: 'utilisateur' });
  return r.utilisateur;
}

/**
 * Modifie un compte. `annulable` : un toast propose de revenir en arrière.
 * @param {CompteAdmin} c @param {Record<string, any>} corps @param {{ message?: string, annulable?: Record<string, any> }} [options]
 */
export async function modifierCompte(c, corps, { message, annulable } = {}) {
  try {
    const r = await api(`/admin/utilisateurs/${c.id}`, { methode: 'PATCH', corps });
    remplacerCompte(r.utilisateur);
    if (r.motDePasse) adm.secret = { nom: r.utilisateur.nom, identifiant: r.utilisateur.identifiant, motDePasse: r.motDePasse };
    if (message) {
      toast(message, {
        ico: 'utilisateur',
        ...(annulable ? { action: { libelle: 'Annuler', faire: () => modifierCompte(r.utilisateur, annulable) } } : {}),
      });
    }
    if ('actif' in corps) chargerResume();
    return r.utilisateur;
  } catch (erreur) {
    toastErreur(erreur);
    // L'interface revient à l'état réel (un interrupteur basculé, un rôle choisi).
    chargerComptes();
    return null;
  }
}

/** @param {CompteAdmin} c */
export async function supprimerCompte(c) {
  try {
    await api(`/admin/utilisateurs/${c.id}`, { methode: 'DELETE' });
    adm.utilisateurs = adm.utilisateurs.filter((x) => x.id !== c.id);
    for (const g of adm.groupes) g.membres = g.membres.filter((id) => id !== c.id);
    chargerResume();
    toast(`Compte de ${c.nom} supprimé`, { ico: 'corbeille', sous: 'Ses liens et transferts ont été supprimés avec lui.' });
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/* ---------- Groupes ---------- */

/** @param {Record<string, any>} corps */
export async function creerGroupe(corps) {
  const r = await api('/admin/groupes', { methode: 'POST', corps });
  remplacerGroupe(r.groupe);
  toast(`Groupe « ${r.groupe.nom} » créé`, { ico: 'groupe' });
  return r.groupe;
}

/** @param {GroupeAdmin} g @param {Record<string, any>} corps */
export async function modifierGroupe(g, corps) {
  const r = await api(`/admin/groupes/${g.id}`, { methode: 'PATCH', corps });
  remplacerGroupe(r.groupe);
  return r.groupe;
}

/** @param {GroupeAdmin} g */
export async function supprimerGroupe(g) {
  try {
    await api(`/admin/groupes/${g.id}`, { methode: 'DELETE' });
    adm.groupes = adm.groupes.filter((x) => x.id !== g.id);
    for (const c of adm.utilisateurs) c.groupes = c.groupes.filter((id) => id !== g.id);
    toast(`Groupe « ${g.nom} » supprimé`, { ico: 'groupe', sous: 'Ses règles de droits ont été retirées.' });
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/**
 * Ajoute ou retire un membre.
 * @param {GroupeAdmin} g @param {CompteAdmin} c @param {boolean} ajouter @param {{ silencieux?: boolean }} [options]
 */
export async function membre(g, c, ajouter, { silencieux = false } = {}) {
  try {
    const r = await api(`/admin/groupes/${g.id}/membres/${c.id}`, { methode: ajouter ? 'PUT' : 'DELETE' });
    remplacerGroupe(r.groupe);
    c.groupes = ajouter ? [...c.groupes.filter((id) => id !== g.id), g.id] : c.groupes.filter((id) => id !== g.id);
    if (silencieux) annoncer(`${c.nom} ${ajouter ? 'remis dans' : 'retiré de'} ${g.nom}`);
    else {
      toast(ajouter ? `${c.nom} ajouté au groupe ${g.nom}` : `${c.nom} retiré du groupe ${g.nom}`, {
        ico: 'groupe',
        ...(ajouter ? {} : { action: { libelle: 'Annuler', faire: () => membre(r.groupe, c, true, { silencieux: true }) } }),
      });
    }
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/* ---------- Libellés ---------- */

/** Libellé et icône de chaque action du journal. */
export const ACTIONS = /** @type {Record<string, [string, string, boolean?]>} */ ({
  connexion: ['Connexion', 'utilisateur'],
  connexion_refusee: ['Échec de connexion', 'alerte', true],
  deconnexion: ['Déconnexion', 'sortie'],
  installation: ['Installation', 'etincelle'],
  mot_de_passe_change: ['Mot de passe changé', 'cle'],
  totp_active: ['Double authentification activée', 'bouclier'],
  totp_desactive: ['Double authentification retirée', 'bouclier', true],
  compte_cree: ['Compte créé', 'utilisateur'],
  compte_modifie: ['Compte modifié', 'utilisateur'],
  compte_supprime: ['Compte supprimé', 'utilisateur', true],
  groupe_cree: ['Groupe créé', 'groupe'],
  groupe_modifie: ['Groupe modifié', 'groupe'],
  groupe_supprime: ['Groupe supprimé', 'groupe', true],
  membre_ajoute: ['Membre ajouté', 'groupe'],
  membre_retire: ['Membre retiré', 'groupe'],
  droits: ['Droits', 'cle'],
  consultation: ['Consultation', 'oeil'],
  telechargement: ['Téléchargement', 'telecharger'],
  zip: ['Téléchargement zip', 'archive'],
  envoi: ['Envoi', 'envoi'],
  creation: ['Création', 'nouveau-dossier'],
  modification: ['Modification', 'crayon'],
  renommage: ['Renommage', 'texte'],
  deplacement: ['Déplacement', 'deplacer'],
  copie: ['Copie', 'copier'],
  corbeille: ['Mis à la corbeille', 'corbeille'],
  restauration: ['Restauration', 'retour'],
  suppression: ['Suppression définitive', 'corbeille', true],
  partage: ['Lien créé', 'lien'],
  transfert: ['Transfert', 'envoyer'],
  demande: ['Demande File-moi', 'boite'],
  revocation: ['Révocation', 'croix'],
  'acces-public': ['Ouverture d’un lien', 'oeil'],
  'telechargement-public': ['Téléchargement public', 'telecharger'],
  depot: ['Dépôt File-moi', 'boite'],
});
