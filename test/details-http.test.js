// Panneau de détails et vidéo : droits de chacun, consultations (noms pour
// l'administration seulement), analyse et flux converti par ffmpeg (sauté si
// ffmpeg est absent), résumé d'une sortie ffprobe.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { resumer } from '../src/services/medias.js';
import { ajouterDroit, client, creerArbre, creerUtilisateur, demarrer } from './aide.js';

const D = 'documents';
const FFMPEG = process.env.REFILE_FFMPEG || 'ffmpeg';
const FFPROBE = process.env.REFILE_FFPROBE || 'ffprobe';

describe('détails d’un élément', () => {
  let app;
  let admin;
  let alice;

  before(async () => {
    app = await demarrer({ REFILE_FFMPEG: 'non' });
    await creerUtilisateur(app.db, 'admin', 'admin');
    const aliceId = await creerUtilisateur(app.db, 'alice');
    await creerUtilisateur(app.db, 'bob');
    creerArbre(app.tmp, { 'docs/projets/plan.txt': 'plan', 'docs/perso/note.txt': 'note' });
    ajouterDroit(app.db, D, '/projets', 'utilisateur', aliceId, { lire: true, ecrire: true });
    await app.ctx.index.reindexer();
    admin = client(app.url);
    await admin.connecter('admin');
    alice = client(app.url);
    await alice.connecter('alice');
  });
  after(() => app.fermer());

  const details = (c, chemin, complet = false) => c.get(`/api/details?racine=${D}&chemin=${encodeURIComponent(chemin)}${complet ? '&complet=1' : ''}`);

  test('ses propres droits, hérités du dossier ; rien sur ce qui est caché', async () => {
    const r = await details(alice, '/projets/plan.txt');
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.element.nom, 'plan.txt');
    assert.equal(r.donnees.droits.lire, true);
    assert.equal(r.donnees.droits.ecrire, true);
    assert.equal(r.donnees.droits.partager, false);
    assert.equal(r.donnees.droits.herite, '/projets');
    assert.equal(r.donnees.acces, null, 'la liste des accès est réservée à l’administration');
    assert.equal(r.donnees.consultations, null);
    assert.equal((await details(alice, '/perso/note.txt')).statut, 404);
    assert.equal((await details(alice, '/perso')).statut, 404);
  });

  test('consultations : totaux pour tous, noms pour l’administration', async () => {
    assert.equal((await alice.get(`/api/contenu?racine=${D}&chemin=${encodeURIComponent('/projets/plan.txt')}`)).statut, 200);
    const a = await details(alice, '/projets/plan.txt');
    assert.equal(a.donnees.totaux.fois, 1);
    assert.equal(a.donnees.totaux.personnes, 1);
    assert.ok(a.donnees.totaux.moi > 0);

    const r = await details(admin, '/projets/plan.txt', true);
    assert.equal(r.donnees.consultations.length, 1);
    assert.equal(r.donnees.consultations[0].compte.nom, 'alice');
    assert.deepEqual(
      r.donnees.acces.map((x) => x.compte.nom).sort(),
      ['admin', 'alice'],
      'bob n’a aucun droit sur ce fichier',
    );
    assert.equal(r.donnees.regles.length, 1);
    assert.equal(r.donnees.historique[0].action, 'consultation');

    // Un dossier compte ce qui a été consulté dessous.
    const dossier = await details(admin, '/projets');
    assert.equal(dossier.donnees.consultations[0].chemin, '/projets/plan.txt');
    assert.equal(dossier.donnees.contenu.fichiers, 1);
  });

  test('historique : chacun ne voit que ses propres actions', async () => {
    await admin.get(`/api/contenu?racine=${D}&chemin=${encodeURIComponent('/projets/plan.txt')}`);
    const a = await details(alice, '/projets/plan.txt', true);
    assert.ok(a.donnees.historique.length >= 1);
    assert.ok(a.donnees.historique.every((h) => h.compte?.nom === 'alice'));
  });

  test('sans ffmpeg : la vidéo se lit directement, les routes vidéo répondent 501', async () => {
    creerArbre(app.tmp, { 'docs/projets/film.mkv': 'pas une vraie vidéo' });
    const r = await alice.get(`/api/media/analyse?racine=${D}&chemin=${encodeURIComponent('/projets/film.mkv')}`);
    assert.equal(r.statut, 501);
    const s = await alice.get('/api/session');
    assert.equal(s.donnees.medias, false);
  });
});

