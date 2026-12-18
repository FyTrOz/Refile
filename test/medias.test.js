// Vidéo : arguments de ffmpeg (fonctions pures), choix de la miniature par
// défaut (jamais une image noire), conversion HDR vers SDR, file d'attente
// des images abandonnées. Les essais réels sont sautés sans ffmpeg/libx265.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, describe, test } from 'node:test';

import sharp from 'sharp';

import {
  argumentsFlux,
  argumentsImage,
  creerMedias,
  filtresConversion,
  filtresImage,
  instantsMiniature,
  noterImage,
  resumer,
} from '../src/services/medias.js';
import { typeFlux } from '../client/src/lib/flux-mse.js';

const FFMPEG = process.env.REFILE_FFMPEG || 'ffmpeg';
const FFPROBE = process.env.REFILE_FFPROBE || 'ffprobe';

const HDR = { flux: 0, codec: 'hevc', profil: 'Main 10', hauteur: 2160, transfert: 'smpte2084', plage: 'tv', copiable: true };
const SDR = { flux: 0, codec: 'h264', profil: 'High', hauteur: 1080, transfert: 'bt709', plage: 'tv', copiable: true };

// Pas de fichier gardé ouvert par libvips (Windows refuserait de nettoyer).
sharp.cache(false);

const stats = (moyenne, ecart) => ({ channels: [0, 1, 2].map(() => ({ mean: moyenne, stdev: ecart })) });

