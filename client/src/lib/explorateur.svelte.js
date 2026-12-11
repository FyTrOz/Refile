// État de l'explorateur : lieu courant (dans l'URL), contenu, tri, sélection,
// recherche. Les adresses sont /f/<racine>/<chemin> : le bouton Précédent du
// navigateur et les favoris fonctionnent.

import { SvelteSet } from 'svelte/reactivity';

import { api } from './api.js';
import { annoncer, session, toastErreur, transition, ui } from './etat.svelte.js';

/**
 * @typedef {{ cle: string, racine: string, chemin: string, nom: string, dossier: boolean,
 *   taille: number | null, modifie: number | null, enfants?: number | null, sous?: string,
 *   estRacine?: boolean, lectureSeule?: boolean, lien?: boolean }} Element
 * @typedef {{ id: string, nom: string, lectureSeule: boolean, disponible: boolean,
 *   droits: { lire: boolean, ecrire: boolean, supprimer: boolean, partager: boolean },
 *   espace: { total: number, libre: number } | null }} Racine
 */

/** @param {string} cle @param {string} defaut */
function lirePreference(cle, defaut) {
  try {
    return localStorage.getItem(cle) ?? defaut;
  } catch {
    return defaut;
  }
}

/** @param {string} cle @param {string} valeur */
function ecrirePreference(cle, valeur) {
  try {
    localStorage.setItem(cle, valeur);
  } catch {
    // Préférence non mémorisée.
  }
}

/** @param {string} racine @param {string} chemin */
export const cleDe = (racine, chemin) => `${racine}:${chemin}`;

/** @param {string} chemin @param {string} nom */
export const joindre = (chemin, nom) => (chemin === '/' ? `/${nom}` : `${chemin}/${nom}`);

/** @param {string} chemin */
export function parentDe(chemin) {
  const i = chemin.lastIndexOf('/');
  return i <= 0 ? '/' : chemin.slice(0, i);
}

/** Adresse d'un lieu : /f/photos/2026/No%C3%ABl */
export function urlLieu(racine, chemin = '/') {
  if (!racine) return '/';
  const segments = chemin === '/' ? [] : chemin.slice(1).split('/');
  return `/f/${[racine, ...segments].map(encodeURIComponent).join('/')}`;
}

/** @returns {{ racine: string | null, chemin: string }} */
export function lireUrl() {
  const morceaux = location.pathname.split('/').filter(Boolean);
  if (morceaux[0] !== 'f' || morceaux.length < 2) return { racine: null, chemin: '/' };
  try {
    const [racine, ...segments] = morceaux.slice(1).map(decodeURIComponent);
    return { racine, chemin: segments.length ? `/${segments.join('/')}` : '/' };
  } catch {
    return { racine: null, chemin: '/' };
  }
}

const comparateur = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

/**
 * @param {Element[]} liste
 * @param {{ cle: string, sens: number }} tri
 */
function trier(liste, tri) {
  return [...liste].sort((a, b) => {
    if (a.dossier !== b.dossier) return a.dossier ? -1 : 1;
    let d = 0;
    if (tri.cle === 'modifie') d = (a.modifie ?? 0) - (b.modifie ?? 0);
    else if (tri.cle === 'taille') d = a.dossier ? (a.enfants ?? 0) - (b.enfants ?? 0) : (a.taille ?? 0) - (b.taille ?? 0);
    if (d === 0) d = comparateur.compare(a.nom, b.nom);
    return d * tri.sens;
  });
}

class Explorateur {
  /** @type {Racine[]} */
  racines = $state([]);
  /** @type {string | null} */
  racine = $state(null);
  chemin = $state('/');
  /** @type {{ lire: boolean, ecrire: boolean, supprimer: boolean, partager: boolean, herite: string | null } | null} */
  droits = $state(null);
  /** @type {Element[]} */
  brut = $state([]);
  chargement = $state(false);
  /** @type {string | null} */
  erreur = $state(null);
  vue = $state(lirePreference('refile-vue', 'liste') === 'grille' ? 'grille' : 'liste');
  tri = $state({ cle: 'nom', sens: 1 });
  recherche = $state({
    texte: '',
    active: false,
    chargement: false,
    indexation: false,
    /** @type {Element[]} */
    resultats: [],
  });
  focus = $state(0);
  /** @type {number | null} */
  ancre = $state(null);
  /** Incrémenté à chaque nouveau contenu : déclenche l'apparition en cascade. */
  generation = $state(0);
  selection = new SvelteSet();

  elements = $derived.by(() => (this.recherche.active ? this.recherche.resultats : trier(this.brut, this.tri)));

  racineCourante = $derived(this.racines.find((r) => r.id === this.racine) ?? null);

  /** Nom affiché du lieu courant. */
  titre = $derived.by(() => {
    if (this.recherche.active) return `Résultats pour « ${this.recherche.texte} »`;
    if (!this.racine) return null;
    if (this.chemin === '/') return this.racineCourante?.nom ?? this.racine;
    return this.chemin.slice(this.chemin.lastIndexOf('/') + 1);
  });

