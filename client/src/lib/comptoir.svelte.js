// Le comptoir : fichiers posés depuis n'importe quel dossier, gardés côté
// serveur (il suit l'utilisateur d'un appareil à l'autre).

import { SvelteSet } from 'svelte/reactivity';

import { api, telechargerUrl } from './api.js';
import { annoncer, toast, toastErreur } from './etat.svelte.js';
import { compte } from './format.js';

/**
 * @typedef {{ racine: string, chemin: string, nom: string, origine: string, dossier: boolean,
 *   taille: number | null, modifie: number, ajoute: number }} ObjetComptoir
 */

/** @param {{ racine: string, chemin: string }} e */
const cle = (e) => `${e.racine}:${e.chemin}`;

class Comptoir {
  /** @type {ObjetComptoir[]} */
  elements = $state([]);
  charge = $state(false);
  /** Objets qui viennent d'arriver (animation « pose »). */
  arrivees = new SvelteSet();
  /** Délai avant la pose des objets arrivés (le temps du vol en arc). */
  retard = $state(0);

  total = $derived(this.elements.reduce((s, e) => s + (e.taille ?? 0), 0));
  origines = $derived([...new Set(this.elements.map((e) => e.origine))]);
  cles = $derived(new Set(this.elements.map(cle)));

  async charger() {
    try {
      const r = await api('/comptoir');
      this.elements = r.elements;
    } catch (erreur) {
      toastErreur(erreur);
    } finally {
      this.charge = true;
    }
  }

  /** @param {{ racine: string, chemin: string }} e */
  contient(e) {
    return this.cles.has(cle(e));
  }

  /**
   * @param {{ racine: string, chemin: string }[]} elements
   * @param {{ silencieux?: boolean, retard?: number }} [options]
   */
  async poser(elements, { silencieux = false, retard = 0 } = {}) {
    const nouveaux = elements.filter((e) => !this.contient(e));
    if (nouveaux.length === 0) {
      if (!silencieux) toast('Déjà sur le comptoir.', { ico: 'comptoir' });
      return;
    }
    try {
      const r = await api('/comptoir', { methode: 'POST', corps: { elements: nouveaux.map(({ racine, chemin }) => ({ racine, chemin })) } });
      this.retard = retard;
      for (const e of nouveaux) this.arrivees.add(cle(e));
      setTimeout(() => {
        for (const e of nouveaux) this.arrivees.delete(cle(e));
      }, 1200 + retard);
      this.elements = r.elements;
      if (!silencieux) {
        const texte = `${compte(nouveaux.length, 'élément posé', 'éléments posés')} sur le comptoir`;
        toast(texte, {
          ico: 'comptoir',
          action: { libelle: 'Annuler', faire: () => this.retirer(nouveaux, { silencieux: true }) },
        });
      } else {
        annoncer(`${compte(nouveaux.length, 'élément')} remis sur le comptoir`);
      }
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  /**
   * @param {{ racine: string, chemin: string }[]} elements
   * @param {{ silencieux?: boolean }} [options]
   */
  async retirer(elements, { silencieux = false } = {}) {
    try {
      const r = await api('/comptoir/retirer', {
        methode: 'POST',
        corps: { elements: elements.map(({ racine, chemin }) => ({ racine, chemin })) },
      });
      this.elements = r.elements;
      if (!silencieux) {
        toast(elements.length > 1 ? `${elements.length} éléments retirés du comptoir` : `« ${/** @type {any} */ (elements[0]).nom} » retiré du comptoir`, {
          ico: 'comptoir',
          action: { libelle: 'Annuler', faire: () => this.poser(elements, { silencieux: true }) },
        });
      } else {
        annoncer('Retiré du comptoir');
      }
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  async vider() {
    const avant = this.elements.map(({ racine, chemin }) => ({ racine, chemin }));
    if (avant.length === 0) return;
    try {
      await api('/comptoir/vider', { methode: 'POST', corps: {} });
      this.elements = [];
      toast('Comptoir vidé', { ico: 'comptoir', action: { libelle: 'Annuler', faire: () => this.poser(avant, { silencieux: true }) } });
    } catch (erreur) {
      toastErreur(erreur);
    }
  }

  /**
   * Zip en flux des éléments (le comptoir par défaut), téléchargé par le navigateur.
   * @param {{ racine: string, chemin: string }[]} [elements]
   */
  async zipper(elements = this.elements) {
    if (elements.length === 0) return;
    try {
      const r = await api('/zip', { methode: 'POST', corps: { elements: elements.map(({ racine, chemin }) => ({ racine, chemin })) } });
      telechargerUrl(r.url, r.nom);
      toast(`Préparation de « ${r.nom} »`, { sous: 'Le téléchargement démarre dans votre navigateur.', ico: 'telecharger' });
    } catch (erreur) {
      toastErreur(erreur);
    }
  }
}

export const comptoir = new Comptoir();