describe('arguments de ffmpeg', () => {
  test('miniature : plusieurs moments du film, jamais au tout début', () => {
    assert.deepEqual(instantsMiniature(2700), [405, 810, 1350, 1890]);
    assert.deepEqual(instantsMiniature(null), [1]);
    assert.deepEqual(instantsMiniature(Number.NaN), [1]);
    assert.deepEqual(instantsMiniature(2.5), [0]);
  });

  test('filtres : SDR réduite en 8 bits, sans conversion HDR', () => {
    const f = filtresImage(256, SDR, { tonemap: true });
    assert.match(f, /^scale=256:trunc\(256\/dar\/2\)\*2/);
    assert.match(f, /format=yuv420p$/);
    assert.doesNotMatch(f, /zscale|tonemap/);
  });

  test('filtres : HDR PQ ou HLG ramené en SDR BT.709, après la réduction', () => {
    const f = filtresImage(640, HDR, { tonemap: true });
    assert.ok(f.indexOf('scale=640') < f.indexOf('zscale'), 'réduire avant de convertir');
    assert.match(f, /zscale=tin=smpte2084:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=100/);
    assert.match(f, /tonemap=tonemap=mobius/);
    assert.match(f, /zscale=t=bt709:m=bt709:r=tv,format=yuv420p$/);
    assert.match(filtresImage(256, { ...HDR, transfert: 'arib-std-b67', plage: 'pc' }, { tonemap: true }), /tin=arib-std-b67:.*rin=pc/);
    // Sans zscale : image quand même, sans conversion.
    assert.doesNotMatch(filtresImage(256, HDR, { tonemap: false }), /zscale/);
    assert.doesNotMatch(filtresImage(256, null, { tonemap: true }), /zscale/);
  });

  test('image : recherche rapide sur l’image clé, flux vidéo désigné', () => {
    const a = argumentsImage('/srv/film.mkv', { instant: 405, filtres: 'f', flux: 2, rapide: true });
    const i = a.indexOf('-i');
    assert.ok(a.indexOf('-skip_frame') < i && a[a.indexOf('-skip_frame') + 1] === 'nokey');
    assert.ok(a.indexOf('-noaccurate_seek') < i);
    assert.ok(a.indexOf('-ss') < i, '-ss avant -i : recherche dans le conteneur');
    assert.equal(a[a.indexOf('-ss') + 1], '405.00');
    assert.equal(a[i + 1], 'file:/srv/film.mkv');
    assert.equal(a[a.indexOf('-map') + 1], '0:2');
    assert.ok(a.includes('-protocol_whitelist'));
    const lent = argumentsImage('/srv/film.mkv', { instant: -3, filtres: 'f', flux: null, rapide: false });
    assert.ok(!lent.includes('-skip_frame') && !lent.includes('-noaccurate_seek'));
    assert.equal(lent[lent.indexOf('-ss') + 1], '0.00');
    assert.equal(lent[lent.indexOf('-map') + 1], '0:v:0');
  });

  test('note : noire, unie ou terne refusée ; image contrastée acceptée', () => {
    assert.equal(noterImage(stats(2, 0.5)).terne, true, 'noire');
    assert.equal(noterImage(stats(20, 25)).terne, true, 'fondu sombre');
    assert.equal(noterImage(stats(128, 4)).terne, true, 'unie');
    assert.equal(noterImage(stats(90, 50)).terne, false);
    assert.ok(noterImage(stats(90, 50)).score > noterImage(stats(20, 25)).score);
    assert.equal(noterImage({ channels: [{ mean: 100, stdev: 40 }] }).terne, false, 'image en niveaux de gris');
  });

  test('flux : HEVC copié (hvc1), ou réencodé en H.264 720p SDR à la demande', () => {
    const analyse = { video: HDR, pistes: [{ index: 0 }, { index: 1 }], piste: 0 };
    const copie = argumentsFlux('/srv/e.mkv', analyse, { debut: 60, piste: 1, tonemap: true });
    assert.equal(copie[copie.indexOf('-c:v') + 1], 'copy');
    assert.equal(copie[copie.indexOf('-tag:v') + 1], 'hvc1');
    assert.ok(copie.includes('0:0') && copie.includes('0:a:1'));
    assert.ok(!copie.includes('-vf'));
    const conv = argumentsFlux('/srv/e.mkv', analyse, { convertir: true, tonemap: true });
    assert.equal(conv[conv.indexOf('-c:v') + 1], 'libx264');
    assert.ok(!conv.includes('-ss'), 'au début : pas de recherche');
    const vf = conv[conv.indexOf('-vf') + 1];
    assert.match(vf, /^scale='min\(1280,iw\)':-2/);
    assert.match(vf, /tonemap=tonemap=mobius/);
    assert.equal(conv[conv.indexOf('-pix_fmt') + 1], 'yuv420p');
    assert.doesNotMatch(filtresConversion(SDR, { tonemap: true }), /zscale/);
  });

  test('lecteur : type annoncé à la MediaSource selon l’image copiée ou réencodée', () => {
    const pistes = [{ index: 0 }];
    assert.equal(typeFlux({ video: HDR, pistes }), 'video/mp4; codecs="hvc1.2.4.L153.B0, mp4a.40.2"');
    assert.equal(typeFlux({ video: HDR, pistes }, { convertir: true }), 'video/mp4; codecs="avc1.640033, mp4a.40.2"');
    assert.equal(typeFlux({ video: { ...SDR, codec: 'mpeg4', copiable: false }, pistes: [] }), 'video/mp4; codecs="avc1.640033"');
    assert.equal(typeFlux({ video: null, pistes }), 'audio/mp4; codecs="mp4a.40.2"');
  });

  test('analyse : flux vidéo hors pochette jointe, transfert et plage', () => {
    const r = resumer({
      format: { format_name: 'matroska,webm', duration: '2700' },
      streams: [
        { index: 0, codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } },
        { index: 1, codec_type: 'video', codec_name: 'hevc', profile: 'Main 10', width: 3840, height: 2160, color_transfer: 'smpte2084', color_range: 'tv' },
        { index: 2, codec_type: 'audio', codec_name: 'eac3', channels: 6 },
      ],
    });
    assert.equal(r.video.flux, 1);
    assert.equal(r.video.hdr, true);
    assert.equal(r.video.transfert, 'smpte2084');
    assert.equal(r.video.plage, 'tv');
    assert.equal(r.direct, false);
  });
});

const encodeurs = spawnSync(FFMPEG, ['-hide_banner', '-encoders'], { encoding: 'utf8' });
const avecX265 = encodeurs.status === 0 && /libx265/.test(encodeurs.stdout) && spawnSync(FFPROBE, ['-version']).status === 0;

