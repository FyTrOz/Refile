// Lecture du flux converti (MP4 fragmenté produit par ffmpeg) dans une
// MediaSource.
//
// Donné directement à <video src>, ce flux sans plages (Range) casse au bout de
// quelques secondes : Chrome coupe la connexion quand son tampon est plein puis
// redemande « bytes=N- », que le serveur ne sait pas servir (le flux est
// produit à la volée). Ici une seule requête est lue d'un bout à l'autre, au
// rythme de la lecture : le téléchargement s'arrête quand assez d'avance est
// prise (le serveur suspend alors ffmpeg), et ce qui est loin derrière est
// libéré.

/** Secondes chargées d'avance au plus. */
const AVANCE = 30;
/** Secondes gardées derrière la lecture (petits retours en arrière). */
const ARRIERE = 20;
/** Taille d'un ajout au tampon, ou délai au bout duquel on ajoute quand même. */
const LOT = 256 * 1024;
const DELAI_LOT_MS = 200;

export class ErreurFlux extends Error {
  /** @param {string} message @param {number | null} statut */
  constructor(message, statut = null) {
    super(message);
    this.name = 'ErreurFlux';
    this.statut = statut;
  }
}

/**
 * Type MIME annoncé à la MediaSource pour le flux d'une analyse.
 * @param {{ video: { codec: string, profil?: string | null, hauteur?: number | null, copiable: boolean } | null, pistes: unknown[] }} analyse
 * @param {{ convertir?: boolean }} [options] convertir : image réencodée en H.264
 */
export function typeFlux(analyse, { convertir = false } = {}) {
  const codecs = [];
  const v = analyse.video;
  if (v) {
    const dix = /10/.test(String(v.profil ?? ''));
    if (convertir || !v.copiable || v.codec === 'h264') codecs.push('avc1.640033');
    else if (v.codec === 'hevc') codecs.push(`hvc1.${dix ? '2.4' : '1.6'}.L${(v.hauteur ?? 0) > 1080 ? 153 : 123}.B0`);
    else if (v.codec === 'vp9') codecs.push(dix ? 'vp09.02.40.10' : 'vp09.00.40.08');
    else if (v.codec === 'av1') codecs.push(dix ? 'av01.0.08M.10' : 'av01.0.08M.08');
    else codecs.push('avc1.640033');
  }
  if (analyse.pistes.length > 0) codecs.push('mp4a.40.2');
  return `${v ? 'video' : 'audio'}/mp4; codecs="${codecs.join(', ')}"`;
}

/** La MediaSource sait-elle lire ce type ? @param {string} type */
export function mseDisponible(type) {
  try {
    return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(type);
  } catch {
    return false;
  }
}

/** @param {Uint8Array<ArrayBuffer>[]} morceaux @param {number} taille @returns {Uint8Array<ArrayBuffer>} */
function assembler(morceaux, taille) {
  if (morceaux.length === 1) return morceaux[0];
  const lot = new Uint8Array(taille);
  let i = 0;
  for (const m of morceaux) {
    lot.set(m, i);
    i += m.length;
  }
  return lot;
}

/**
 * Lit `url` dans une MediaSource attachée à `video` (à donner en `src`).
 * `duree` : durée attendue (s) depuis le début du flux, si connue.
 * `surEchec` : appelé une fois en cas d'erreur (ErreurFlux pour une réponse
 * refusée, NotSupportedError si le type est refusé, TypeError pour une
 * coupure réseau) ; jamais après arreter().
 * @param {HTMLVideoElement} video
 * @param {string} url
 * @param {{ type: string, duree?: number | null, surEchec: (erreur: Error) => void }} options
 */
