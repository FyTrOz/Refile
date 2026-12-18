// Partages de l'utilisateur : liens, transferts, demandes File-moi, rangée
// « Refiler à » et « Partagés avec moi ». Le comptoir déplié (dialogue
// Refiler) s'ouvre par ouvrirRefiler().

import { api } from './api.js';
import { comptoir } from './comptoir.svelte.js';
import { annoncer, session, toast, toastErreur, ui } from './etat.svelte.js';
import { ex } from './explorateur.svelte.js';
import { compte } from './format.js';

/**
 * @typedef {{ id: number, type: 'lien' | 'transfert' | 'demande', titre: string, message: string | null, url: string,
 *   cree: number, expire: number | null, statut: 'actif' | 'expire' | 'revoque' | 'epuise', motif: string | null, revoque?: number | null,
 *   protege: boolean, max: number | null, telechargements: number, vues: number, apercu: boolean,
 *   emails: { email: string, envoye: number | null, erreur: string | null }[],
 *   comptes: { type: string, id: number, nom: string }[],
 *   elements?: { racine: string, chemin: string, nom: string }[],
 *   fichiers?: { nombre: number, taille: number, purges: boolean },
 *   destination?: { racine: string, chemin: string, nom: string }, tailleMax?: number | null, depots?: number }} Partage
 * @typedef {{ type: 'utilisateur' | 'groupe' | 'contact', id: string, nom: string, court: string, email?: string,
 *   membres?: number, ref?: { type: string, id: number } }} Personne
 * @typedef {{ racine: string, chemin: string, nom: string, dossier: boolean, taille?: number | null, modifie?: number,
 *   origine?: string }} ElementLot
 */

export const partages = $state({
  /** @type {Partage[]} */
  liste: [],
  charge: false,
  courriel: false,
  /** @type {Personne[]} */
  personnes: [],
});

/** Peut créer des liens, transferts et demandes (pas un invité). */
export const peutRefiler = () => Boolean(session.utilisateur && session.utilisateur.role !== 'invite');

export async function chargerPartages() {
  if (!peutRefiler()) return;
  try {
    const r = await api('/partages');
    partages.liste = r.partages;
    partages.courriel = r.courriel;
  } catch (erreur) {
    toastErreur(erreur);
  } finally {
    partages.charge = true;
  }
}

/** @param {string} nom */
const prenom = (nom) => nom.split(/\s+/)[0] ?? nom;