  /** @type {AbortController | null} */
  #controleur = null;

  async chargerRacines() {
    const { racines } = await api('/racines');
    this.racines = racines;
  }

  /**
   * Ouvre un lieu. `historique` : 'push' (navigation), 'replace' ou null (retour arrière).
   * @param {string | null} racine
   * @param {string} [chemin]
   * @param {{ historique?: 'push' | 'replace' | null, focusNom?: string | null }} [options]
   */
  async ouvrir(racine, chemin = '/', { historique = 'push', focusNom = null } = {}) {
    ui.admin = false;
    this.#controleur?.abort();
    const controleur = new AbortController();
    this.#controleur = controleur;
    const remonte = racine === this.racine && this.chemin.startsWith(chemin) && chemin !== this.chemin;
    this.chargement = true;
    this.erreur = null;
    try {
      /** @type {Element[]} */
      let elements;
      /** @type {any} */
      let droits = null;
      if (!racine) {
        await this.chargerRacines();
        elements = this.racines.map((r) => ({
          cle: cleDe(r.id, '/'),
          racine: r.id,
          chemin: '/',
          nom: r.nom,
          dossier: true,
          taille: null,
          modifie: null,
          estRacine: true,
          lectureSeule: r.lectureSeule,
        }));
      } else {
        const r = await api(`/dossier?racine=${encodeURIComponent(racine)}&chemin=${encodeURIComponent(chemin)}`, {
          signal: controleur.signal,
        });
        droits = r.droits;
        elements = r.elements.map((/** @type {any} */ e) => ({ ...e, racine, chemin: joindre(r.chemin, e.nom), cle: cleDe(racine, joindre(r.chemin, e.nom)) }));
        chemin = r.chemin;
      }
      if (historique) {
        const url = urlLieu(racine, chemin);
        if (historique === 'push' && url !== location.pathname) history.pushState(null, '', url);
        else history.replaceState(null, '', url);
      }
      document.documentElement.dataset.sens = remonte ? 'remonte' : 'descend';
      const appliquer = () => {
        this.racine = racine;
        this.chemin = chemin;
        this.droits = droits;
        this.brut = elements;
        this.recherche.active = false;
        this.selection.clear();
        this.ancre = null;
        const trie = this.elements;
        const i = focusNom ? trie.findIndex((e) => e.nom === focusNom) : -1;
        this.focus = Math.max(0, i);
        this.generation += 1;
      };
      // Premier affichage : pas de transition, le contenu arrive directement.
      if (this.generation === 0) appliquer();
      else await transition(appliquer);
      document.title = `${this.titre ?? session.serveur} · Re:File`;
      annoncer(`${this.titre ?? 'Accueil'} : ${elements.length} élément${elements.length > 1 ? 's' : ''}`);
    } catch (erreur) {
      if (/** @type {Error} */ (erreur).name === 'AbortError') return;
      const e = /** @type {any} */ (erreur);
      if (e.statut === 404 || e.statut === 403) {
        this.racine = racine;
        this.chemin = chemin;
        this.brut = [];
        this.droits = null;
        this.erreur = e.statut === 404 ? "Ce dossier n'existe pas, ou vous n'y avez pas accès." : e.message;
        if (historique === 'push') history.pushState(null, '', urlLieu(racine, chemin));
      } else {
        toastErreur(erreur);
      }
    } finally {
      if (this.#controleur === controleur) this.chargement = false;
    }
  }

  recharger() {
    return this.ouvrir(this.racine, this.chemin, { historique: null });
  }

  /** Incrémenté quand l'élément mis en avant doit être ramené à l'écran. */
  revelation = $state(0);

  /**
   * Relit le lieu courant après une action, sans animation ni retour en haut.
   * `noms` : éléments à sélectionner (créés, renommés, arrivés).
   * @param {{ noms?: string[] }} [options]
   */
  async actualiser({ noms = [] } = {}) {
    if (this.recherche.active) {
      this.chercher(this.recherche.texte, { immediat: true });
      return;
    }
    if (!this.racine) return;
    const racine = this.racine;
    try {
      const r = await api(`/dossier?racine=${encodeURIComponent(racine)}&chemin=${encodeURIComponent(this.chemin)}`);
      if (racine !== this.racine || r.chemin !== this.chemin) return;
      this.droits = r.droits;
      this.brut = r.elements.map((/** @type {any} */ e) => ({ ...e, racine, chemin: joindre(r.chemin, e.nom), cle: cleDe(racine, joindre(r.chemin, e.nom)) }));
      const liste = this.elements;
      if (noms.length > 0) {
        this.selection.clear();
        const indices = noms.map((n) => liste.findIndex((e) => e.nom === n)).filter((i) => i >= 0);
        for (const i of indices) this.selection.add(liste[i].cle);
        if (indices.length > 0) {
          this.focus = Math.min(...indices);
          this.ancre = this.focus;
          this.revelation += 1;
        }
      } else {
        for (const cle of [...this.selection]) if (!liste.some((e) => e.cle === cle)) this.selection.delete(cle);
        this.focus = Math.max(0, Math.min(this.focus, liste.length - 1));
      }
    } catch (erreur) {
      // Le dossier courant a disparu (déplacé, mis à la corbeille) : retour à son parent.
      if (/** @type {any} */ (erreur).statut === 404) await this.ouvrir(racine, parentDe(this.chemin), { historique: 'replace' });
      else toastErreur(erreur);
    }
  }

  /** Dossier parent (ou accueil). */
  remonter() {
    if (this.recherche.active) {
      this.fermerRecherche();
      return Promise.resolve();
    }
    if (!this.racine) return Promise.resolve();
    const nom = this.chemin === '/' ? this.racineCourante?.nom ?? null : this.chemin.slice(this.chemin.lastIndexOf('/') + 1);
    if (this.chemin === '/') return this.ouvrir(null, '/', { focusNom: nom });
    return this.ouvrir(this.racine, parentDe(this.chemin), { focusNom: nom });
  }

  /** @param {'liste' | 'grille'} vue */
  changerVue(vue) {
    transition(() => {
      this.vue = vue;
    });
    ecrirePreference('refile-vue', vue);
  }

  /** @param {string} cle */
  trierPar(cle) {
    if (this.tri.cle === cle) this.tri.sens = -this.tri.sens;
    else this.tri = { cle, sens: cle === 'nom' ? 1 : -1 };
  }

  /* ---------- Sélection ---------- */

  /**
   * @param {number} i
   * @param {{ ctrl?: boolean, shift?: boolean }} [mode]
   */
  selectionner(i, { ctrl = false, shift = false } = {}) {
    const liste = this.elements;
    const el = liste[i];
    if (!el) return;
    if (shift && this.ancre !== null) {
      if (!ctrl) this.selection.clear();
      const [de, a] = this.ancre < i ? [this.ancre, i] : [i, this.ancre];
      for (let k = de; k <= a; k += 1) this.selection.add(liste[k].cle);
    } else if (ctrl) {
      if (this.selection.has(el.cle)) this.selection.delete(el.cle);
      else this.selection.add(el.cle);
      this.ancre = i;
    } else {
      this.selection.clear();
      this.selection.add(el.cle);
      this.ancre = i;
    }
    this.focus = i;
  }

  toutSelectionner() {
    for (const e of this.elements) this.selection.add(e.cle);
  }

  deselectionner() {
    this.selection.clear();
    this.ancre = null;
  }

  /** Éléments sélectionnés, ou l'élément qui a le focus. */
  cibles() {
    const choisis = this.elements.filter((e) => this.selection.has(e.cle));
    if (choisis.length > 0) return choisis;
    const courant = this.elements[this.focus];
    return courant ? [courant] : [];
  }

  /* ---------- Recherche ---------- */

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #minuteur;
  /** @type {AbortController | null} */
  #controleurRecherche = null;

  /** @param {string} texte */
  chercher(texte, { immediat = false } = {}) {
    if (ui.admin && texte.trim()) this.ouvrir(this.racine, this.chemin);
    this.recherche.texte = texte;
    clearTimeout(this.#minuteur);
    if (texte.trim().length === 0) {
      this.fermerRecherche();
      return;
    }
    this.#minuteur = setTimeout(() => this.#lancerRecherche(texte), immediat ? 0 : 220);
  }

  /** @param {string} texte */
  async #lancerRecherche(texte) {
    this.#controleurRecherche?.abort();
    const controleur = new AbortController();
    this.#controleurRecherche = controleur;
    this.recherche.chargement = true;
    try {
      const r = await api(`/recherche?q=${encodeURIComponent(texte)}`, { signal: controleur.signal });
      const noms = new Map(this.racines.map((x) => [x.id, x.nom]));
      const resultats = r.resultats.map((/** @type {any} */ e) => ({
        ...e,
        cle: cleDe(e.racine, e.chemin),
        sous: `${noms.get(e.racine) ?? e.racine}${parentDe(e.chemin) === '/' ? '' : parentDe(e.chemin)}`,
      }));
      transition(() => {
        this.recherche.resultats = resultats;
        this.recherche.indexation = r.indexation;
        this.recherche.active = true;
        this.selection.clear();
        this.ancre = null;
        this.focus = 0;
        this.generation += 1;
      });
      annoncer(`${resultats.length} résultat${resultats.length > 1 ? 's' : ''} pour ${texte}`);
    } catch (erreur) {
      if (/** @type {Error} */ (erreur).name !== 'AbortError') toastErreur(erreur);
    } finally {
      if (this.#controleurRecherche === controleur) this.recherche.chargement = false;
    }
  }

  fermerRecherche() {
    clearTimeout(this.#minuteur);
    this.#controleurRecherche?.abort();
    this.recherche.texte = '';
    this.recherche.chargement = false;
    if (this.recherche.active) {
      transition(() => {
        this.recherche.active = false;
        this.recherche.resultats = [];
        this.selection.clear();
        this.focus = 0;
      });
    }
  }
}

export const ex = new Explorateur();
