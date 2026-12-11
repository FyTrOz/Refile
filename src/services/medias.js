// =============================================================================
// Refile : vidéo et son avec ffmpeg (facultatif).
//
//   - analyser : durée, définition, pistes son et sous-titres (ffprobe), et si
//     le navigateur peut lire le fichier tel quel ;
//   - image : une image du film à un instant donné, en WebP mis en cache
//     (miniature, panneau de détails, survol de la barre de lecture) ;
//   - flux : le film en MP4 fragmenté, l'image copiée telle quelle et le son
//     converti en AAC stéréo, pour les pistes que le navigateur ne décode pas
//     (AC3, E-AC3, DTS, TrueHD...). On cherche dans le film en relançant le
//     flux à partir d'un instant.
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

const LARGEURS_IMAGE = [256, 640];
const MAX_ANALYSES = 400;
const DELAI_ANALYSE_MS = 20_000;
const DELAI_IMAGE_MS = 30_000;
const IMAGES_SIMULTANEES = 2;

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
          codec: video.codec_name ?? '?',
          profil: video.profile ?? null,
          largeur: nombre(video.width),
          hauteur: nombre(video.height),
          ips: cadence(video.avg_frame_rate) ?? cadence(video.r_frame_rate),
          hdr: /smpte2084|arib-std-b67/.test(String(video.color_transfer ?? '')),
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

export function creerMedias({ config }) {
  const ffmpeg = config.ffmpeg;
  const ffprobe = config.ffprobe;
  let disponible = false;

  /** Vérifie une fois que ffmpeg et ffprobe répondent. */
  const pret = (async () => {
    if (!ffmpeg || !ffprobe) return false;
    try {
      await executer(ffmpeg, ['-hide_banner', '-version'], { delai: 10_000 });
      await executer(ffprobe, ['-hide_banner', '-version'], { delai: 10_000 });
      disponible = true;
    } catch {
      disponible = false;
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

  /** Instant d'une miniature par défaut : 10 % du film, sans dépasser 5 minutes. */
  function instantParDefaut(duree) {
    if (!duree) return 1;
    return Math.min(300, Math.max(0, duree * 0.1));
  }

  async function genererImage(reel, cible, instant, largeur) {
    const args = ['-nostdin', ...ENTREE, '-ss', instant.toFixed(2), '-i', `file:${reel}`, '-map', '0:v:0', '-frames:v', '1', '-an', '-sn',
      '-vf', `scale=${largeur}:-2:flags=bilinear`, '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'];
    let jpeg = await executer(ffmpeg, args, { delai: DELAI_IMAGE_MS, max: 16 * 1024 * 1024 });
    // Instant au-delà de la fin (durée inexacte) : on reprend au début.
    if (jpeg.length === 0 && instant > 0) {
      args[ENTREE.length + 2] = '0';
      jpeg = await executer(ffmpeg, args, { delai: DELAI_IMAGE_MS, max: 16 * 1024 * 1024 });
    }
    if (jpeg.length === 0) throw new Error('Aucune image dans ce fichier.');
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

  /**
   * Image du film (WebP en cache). `instant` en secondes, ou null pour la
   * miniature par défaut. Rend le chemin du fichier.
   */
  async function image(reel, stat, { instant = null, largeur = 256 } = {}) {
    if (!(await pret)) throw new Error('ffmpeg indisponible.');
    const l = LARGEURS_IMAGE.includes(largeur) ? largeur : LARGEURS_IMAGE[0];
    let t = instant;
    if (t === null) {
      const a = await analyser(reel, stat).catch(() => null);
      if (a && !a.video) throw new Error("Pas d'image dans ce fichier.");
      t = instantParDefaut(a?.duree);
    }
    t = Math.max(0, Math.round(t));
    const cle = crypto.createHash('sha256').update(`video|${empreinte(reel, stat)}|${t}|${l}`).digest('hex');
    const cible = path.join(config.dossierMiniatures, cle.slice(0, 2), `${cle}.webp`);
    try {
      await fs.access(cible);
      return cible;
    } catch {
      // À générer.
    }
    if (!enVol.has(cible)) {
      enVol.set(cible, planifier(() => genererImage(reel, cible, t, l)).finally(() => enVol.delete(cible)));
    }
    await enVol.get(cible);
    return cible;
  }

  /* ---------- Flux converti ---------- */

  const flux = new Set();

  /**
   * Envoie le fichier en MP4 fragmenté à partir de `debut` (s), avec la piste
   * son `piste`. Rend false si trop de conversions tournent déjà.
   */
  function diffuser(reel, analyse, { debut = 0, piste = null }, req, res) {
    if (flux.size >= config.conversionsMax) return false;
    const args = ['-nostdin', ...ENTREE];
    if (debut > 0) args.push('-ss', debut.toFixed(2));
    args.push('-i', `file:${reel}`);
    const video = analyse.video;
    if (video) args.push('-map', '0:v:0');
    const indexSon = piste ?? analyse.piste;
    if (indexSon !== null && indexSon !== undefined && analyse.pistes[indexSon]) args.push('-map', `0:a:${indexSon}`);
    if (video) {
      if (video.copiable) {
        args.push('-c:v', 'copy');
        if (video.codec === 'hevc') args.push('-tag:v', 'hvc1');
      } else {
        // Image illisible par le navigateur (MPEG-2, DivX...) : réencodée, plus coûteux.
        args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p');
      }
    }
    args.push('-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-sn', '-dn', '-map_metadata', '-1',
      '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', 'pipe:1');

    const enfant = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    flux.add(enfant);
    const arreter = () => {
      if (enfant.exitCode === null) enfant.kill('SIGKILL');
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
    enfant.stdout.pipe(res);
    return true;
  }

  return {
    pret,
    get disponible() {
      return disponible;
    },
    analyser,
    image,
    diffuser,
    LARGEURS_IMAGE,
  };
}
