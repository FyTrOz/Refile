// =============================================================================
// Refile : vidéo et son avec ffmpeg (facultatif).
//
//   - analyser : durée, définition, pistes son et sous-titres (ffprobe), et si
//     le navigateur peut lire le fichier tel quel ;
//   - image : une image du film à un instant donné, en WebP mis en cache
//     (miniature, panneau de détails, survol de la barre de lecture). Seule
//     l'image clé la plus proche est décodée (rapide même en 2160p HEVC), les
//     sources HDR (PQ, HLG) sont ramenées en SDR (zscale + tonemap), et la
//     miniature par défaut évite les images noires ou unies (générique, fondu) ;
//   - flux : le film en MP4 fragmenté, l'image copiée telle quelle et le son
//     converti en AAC stéréo, pour les pistes que le navigateur ne décode pas
//     (AC3, E-AC3, DTS, TrueHD...). Si le navigateur ne décode pas l'image
//     (HEVC sans décodeur matériel), elle est réencodée en H.264 720p. On
//     cherche dans le film en relançant le flux à partir d'un instant.
//
// Sécurité : ffmpeg est lancé sans shell, avec un tableau d'arguments, sur un
// chemin déjà confiné (préfixe file:), limité au protocole « file » et à une
// liste de démultiplexeurs : une liste de lecture HLS ou un fichier « concat »
// déguisé en .mkv ne peut pas lui faire lire d'autres fichiers.
// Sans ffmpeg, tout se dégrade proprement : pas d'image, lecture directe.
// =============================================================================

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream';
import sharp from 'sharp';

// Démultiplexeurs autorisés (ni hls, ni concat, ni image2, ni tee...).
const FORMATS = [
  'matroska', 'webm', 'mov', 'mp4', 'm4a', '3gp', 'avi', 'asf', 'mpeg', 'mpegts', 'mpegvideo', 'flv', 'ogg',
  'wav', 'w64', 'mp3', 'aac', 'ac3', 'eac3', 'dts', 'truehd', 'flac', 'aiff', 'caf', 'h264', 'hevc', 'm4v',
].join(',');
const ENTREE = ['-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file', '-format_whitelist', FORMATS];

// Ce que Chrome, Firefox et Safari lisent sans aide.
const CONTENEURS_DIRECTS = /(^|,)(mov|mp4|m4a|matroska|webm|ogg|mp3|flac|wav|aac)(,|$)/;
const VIDEOS_DIRECTES = new Set(['h264', 'vp8', 'vp9', 'av1']);
const VIDEOS_COPIABLES = new Set(['h264', 'hevc', 'vp9', 'av1']);
const SONS_DIRECTS = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_s16le', 'pcm_f32le']);

// Fonctions de transfert HDR que zscale sait linéariser.
const TRANSFERTS_HDR = new Set(['smpte2084', 'arib-std-b67']);

const LARGEURS_IMAGE = [256, 640];
const MAX_ANALYSES = 400;
const DELAI_ANALYSE_MS = 20_000;
const DELAI_IMAGE_MS = 30_000;
const IMAGES_SIMULTANEES = 2;
// Un échec n'est retenu que quelques minutes (disque en veille, serveur chargé...).
const DUREE_ECHEC_MS = 5 * 60_000;
const MAX_ECHECS = 500;
// Change quand la façon de produire les images change : les anciennes sont refaites.
const VERSION_IMAGES = 2;
// Largeur maximale d'une vidéo réencodée pour le navigateur.
const LARGEUR_CONVERSION = 1280;

/** Moments essayés pour la miniature par défaut, en fraction de la durée. */
const FRACTIONS_MINIATURE = [0.15, 0.3, 0.5, 0.7];