export async function chargerPersonnes() {
  if (!peutRefiler()) return;
  try {
    const r = await api('/personnes');
    partages.courriel = r.courriel;
    partages.personnes = [
      ...r.utilisateurs.map((/** @type {any} */ u) => ({
        type: 'utilisateur',
        id: `u${u.id}`,
        nom: u.nom,
        court: prenom(u.nom),
        ref: { type: 'utilisateur', id: u.id },
      })),
      ...r.groupes.map((/** @type {any} */ g) => ({
        type: 'groupe',
        id: `g${g.id}`,
        nom: g.nom,
        court: g.nom,
        membres: g.membres,
        ref: { type: 'groupe', id: g.id },
      })),
      ...r.contacts.slice(0, 6).map((/** @type {any} */ c) => ({
        type: 'contact',
        id: `c${c.email}`,
        nom: c.nom || c.email,
        court: c.nom ? prenom(c.nom) : c.email.split('@')[0],
        email: c.email,
      })),
    ];
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/** @param {Partage} p */
function remplacer(p) {
  const i = partages.liste.findIndex((x) => x.id === p.id);
  if (i >= 0) partages.liste[i] = p;
  else partages.liste = [p, ...partages.liste];
}

/** Copie un texte dans le presse-papiers. @param {string} texte */
export async function copier(texte) {
  try {
    await navigator.clipboard.writeText(texte);
    return true;
  } catch {
    // Presse-papiers refusé (page non sécurisée) : repli sur une zone de texte.
    const zone = document.createElement('textarea');
    zone.value = texte;
    zone.setAttribute('readonly', '');
    zone.className = 'vh';
    document.body.append(zone);
    zone.select();
    const ok = document.execCommand('copy');
    zone.remove();
    return ok;
  }
}

/** Le lot à refiler : le comptoir, sinon la sélection de l'explorateur. @returns {{ lot: ElementLot[], duComptoir: boolean }} */
export function lotCourant() {
  if (comptoir.elements.length > 0) return { lot: comptoir.elements.slice(), duComptoir: true };
  const cibles = ex.cibles().filter((e) => !(/** @type {any} */ (e).estRacine));
  return { lot: cibles.map((e) => ({ racine: e.racine, chemin: e.chemin, nom: e.nom, dossier: e.dossier, taille: e.taille, modifie: e.modifie })), duComptoir: false };
}

/**
 * Ouvre le comptoir déplié.
 * @param {'lien' | 'transfert' | 'filemoi'} onglet
 * @param {{ locaux?: File[], focusEmail?: boolean, lot?: ElementLot[] }} [options]
 */
export function ouvrirRefiler(onglet = 'lien', options = {}) {
  if (!peutRefiler()) return;
  const { lot, duComptoir } = options.lot ? { lot: options.lot, duComptoir: false } : lotCourant();
  ui.refiler = { onglet, initial: onglet, lot, duComptoir, locaux: options.locaux ?? [], focusEmail: Boolean(options.focusEmail), jeton: Date.now() };
}

/** @param {{ racine: string, chemin: string }[]} elements */
const refs = (elements) => elements.map(({ racine, chemin }) => ({ racine, chemin }));

/**
 * Crée un lien de partage.
 * @param {ElementLot[]} lot
 * @param {Record<string, any>} options expire, motDePasse, max, apercu, emails, pour, titre, message
 * @returns {Promise<Partage | null>}
 */
export async function creerLien(lot, options = {}) {
  try {
    const { partage } = await api('/partages', { methode: 'POST', corps: { elements: refs(lot), ...options } });
    remplacer(partage);
    return partage;
  } catch (erreur) {
    toastErreur(erreur);
    return null;
  }
}

/** @param {Partage} p */
export async function revoquer(p) {
  try {
    const { partage } = await api(`/partages/${p.id}`, { methode: 'DELETE' });
    remplacer(partage);
    const effaces = p.type === 'transfert';
    toast(`${p.type === 'demande' ? 'Demande close' : effaces ? 'Transfert supprimé' : 'Lien révoqué'} : « ${p.titre} »`, {
      ico: 'lien',
      sous: effaces ? 'Ses fichiers sont effacés du serveur.' : 'Il ne fonctionne plus, immédiatement.',
      action: effaces ? undefined : { libelle: 'Annuler', faire: () => retablir(partage) },
    });
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/** @param {Partage} p */
async function retablir(p) {
  try {
    const { partage } = await api(`/partages/${p.id}/retablir`, { methode: 'POST', corps: {} });
    remplacer(partage);
    annoncer('Lien rétabli');
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/** Ajoute (ou met à jour) un partage créé ailleurs (transfert, demande). @param {Partage} p */
export function noterPartage(p) {
  remplacer(p);
}

/**
 * Refile le lot à une personne : utilisateur ou groupe (« Partagés avec
 * moi »), ou contact sans compte (e-mail, lien valable 7 jours).
 * @param {Personne} p
 * @param {ElementLot[]} [lot]
 * @param {{ duComptoir?: boolean }} [options]
 */
export async function refilerA(p, lot, options = {}) {
  let duComptoir = options.duComptoir ?? false;
  if (!lot) ({ lot, duComptoir } = lotCourant());
  if (lot.length === 0) {
    toast(`Posez d'abord des fichiers sur le comptoir, ou glissez-les sur ${p.court}.`, { ico: 'info' });
    return null;
  }
  const externe = p.type === 'contact';
  const partage = await creerLien(lot, externe ? { emails: [p.email], expire: Date.now() + 7 * 86_400_000 } : { pour: [p.ref] });
  if (!partage) return null;
  const avant = duComptoir ? refs(comptoir.elements) : [];
  if (duComptoir) await comptoir.retirer(refs(lot), { silencieux: true });
  const quoi = lot.length === 1 ? `« ${lot[0].nom} »` : compte(lot.length, 'élément');
  let texte;
  let sous;
  if (externe && partages.courriel) {
    texte = `${quoi} transféré à ${p.nom} par e-mail`;
    sous = `${p.email} · lien valable 7 jours`;
  } else if (externe) {
    await copier(partage.url);
    texte = `Lien pour ${p.nom} copié`;
    sous = "L'e-mail n'est pas configuré sur ce serveur : collez le lien dans votre message.";
  } else if (p.type === 'groupe') {
    texte = `${quoi} partagé avec le groupe ${p.nom}`;
    sous = `${compte(p.membres ?? 0, 'membre')} le retrouvent dans « Partagés avec moi »`;
  } else {
    texte = `${quoi} refilé à ${p.nom}`;
    sous = 'Visible dans ses « Partagés avec moi »';
  }
  toast(texte, {
    ico: externe ? 'email' : 'envoyer',
    sous,
    action: {
      libelle: 'Annuler',
      faire: async () => {
        await api(`/partages/${partage.id}`, { methode: 'DELETE' }).then((r) => remplacer(r.partage)).catch(toastErreur);
        if (avant.length > 0) comptoir.poser(avant, { silencieux: true });
      },
    },
  });
  return partage;
}