export function lireFlux(video, url, { type, duree = null, surEchec }) {
  const ms = new MediaSource();
  const adresse = URL.createObjectURL(ms);
  const controleur = new AbortController();
  const { signal } = controleur;

  /** @param {EventTarget} cible @param {string} evenement */
  const attendre = (cible, evenement) =>
    new Promise((resoudre, rejeter) => {
      const fin = () => {
        signal.removeEventListener('abort', abandon);
        resoudre(undefined);
      };
      const abandon = () => {
        cible.removeEventListener(evenement, fin);
        rejeter(new DOMException('Lecture arrêtée.', 'AbortError'));
      };
      cible.addEventListener(evenement, fin, { once: true });
      signal.addEventListener('abort', abandon, { once: true });
    });

  /** @param {number} ms */
  const pause = (ms) =>
    new Promise((resoudre, rejeter) => {
      const minuteur = setTimeout(() => {
        signal.removeEventListener('abort', abandon);
        resoudre(undefined);
      }, ms);
      const abandon = () => {
        clearTimeout(minuteur);
        rejeter(new DOMException('Lecture arrêtée.', 'AbortError'));
      };
      signal.addEventListener('abort', abandon, { once: true });
    });

  /**
   * Libère ce qui est derrière la lecture, au-delà de `garde` secondes. Rend
   * true si quelque chose a été libéré.
   * @param {SourceBuffer} sb @param {number} garde
   */
  async function liberer(sb, garde) {
    const limite = video.currentTime - garde;
    if (sb.buffered.length === 0 || sb.buffered.start(0) >= limite - 0.5) return false;
    sb.remove(0, limite);
    await attendre(sb, 'updateend');
    return true;
  }

  /** @param {SourceBuffer} sb @param {Uint8Array<ArrayBuffer>} octets */
  async function ajouter(sb, octets) {
    await liberer(sb, ARRIERE + 5);
    for (;;) {
      try {
        sb.appendBuffer(octets);
        await attendre(sb, 'updateend');
        return;
      } catch (erreur) {
        if (/** @type {Error} */ (erreur).name !== 'QuotaExceededError') throw erreur;
        // Tampon plein (gros débit) : on ne garde presque rien derrière, sinon
        // on attend que la lecture avance.
        if (!(await liberer(sb, 1))) await pause(500);
      }
    }
  }

  /** Assez d'avance : le téléchargement attend la lecture. */
  async function patienter() {
    for (;;) {
      const b = video.buffered;
      const avance = b.length > 0 ? b.end(b.length - 1) - video.currentTime : 0;
      if (avance < AVANCE) return;
      await pause(500);
    }
  }

  (async () => {
    await attendre(ms, 'sourceopen');
    URL.revokeObjectURL(adresse);
    const sb = ms.addSourceBuffer(type);
    if (duree && Number.isFinite(duree) && duree > 0) ms.duration = duree;
    const reponse = await fetch(url, { credentials: 'same-origin', signal });
    if (!reponse.ok || !reponse.body) {
      const corps = await reponse.json().catch(() => null);
      throw new ErreurFlux(corps?.erreur ?? `Lecture impossible (erreur ${reponse.status}).`, reponse.status);
    }
    const lecteur = reponse.body.getReader();
    /** @type {Uint8Array<ArrayBuffer>[]} */
    let morceaux = [];
    let taille = 0;
    let dernierAjout = Date.now();
    let premier = true;
    for (;;) {
      const { done, value } = await lecteur.read();
      if (value) {
        morceaux.push(value);
        taille += value.length;
      }
      if (taille > 0 && (done || taille >= LOT || Date.now() - dernierAjout >= DELAI_LOT_MS)) {
        const lot = assembler(morceaux, taille);
        morceaux = [];
        taille = 0;
        await ajouter(sb, lot);
        dernierAjout = Date.now();
        // Première image un peu après 0 (image clé copiée) : on s'y place.
        if (premier && sb.buffered.length > 0) {
          premier = false;
          if (video.currentTime < sb.buffered.start(0)) video.currentTime = sb.buffered.start(0);
        }
        if (!done) await patienter();
      }
      if (done) break;
    }
    if (ms.readyState === 'open') {
      if (sb.updating) await attendre(sb, 'updateend');
      ms.endOfStream();
    }
  })().catch((erreur) => {
    if (signal.aborted || erreur?.name === 'AbortError') return;
    surEchec(erreur);
  });

  return {
    adresse,
    arreter() {
      controleur.abort();
    },
  };
}