/** Lance un programme et rassemble sa sortie (bornée), avec un délai maximal. */
function executer(programme, args, { delai, max = 8 * 1024 * 1024 } = {}) {
  return new Promise((resoudre, rejeter) => {
    let enfant;
    try {
      enfant = spawn(programme, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (erreur) {
      rejeter(erreur);
      return;
    }
    const morceaux = [];
    let taille = 0;
    let erreurs = '';
    const minuteur = delai ? setTimeout(() => enfant.kill('SIGKILL'), delai) : null;
    enfant.stdout.on('data', (m) => {
      taille += m.length;
      if (taille > max) enfant.kill('SIGKILL');
      else morceaux.push(m);
    });
    enfant.stderr.on('data', (m) => {
      if (erreurs.length < 4000) erreurs += m;
    });
    enfant.on('error', (e) => {
      clearTimeout(minuteur);
      rejeter(e);
    });
    enfant.on('close', (code) => {
      clearTimeout(minuteur);
      if (code === 0) resoudre(Buffer.concat(morceaux));
      else rejeter(new Error(erreurs.trim() || `${path.basename(programme)} : code ${code}`));
    });
  });
}

function nombre(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** « 30000/1001 » → 29.97 */
function cadence(texte) {
  const [a, b] = String(texte ?? '').split('/').map(Number);
  if (!a || !b) return null;
  return Math.round((a / b) * 100) / 100;
}

function langue(flux) {
  const l = flux.tags?.language;
  return l && l !== 'und' ? l : null;
}

/** Résumé utile d'une sortie ffprobe. */
export function resumer(sonde) {
  const flux = sonde.streams ?? [];
  const format = sonde.format ?? {};
  const video = flux.find((f) => f.codec_type === 'video' && !f.disposition?.attached_pic);
  const sons = flux.filter((f) => f.codec_type === 'audio');
  const sousTitres = flux.filter((f) => f.codec_type === 'subtitle');
  const conteneur = String(format.format_name ?? '');
  const duree = nombre(format.duration) ?? nombre(video?.duration) ?? nombre(sons[0]?.duration);

  const pistes = sons.map((s, i) => ({
    index: i,
    codec: s.codec_name ?? '?',
    canaux: nombre(s.channels),
    disposition: s.channel_layout ?? null,
    langue: langue(s),
    titre: s.tags?.title ?? null,
    defaut: Boolean(s.disposition?.default),
    directe: SONS_DIRECTS.has(s.codec_name),
  }));
  const parDefaut = pistes.find((p) => p.defaut) ?? pistes[0] ?? null;

  const videoDirecte = !video || VIDEOS_DIRECTES.has(video.codec_name);
  const direct = CONTENEURS_DIRECTS.test(conteneur) && videoDirecte && (!parDefaut || parDefaut.directe);

  return {
    duree,
    conteneur,
    debit: nombre(format.bit_rate),
    titre: format.tags?.title ?? null,
    video: video
      ? {
          // Numéro du flux dans le fichier : jamais la pochette jointe (attached_pic).
          flux: nombre(video.index),
          codec: video.codec_name ?? '?',
          profil: video.profile ?? null,
          largeur: nombre(video.width),
          hauteur: nombre(video.height),
          ips: cadence(video.avg_frame_rate) ?? cadence(video.r_frame_rate),
          hdr: TRANSFERTS_HDR.has(video.color_transfer),
          transfert: video.color_transfer ?? null,
          plage: video.color_range ?? null,
          copiable: VIDEOS_COPIABLES.has(video.codec_name),
        }
      : null,
    pistes,
    piste: parDefaut?.index ?? null,
    sousTitres: sousTitres.map((s) => ({ codec: s.codec_name ?? '?', langue: langue(s), titre: s.tags?.title ?? null })),
    // Lecture sans conversion possible ; sinon, le flux converti.
    direct,
  };
}

/* ---------- Arguments de ffmpeg (fonctions pures, testées) ---------- */

/** Instants (s) essayés pour la miniature par défaut, dans l'ordre. */
export function instantsMiniature(duree) {
  if (!Number.isFinite(duree) || duree <= 0) return [1];
  if (duree < 4) return [0];
  return FRACTIONS_MINIATURE.map((f) => Math.round(duree * f * 10) / 10);
}

/** HDR (PQ ou HLG) vers SDR BT.709 : lumière linéaire (zscale), tonemap, puis BT.709 8 bits. */
function conversionHdr(video) {
  return [
    'format=yuv420p10le',
    `zscale=tin=${video.transfert}:min=bt2020nc:pin=bt2020:rin=${video.plage === 'pc' ? 'pc' : 'tv'}:t=linear:npl=100`,
    'format=gbrpf32le',
    'zscale=p=bt709',
    'tonemap=tonemap=mobius:desat=0',
    'zscale=t=bt709:m=bt709:r=tv',
    'format=yuv420p',
  ];
}

const aConvertirEnSdr = (video, tonemap) => Boolean(tonemap && video && TRANSFERTS_HDR.has(video.transfert));

/**
 * Filtres d'une image du film : réduite à `largeur` en pixels carrés (on réduit
 * avant la conversion HDR, bien moins coûteuse ainsi), puis 8 bits 4:2:0.
 * `tonemap` : ffmpeg dispose de zscale et tonemap.
 */
export function filtresImage(largeur, video, { tonemap = false } = {}) {
  const etapes = [`scale=${largeur}:trunc(${largeur}/dar/2)*2:flags=bilinear`, 'setsar=1'];
  if (aConvertirEnSdr(video, tonemap)) etapes.push(...conversionHdr(video));
  else etapes.push('format=yuv420p');
  return etapes.join(',');
}

/**
 * Extraction d'une image en JPEG sur la sortie standard. `rapide` : recherche
 * sur l'image clé qui précède l'instant et décodage des seules images clés
 * (une image 2160p HEVC au lieu de plusieurs dizaines).
 */
export function argumentsImage(reel, { instant, filtres, flux = null, rapide = true }) {
  return [
    '-nostdin', ...ENTREE,
    ...(rapide ? ['-skip_frame', 'nokey', '-noaccurate_seek'] : []),
    '-ss', Math.max(0, instant).toFixed(2), '-i', `file:${reel}`,
    '-map', Number.isInteger(flux) ? `0:${flux}` : '0:v:0', '-frames:v', '1', '-an', '-sn', '-dn',
    '-vf', filtres, '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3', 'pipe:1',
  ];
}

/**
 * Note d'une image d'après les statistiques de sharp : terne si presque noire
 * ou presque unie (fondu, générique, carton).
 */
export function noterImage(stats) {
  const canaux = stats.channels.slice(0, 3);
  while (canaux.length < 3) canaux.push(canaux[0]);
  const [r, v, b] = canaux;
  const luminance = 0.2126 * r.mean + 0.7152 * v.mean + 0.0722 * b.mean;
  const contraste = (r.stdev + v.stdev + b.stdev) / 3;
  return {
    luminance,
    contraste,
    terne: luminance < 32 || contraste < 14,
    score: Math.min(luminance, 140) + contraste,
  };
}

/** Filtres d'une vidéo réencodée pour le navigateur : 720p au plus, SDR 8 bits. */
export function filtresConversion(video, { tonemap = false } = {}) {
  const etapes = [`scale='min(${LARGEUR_CONVERSION},iw)':-2`];
  if (aConvertirEnSdr(video, tonemap)) etapes.push(...conversionHdr(video));
  else etapes.push('format=yuv420p');
  return etapes.join(',');
}

/**
 * Arguments du flux MP4 fragmenté à partir de `debut` (s), avec la piste son
 * `piste`. `convertir` : l'image est réencodée en H.264 même si elle pourrait
 * être copiée (le navigateur ne la décode pas).
 */
export function argumentsFlux(reel, analyse, { debut = 0, piste = null, convertir = false, tonemap = false } = {}) {
  const args = ['-nostdin', ...ENTREE];
  if (debut > 0) args.push('-ss', debut.toFixed(2));
  args.push('-i', `file:${reel}`);
  const video = analyse.video;
  if (video) args.push('-map', Number.isInteger(video.flux) ? `0:${video.flux}` : '0:v:0');
  const indexSon = piste ?? analyse.piste;
  if (indexSon !== null && indexSon !== undefined && analyse.pistes[indexSon]) args.push('-map', `0:a:${indexSon}`);
  if (video) {
    if (video.copiable && !convertir) {
      args.push('-c:v', 'copy');
      if (video.codec === 'hevc') args.push('-tag:v', 'hvc1');
    } else {
      // Image illisible par le navigateur (HEVC sans décodeur, MPEG-2, DivX...) :
      // réencodée, plus coûteux. Une image clé toutes les 2 s environ : le
      // navigateur reçoit un premier fragment sans attendre.
      args.push('-vf', filtresConversion(video, { tonemap }), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
        '-pix_fmt', 'yuv420p', '-g', '48');
    }
  }
  args.push('-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-sn', '-dn', '-map_metadata', '-1',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', 'pipe:1');
  return args;
}

/** Erreur d'une image abandonnée : plus personne ne l'attend. */
class Abandon extends Error {
  constructor() {
    super('Image abandonnée.');
    this.name = 'AbortError';
  }
}

export function creerMedias({ config }) {
  const ffmpeg = config.ffmpeg;
  const ffprobe = config.ffprobe;
  let disponible = false;
  // zscale (libzimg) et tonemap présents : conversion HDR vers SDR possible.
  let tonemap = false;

  /** Vérifie une fois que ffmpeg et ffprobe répondent, et ce que sait ffmpeg. */
  const pret = (async () => {
    if (!ffmpeg || !ffprobe) return false;
    try {
      await executer(ffmpeg, ['-hide_banner', '-version'], { delai: 10_000 });
      await executer(ffprobe, ['-hide_banner', '-version'], { delai: 10_000 });
      disponible = true;
    } catch {
      disponible = false;
    }
    if (disponible) {
      try {
        const filtres = (await executer(ffmpeg, ['-hide_banner', '-filters'], { delai: 10_000 })).toString('utf8');
        tonemap = /\szscale\s/.test(filtres) && /\stonemap\s/.test(filtres);
      } catch {
        tonemap = false;
      }
    }
    return disponible;
  })();

  const analyses = new Map();
  const empreinte = (reel, stat) => `${reel}|${stat.size}|${Math.round(stat.mtimeMs)}`;

  /** Analyse d'un fichier (mise en mémoire). */
  async function analyser(reel, stat) {
    if (!(await pret)) return null;
    const cle = empreinte(reel, stat);
    if (analyses.has(cle)) {
      const v = analyses.get(cle);
      analyses.delete(cle);
      analyses.set(cle, v);
      return v;
    }
    const promesse = executer(
      ffprobe,
      [...ENTREE, '-print_format', 'json', '-show_format', '-show_streams', '-i', `file:${reel}`],
      { delai: DELAI_ANALYSE_MS, max: 4 * 1024 * 1024 },
    ).then((sortie) => resumer(JSON.parse(sortie.toString('utf8'))));
    analyses.set(cle, promesse);
    if (analyses.size > MAX_ANALYSES) analyses.delete(analyses.keys().next().value);
    try {
      return await promesse;
    } catch (erreur) {
      analyses.delete(cle);
      throw erreur;
    }
  }

  /* ---------- Images ---------- */

  const enVol = new Map();
  const attente = [];
  let actives = 0;

  function suivante() {
    if (actives >= IMAGES_SIMULTANEES || attente.length === 0) return;
    actives += 1;
    const { tache, resoudre, rejeter } = attente.shift();
    tache()
      .then(resoudre, rejeter)
      .finally(() => {
        actives -= 1;
        suivante();
      });
  }

  const planifier = (tache) =>
    new Promise((resoudre, rejeter) => {
      attente.push({ tache, resoudre, rejeter });
      suivante();
    });

  /**
   * Une image JPEG à `instant` (vide si le fichier n'en a pas là). D'abord
   * l'image clé la plus proche ; si aucune n'est décodée (images clés mal
   * marquées), décodage exact. Si la conversion HDR échoue, image sans conversion.
   */
  async function extraire(reel, video, instant, largeur) {
    const chaines = [...new Set([filtresImage(largeur, video, { tonemap }), filtresImage(largeur, video)])];
    const lancer = (filtres, rapide) =>
      executer(ffmpeg, argumentsImage(reel, { instant, filtres, flux: video?.flux ?? null, rapide }), { delai: DELAI_IMAGE_MS, max: 16 * 1024 * 1024 });
    let derniere = null;
    for (const [i, filtres] of chaines.entries()) {
      let jpeg = null;
      try {
        jpeg = await lancer(filtres, true);
      } catch (erreur) {
        derniere = erreur;
        // Filtres refusés par ce ffmpeg : chaîne suivante.
        if (i < chaines.length - 1) continue;
      }
      if (jpeg?.length) return jpeg;
      try {
        jpeg = await lancer(filtres, false);
        if (jpeg.length) return jpeg;
      } catch (erreur) {
        derniere = erreur;
      }
    }
    if (derniere) throw derniere;
    return Buffer.alloc(0);
  }

  /**
   * Choisit l'image : à l'instant demandé, ou pour la miniature par défaut la
   * première qui ne soit ni noire ni unie parmi quelques moments du film (la
   * mieux notée sinon).
   */
  async function choisirImage(reel, analyse, instants, largeur, choisir) {
    const video = analyse?.video ?? null;
    let meilleure = null;
    let derniere = null;
    for (const t of instants) {
      let jpeg;
      try {
        jpeg = await extraire(reel, video, t, largeur);
      } catch (erreur) {
        derniere = erreur;
        continue;
      }
      if (!jpeg.length) continue;
      if (!choisir) return jpeg;
      const note = noterImage(await sharp(jpeg).stats());
      if (!meilleure || note.score > meilleure.note.score) meilleure = { jpeg, note };
      if (!note.terne) break;
    }
    if (meilleure) return meilleure.jpeg;
    // Instants au-delà de la fin (durée inexacte) : on reprend au début.
    if (instants.some((t) => t > 0)) {
      const jpeg = await extraire(reel, video, 0, largeur).catch((erreur) => {
        derniere = erreur;
        return Buffer.alloc(0);
      });
      if (jpeg.length) return jpeg;
    }
    throw derniere ?? new Error('Aucune image dans ce fichier.');
  }

  async function genererImage(reel, cible, { analyse, instants, largeur, choisir }) {
    const jpeg = await choisirImage(reel, analyse, instants, largeur, choisir);
    await fs.mkdir(path.dirname(cible), { recursive: true });
    const temporaire = `${cible}.${process.pid}.tmp`;
    try {
      await sharp(jpeg).webp({ quality: largeur > 300 ? 78 : 72 }).toFile(temporaire);
      await fs.rename(temporaire, cible);
    } catch (erreur) {
      await fs.rm(temporaire, { force: true });
      throw erreur;
    }
  }

  // Échecs récents : pas de nouvel essai avant DUREE_ECHEC_MS (jamais définitif).
  const echecs = new Map();
  function noterEchec(cible) {
    echecs.delete(cible);
    echecs.set(cible, Date.now() + DUREE_ECHEC_MS);
    if (echecs.size > MAX_ECHECS) echecs.delete(echecs.keys().next().value);
  }

  /**
   * Image du film (WebP en cache). `instant` en secondes, ou null pour la
   * miniature par défaut. `signal` : la demande est abandonnée (le navigateur
   * ne l'attend plus) ; une image encore en file d'attente n'est alors pas
   * produite. Rend le chemin du fichier.
   */
  async function image(reel, stat, { instant = null, largeur = 256, signal = null } = {}) {
    if (!(await pret)) throw new Error('ffmpeg indisponible.');
    const l = LARGEURS_IMAGE.includes(largeur) ? largeur : LARGEURS_IMAGE[0];
    const t = instant === null ? null : Math.max(0, Math.round(instant));
    const cle = crypto
      .createHash('sha256')
      .update(`video${VERSION_IMAGES}|${empreinte(reel, stat)}|${t ?? 'defaut'}|${l}`)
      .digest('hex');
    const cible = path.join(config.dossierMiniatures, cle.slice(0, 2), `${cle}.webp`);
    try {
      await fs.access(cible);
      return cible;
    } catch {
      // À générer.
    }
    if ((echecs.get(cible) ?? 0) > Date.now()) throw new Error('Pas d’image pour ce fichier (échec récent).');
    if (signal?.aborted) throw new Abandon();

    let entree = enVol.get(cible);
    const premiere = !entree;
    if (premiere) {
      entree = { interesses: 0, promesse: null };
      enVol.set(cible, entree);
    }
    // Compté avant de planifier : la tâche peut démarrer tout de suite.
    entree.interesses += 1;
    const partir = () => {
      entree.interesses -= 1;
    };
    signal?.addEventListener('abort', partir, { once: true });
    if (premiere) {
      const moi = entree;
      moi.promesse = planifier(async () => {
        if (moi.interesses <= 0) {
          enVol.delete(cible);
          throw new Abandon();
        }
        const analyse = await analyser(reel, stat).catch(() => null);
        if (analyse && !analyse.video) throw new Error("Pas d'image dans ce fichier.");
        await genererImage(reel, cible, {
          analyse,
          instants: t === null ? instantsMiniature(analyse?.duree) : [t],
          largeur: l,
          choisir: t === null,
        });
      })
        .then(
          () => echecs.delete(cible),
          (erreur) => {
            if (!(erreur instanceof Abandon)) noterEchec(cible);
            throw erreur;
          },
        )
        .finally(() => {
          if (enVol.get(cible) === moi) enVol.delete(cible);
        });
    }
    try {
      await entree.promesse;
    } finally {
      signal?.removeEventListener('abort', partir);
    }
    return cible;
  }

  /* ---------- Flux converti ---------- */

  const flux = new Set();

  /**
   * Envoie le fichier en MP4 fragmenté à partir de `debut` (s), avec la piste
   * son `piste` ; `convertir` : image réencodée en H.264. Rend false si trop
   * de conversions tournent déjà.
   */
  function diffuser(reel, analyse, { debut = 0, piste = null, convertir = false }, req, res) {
    // Demande abandonnée pendant l'analyse : son « close » est déjà passé, un
    // ffmpeg lancé maintenant ne serait jamais arrêté et garderait une place.
    if (req.destroyed || res.destroyed) return true;
    if (flux.size >= config.conversionsMax) return false;
    const args = argumentsFlux(reel, analyse, { debut, piste, convertir, tonemap });
    const video = analyse.video;

    const enfant = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    flux.add(enfant);
    const arreter = () => {
      // La place est libérée tout de suite : une recherche relance aussitôt un flux.
      flux.delete(enfant);
      if (enfant.exitCode === null && enfant.signalCode === null) enfant.kill('SIGKILL');
    };
    enfant.on('close', () => {
      flux.delete(enfant);
      if (!res.writableEnded) res.end();
    });
    enfant.on('error', () => {
      flux.delete(enfant);
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    req.on('close', arreter);
    res.on('close', arreter);
    res.setHeader('Content-Type', video ? 'video/mp4' : 'audio/mp4');
    res.setHeader('Cache-Control', 'no-store');
    // Les plages (Range) ne sont pas servies : le flux se lit d'un seul tenant.
    res.setHeader('Accept-Ranges', 'none');
    pipeline(enfant.stdout, res, (erreur) => {
      if (erreur) arreter();
    });
    return true;
  }

  return {
    pret,
    get disponible() {
      return disponible;
    },
    /** Conversion HDR vers SDR possible (zscale et tonemap). */
    get tonemap() {
      return tonemap;
    },
    analyser,
    image,
    diffuser,
    LARGEURS_IMAGE,
  };
}