describe('résumé ffprobe', () => {
  const sonde = (conteneur, video, son) => ({
    format: { format_name: conteneur, duration: '120.5' },
    streams: [
      { codec_type: 'video', codec_name: video, width: 1920, height: 1080, avg_frame_rate: '25/1' },
      { codec_type: 'audio', codec_name: son, channels: 6, tags: { language: 'fre' }, disposition: { default: 1 } },
    ],
  });

  test('H.264 et AAC en MP4 : lecture directe', () => {
    const r = resumer(sonde('mov,mp4,m4a,3gp,3g2,mj2', 'h264', 'aac'));
    assert.equal(r.direct, true);
    assert.equal(r.duree, 120.5);
    assert.equal(r.video.ips, 25);
  });

  test('son E-AC3 ou DTS : conversion', () => {
    assert.equal(resumer(sonde('matroska,webm', 'h264', 'eac3')).direct, false);
    assert.equal(resumer(sonde('matroska,webm', 'h264', 'dts')).direct, false);
    assert.equal(resumer(sonde('matroska,webm', 'h264', 'eac3')).pistes[0].langue, 'fre');
  });

  test('conteneur AVI ou image HEVC : conversion, image copiée si possible', () => {
    assert.equal(resumer(sonde('avi', 'h264', 'mp3')).direct, false);
    const hevc = resumer(sonde('matroska,webm', 'hevc', 'aac'));
    assert.equal(hevc.direct, false);
    assert.equal(hevc.video.copiable, true);
    assert.equal(resumer(sonde('avi', 'mpeg4', 'mp3')).video.copiable, false);
  });
});

const ffmpegPresent = spawnSync(FFMPEG, ['-version']).status === 0 && spawnSync(FFPROBE, ['-version']).status === 0;

describe('vidéo avec ffmpeg', { skip: ffmpegPresent ? false : 'ffmpeg absent' }, () => {
  let app;
  let alice;
  const M = 'medias';

  before(async () => {
    app = await demarrer({ REFILE_FFMPEG: FFMPEG, REFILE_FFPROBE: FFPROBE });
    const aliceId = await creerUtilisateur(app.db, 'alice');
    ajouterDroit(app.db, M, '/', 'utilisateur', aliceId, { lire: true });
    const dossier = path.join(app.tmp, 'medias');
    const r = spawnSync(FFMPEG, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=6',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6',
      '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'ac3',
      path.join(dossier, 'essai.mkv'),
    ]);
    assert.equal(r.status, 0, String(r.stderr));
    // Fichier « concat » déguisé : ne doit jamais faire lire autre chose.
    fs.writeFileSync(path.join(dossier, 'piege.mkv'), `ffconcat version 1.0\nfile '${path.join(app.tmp, 'docs')}'\n`);
    alice = client(app.url);
    await alice.connecter('alice');
  });
  after(() => app.fermer());

  const q = (nom) => `racine=${M}&chemin=${encodeURIComponent(`/${nom}`)}`;

  test('analyse : son AC3 à convertir', async () => {
    const r = await alice.get(`/api/media/analyse?${q('essai.mkv')}`);
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.direct, false);
    assert.equal(r.donnees.pistes[0].codec, 'ac3');
    assert.equal(r.donnees.video.largeur, 320);
    assert.equal((await alice.get('/api/session')).donnees.medias, true);
  });

  test('image du film en WebP, à un instant donné', async () => {
    const r = await alice.get(`/api/media/image?${q('essai.mkv')}&t=3`, { brut: true });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/webp');
    const octets = Buffer.from(await r.arrayBuffer());
    assert.equal(octets.subarray(8, 12).toString(), 'WEBP');
  });

  test('flux converti : MP4 fragmenté, à partir d’un instant', async () => {
    const r = await alice.get(`/api/media/flux?${q('essai.mkv')}&debut=2`, { brut: true });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'video/mp4');
    const octets = Buffer.from(await r.arrayBuffer());
    assert.equal(octets.subarray(4, 8).toString(), 'ftyp');
    assert.ok(octets.includes(Buffer.from('mp4a')), 'piste son AAC');
    assert.ok(octets.length > 10_000);
  });

  test('un faux fichier « concat » est refusé', async () => {
    const r = await alice.get(`/api/media/analyse?${q('piege.mkv')}`);
    assert.equal(r.statut, 415);
  });

  test('détails : durée et pistes du film', async () => {
    const r = await alice.get(`/api/details?${q('essai.mkv')}`);
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.media.type, 'video');
    assert.ok(r.donnees.media.duree > 5);
  });
});