describe('images d’un épisode HEVC 10 bits HDR', { skip: avecX265 ? false : 'ffmpeg ou libx265 absent' }, () => {
  let dossier;
  let medias;
  let episode;
  let casse;

  before(async () => {
    dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'refile-medias-'));
    episode = path.join(dossier, 'Serie - S01 E01 [FR+EN] WEBDL-2160p.mkv');
    // 2 s de noir puis la mire, encodés en PQ BT.2020 (comme un WEB-DL HDR10),
    // une image clé par seconde.
    const r = spawnSync(FFMPEG, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=24:d=2,format=yuv420p10le[a];testsrc2=s=320x180:r=24:d=8,format=yuv420p10le[b];[a][b]concat=n=2:v=1:a=0',
      '-f', 'lavfi', '-i', 'sine=f=440:d=10',
      '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p10le',
      '-x265-params', 'keyint=24:min-keyint=24:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:log-level=error',
      '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc',
      '-c:a', 'ac3', episode,
    ]);
    assert.equal(r.status, 0, String(r.stderr));
    casse = path.join(dossier, 'casse.mkv');
    fs.writeFileSync(casse, 'pas une vidéo');
    medias = creerMedias({ config: { ffmpeg: FFMPEG, ffprobe: FFPROBE, dossierMiniatures: path.join(dossier, 'cache'), conversionsMax: 2 } });
    assert.equal(await medias.pret, true);
  });
  after(() => fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 }));

  const lire = (fichier) => sharp(fs.readFileSync(fichier));
  const note = async (fichier) => noterImage(await lire(fichier).stats());

  test('analyse : HEVC Main 10 en PQ', async () => {
    const a = await medias.analyser(episode, fs.statSync(episode));
    assert.equal(a.video.codec, 'hevc');
    assert.equal(a.video.hdr, true);
    assert.equal(a.video.transfert, 'smpte2084');
  });

  test('miniature par défaut : pas l’image noire du début', async () => {
    const fichier = await medias.image(episode, fs.statSync(episode), {});
    const meta = await lire(fichier).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, 256);
    assert.equal(meta.height, 144);
    const n = await note(fichier);
    assert.equal(n.terne, false, `luminance ${n.luminance.toFixed(0)}, contraste ${n.contraste.toFixed(0)}`);
    // Deuxième demande : servie depuis le cache.
    assert.equal(await medias.image(episode, fs.statSync(episode), {}), fichier);
  });

  test('instant demandé : l’image de cet instant, même noire', async () => {
    const noire = await medias.image(episode, fs.statSync(episode), { instant: 1 });
    assert.equal((await note(noire)).terne, true);
    const mire = await medias.image(episode, fs.statSync(episode), { instant: 6, largeur: 640 });
    assert.equal((await lire(mire).metadata()).width, 640);
    assert.equal((await note(mire)).terne, false);
  });

  test('demande abandonnée : rien n’est produit', async () => {
    const controleur = new AbortController();
    const abandonnee = medias.image(episode, fs.statSync(episode), { instant: 7, signal: controleur.signal });
    controleur.abort();
    await assert.rejects(abandonnee, { name: 'AbortError' });
    const deja = new AbortController();
    deja.abort();
    await assert.rejects(medias.image(episode, fs.statSync(episode), { instant: 8, signal: deja.signal }), { name: 'AbortError' });
    // Plus tard, sans abandon : l'image est produite.
    assert.ok(fs.existsSync(await medias.image(episode, fs.statSync(episode), { instant: 7 })));
  });

  test('flux : demande déjà abandonnée, ni ffmpeg ni place prise ; place rendue à la coupure', async () => {
    const unSeul = creerMedias({ config: { ffmpeg: FFMPEG, ffprobe: FFPROBE, dossierMiniatures: path.join(dossier, 'cache'), conversionsMax: 1 } });
    await unSeul.pret;
    const analyse = await unSeul.analyser(episode, fs.statSync(episode));
    const parti = { destroyed: true, on() {} };
    assert.equal(unSeul.diffuser(episode, analyse, {}, parti, parti), true);

    const ouvrir = () => {
      const res = Object.assign(new PassThrough(), { setHeader() {}, headersSent: false });
      const req = Object.assign(new EventEmitter(), { destroyed: false });
      return { req, res };
    };
    const a = ouvrir();
    assert.equal(unSeul.diffuser(episode, analyse, {}, a.req, a.res), true, 'la seule place est libre');
    const debut = await new Promise((resoudre) => a.res.once('data', resoudre));
    assert.equal(debut.subarray(4, 8).toString(), 'ftyp');
    const b = ouvrir();
    assert.equal(unSeul.diffuser(episode, analyse, {}, b.req, b.res), false, 'place prise');
    a.res.destroy();
    await new Promise((resoudre) => setImmediate(resoudre));
    const c = ouvrir();
    assert.equal(unSeul.diffuser(episode, analyse, {}, c.req, c.res), true, 'place rendue');
    c.res.destroy();
    await new Promise((resoudre) => setTimeout(resoudre, 200));
  });

  test('fichier illisible : refusé, sans planter', async () => {
    await assert.rejects(medias.image(casse, fs.statSync(casse), {}));
    // Échec retenu un moment : refusé à nouveau sans relancer ffmpeg.
    await assert.rejects(medias.image(casse, fs.statSync(casse), {}), /échec récent/);
  });
});
