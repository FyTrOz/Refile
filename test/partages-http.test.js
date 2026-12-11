// Partages (lot 3) : jetons, liens, pages publiques, mot de passe, expiration,
// nombre maximum, révocation (manuelle et automatique), transferts tus,
// demandes File-moi, e-mails, « Partagés avec moi », limitation de débit.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { ajouterDroit, client, creerArbre, creerUtilisateur, demarrer, entreesZip } from './aide.js';

const D = 'documents';
const b64 = (t) => Buffer.from(t, 'utf8').toString('base64');
const jetonDe = (url) => url.split('/').at(-1);

function tus(c, methode, chemin, { entetes = {}, octets } = {}) {
  return c.requete(methode, chemin, { entetes: { 'tus-resumable': '1.0.0', ...entetes }, octets, brut: true });
}

/** Envoi tus complet en un morceau ; renvoie la réponse du PATCH (ou du POST si vide). */
async function envoyerTus(c, collection, contenu, metadonnees) {
  const octets = Buffer.from(contenu);
  const creation = await tus(c, 'POST', collection, {
    entetes: {
      'upload-length': String(octets.length),
      'upload-metadata': Object.entries(metadonnees)
        .map(([k, v]) => `${k} ${b64(String(v))}`)
        .join(','),
    },
  });
  if (creation.status !== 201) return creation;
  return tus(c, 'PATCH', creation.headers.get('location'), {
    entetes: { 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' },
    octets,
  });
}

/** Visiteur sans compte : ouvre la page (cookie visiteur et jeton CSRF). */
async function visiter(base, url) {
  const v = client(base);
  const r = await v.get(`/api/public/${jetonDe(url)}`);
  return { v, r };
}

describe('partages', () => {
  let app;
  let alice;
  let bob;
  let lea;
  let a;
  const disque = (...s) => path.join(app.tmp, 'docs', ...s);

  before(async () => {
    app = await demarrer({ REFILE_DEBIT_PUBLIC: '100000', REFILE_SMTP_URL: 'json:', REFILE_URL_PUBLIQUE: 'https://refile.exemple.fr' });
    await creerUtilisateur(app.db, 'admin', 'admin');
    alice = await creerUtilisateur(app.db, 'alice');
    bob = await creerUtilisateur(app.db, 'bob');
    lea = await creerUtilisateur(app.db, 'lea', 'invite');
    creerArbre(app.tmp, {
      'docs/projets/plan.pdf': '%PDF-1.4 plan',
      'docs/projets/page.html': '<script>alert(1)</script>',
      'docs/projets/notes.txt': 'notes',
      'docs/projets/secret/cle.txt': 'clé',
      'docs/projets/photos/a.txt': 'aaa',
      'docs/projets/.cache': 'caché',
      'docs/voisin/autre.txt': 'voisin',
      'docs/depots/': null,
    });
    ajouterDroit(app.db, D, '/projets', 'utilisateur', alice, { lire: true, ecrire: true, supprimer: true, partager: true });
    ajouterDroit(app.db, D, '/voisin', 'utilisateur', alice, { lire: true });
    ajouterDroit(app.db, D, '/depots', 'utilisateur', alice, { lire: true, ecrire: true });
    ajouterDroit(app.db, D, '/projets', 'utilisateur', lea, { lire: true, partager: true });
    a = client(app.url);
    await a.connecter('alice');
  });
  after(() => app.fermer());

  async function lien(corps) {
    const r = await a.post('/api/partages', corps);
    assert.equal(r.statut, 201, JSON.stringify(r.donnees));
    return r.donnees.partage;
  }

  test('jeton de 128 bits, unique, jamais stocké en clair', async () => {
    const vus = new Set();
    for (let i = 0; i < 5; i += 1) {
      const p = await lien({ elements: [{ racine: D, chemin: '/projets/notes.txt' }] });
      assert.match(p.url, /^https:\/\/refile\.exemple\.fr\/r\/[A-Za-z0-9_-]{22}$/);
      const jeton = jetonDe(p.url);
      assert.equal(Buffer.from(jeton, 'base64url').length, 16);
      vus.add(jeton);
      const ligne = app.db.prepare('SELECT * FROM partages WHERE id = ?').get(p.id);
      assert.equal(ligne.jeton_empreinte, crypto.createHash('sha256').update(jeton).digest('hex'));
      assert.ok(!JSON.stringify(ligne).includes(jeton), 'le jeton en clair ne doit pas être en base');
    }
    assert.equal(vus.size, 5);

    const v = client(app.url);
    for (const faux of ['abc', 'A'.repeat(22), `${'A'.repeat(21)}!`, '../../api/session']) {
      const r = await v.get(`/api/public/${encodeURIComponent(faux)}`);
      assert.equal(r.statut, 404, faux);
    }
  });

  test('droits : partager exigé sur tout le sous-arbre, jamais pour un invité', async () => {
    assert.equal((await a.post('/api/partages', { elements: [{ racine: D, chemin: '/voisin/autre.txt' }] })).statut, 403);
    assert.equal((await a.post('/api/partages', { elements: [{ racine: 'medias', chemin: '/' }] })).statut, 404);
    // Une règle plus profonde retire « partager » sur /projets/secret : le dossier entier ne se partage plus.
    ajouterDroit(app.db, D, '/projets/secret', 'utilisateur', alice, { lire: true });
    assert.equal((await a.post('/api/partages', { elements: [{ racine: D, chemin: '/projets' }] })).statut, 403);
    app.db.prepare("DELETE FROM droits WHERE chemin = '/projets/secret'").run();

    const l = client(app.url);
    await l.connecter('lea');
    assert.equal((await l.post('/api/partages', { elements: [{ racine: D, chemin: '/projets/notes.txt' }] })).statut, 403);
    assert.equal((await l.post('/api/transferts', {})).statut, 403);
    assert.equal((await l.post('/api/demandes', { racine: D, chemin: '/depots', titre: 'x' })).statut, 403);
    assert.deepEqual((await l.get('/api/personnes')).donnees.utilisateurs, []);
  });

  test('page publique d’un lien : éléments, dossiers, contenus jamais interprétés', async () => {
    const p = await lien({
      elements: [
        { racine: D, chemin: '/projets/page.html' },
        { racine: D, chemin: '/projets/photos' },
      ],
      message: 'Bonjour',
    });
    const { v, r } = await visiter(app.url, p.url);
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.partage.auteur, 'alice');
    assert.equal(r.donnees.partage.message, 'Bonjour');
    assert.deepEqual(
      r.donnees.partage.elements.map((e) => [e.n, e.nom, e.dossier]),
      [
        [0, 'page.html', false],
        [1, 'photos', true],
      ],
    );
    assert.equal(r.entetes.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(r.entetes.get('referrer-policy'), 'no-referrer');
    const j = jetonDe(p.url);

    const html = await v.requete('GET', `/api/public/${j}/fichier?e=0`, { brut: true });
    assert.equal(html.status, 200);
    assert.equal(html.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(html.headers.get('x-content-type-options'), 'nosniff');
    assert.match(html.headers.get('content-security-policy'), /sandbox/);
    assert.match(html.headers.get('content-disposition'), /^inline/);
    const dl = await v.requete('GET', `/api/public/${j}/fichier?e=0&telecharger=1`, { brut: true });
    assert.match(dl.headers.get('content-disposition'), /^attachment; filename="page\.html"/);
    assert.equal(dl.headers.get('content-type'), 'application/octet-stream');

    const liste = await v.get(`/api/public/${j}/liste?e=1`);
    assert.deepEqual(liste.donnees.elements.map((e) => e.nom), ['a.txt']);
    assert.equal((await v.requete('GET', `/api/public/${j}/fichier?e=1&chemin=/a.txt`, { brut: true })).status, 200);
    // Rien hors des éléments listés.
    for (const essai of ['e=1&chemin=/../notes.txt', 'e=1&chemin=..%2Fnotes.txt', 'e=2', 'e=-1', 'e=0&chemin=/x', 'e=1&chemin=/.refile-corbeille']) {
      const reponse = await v.requete('GET', `/api/public/${j}/fichier?${essai}`, { brut: true });
      assert.ok([400, 404].includes(reponse.status), `${essai} → ${reponse.status}`);
    }
    assert.equal((await v.get(`/api/public/${j}/liste?e=0`)).statut, 400);

    const zip = await v.requete('GET', `/api/public/${j}/zip`, { brut: true });
    assert.equal(zip.status, 200);
    assert.deepEqual(entreesZip(Buffer.from(await zip.arrayBuffer())).sort(), ['page.html', 'photos/', 'photos/a.txt']);

    const vues = app.db.prepare('SELECT vues, telechargements FROM partages WHERE id = ?').get(p.id);
    assert.equal(vues.vues, 1);
    assert.equal(vues.telechargements, 2, 'le fichier téléchargé et le zip ; pas les aperçus');
    await visiter(app.url, p.url);
    assert.equal(app.db.prepare('SELECT vues FROM partages WHERE id = ?').get(p.id).vues, 2);
  });

  test('mot de passe : rien sans lui, cookie signé ensuite', async () => {
    const p = await lien({ elements: [{ racine: D, chemin: '/projets/notes.txt' }], motDePasse: 'sésame' });
    assert.equal(p.protege, true);
    const { v, r } = await visiter(app.url, p.url);
    assert.equal(r.donnees.partage.verrouille, true);
    assert.equal(r.donnees.partage.elements, undefined);
    const j = jetonDe(p.url);
    assert.equal((await v.requete('GET', `/api/public/${j}/fichier?e=0`, { brut: true })).status, 401);
    assert.equal((await v.post(`/api/public/${j}/acces`, { mot_de_passe: 'faux' })).statut, 401);
    // Un cookie forgé ne suffit pas.
    v.cookies.set(`refile_acces_${p.id}`, 'forge');
    assert.equal((await v.requete('GET', `/api/public/${j}/fichier?e=0`, { brut: true })).status, 401);
    const ok = await v.post(`/api/public/${j}/acces`, { mot_de_passe: 'sésame' });
    assert.equal(ok.statut, 200);
    assert.equal(ok.donnees.partage.elements.length, 1);
    const f = await v.requete('GET', `/api/public/${j}/fichier?e=0`, { brut: true });
    assert.equal(f.status, 200);
    assert.equal(await f.text(), 'notes');
    // Sans jeton CSRF, l'essai est refusé.
    const sansCsrf = client(app.url);
    assert.equal((await sansCsrf.post(`/api/public/${j}/acces`, { mot_de_passe: 'sésame' })).statut, 403);
  });

  test('expiration, nombre maximum de téléchargements, révocation et rétablissement', async () => {
    assert.equal((await a.post('/api/partages', { elements: [{ racine: D, chemin: '/projets/notes.txt' }], expire: Date.now() - 1000 })).statut, 400);
    const p = await lien({ elements: [{ racine: D, chemin: '/projets/notes.txt' }], max: 1, expire: Date.now() + 86_400_000 });
    const { v } = await visiter(app.url, p.url);
    const j = jetonDe(p.url);
    assert.equal((await v.requete('GET', `/api/public/${j}/fichier?e=0`, { brut: true })).status, 200, 'aperçu : ne compte pas');
    assert.equal((await v.requete('GET', `/api/public/${j}/fichier?e=0&telecharger=1`, { brut: true })).status, 200);
    assert.equal((await v.requete('GET', `/api/public/${j}/fichier?e=0&telecharger=1`, { brut: true })).status, 410);
    assert.equal((await v.get(`/api/public/${j}`)).donnees.partage.statut, 'epuise');

    const q = await lien({ elements: [{ racine: D, chemin: '/projets/notes.txt' }] });
    const jq = jetonDe(q.url);
    app.db.prepare('UPDATE partages SET expire_le = ? WHERE id = ?').run(Date.now() - 1, q.id);
    assert.equal((await v.get(`/api/public/${jq}`)).donnees.partage.statut, 'expire');
    assert.equal((await v.requete('GET', `/api/public/${jq}/fichier?e=0`, { brut: true })).status, 410);

    const r = await lien({ elements: [{ racine: D, chemin: '/projets/notes.txt' }] });
    const jr = jetonDe(r.url);
    const b = client(app.url);
    await b.connecter('bob');
    assert.equal((await b.requete('DELETE', `/api/partages/${r.id}`)).statut, 404, 'seul l’auteur révoque');
    assert.equal((await a.requete('DELETE', `/api/partages/${r.id}`)).donnees.partage.statut, 'revoque');
    assert.equal((await v.requete('GET', `/api/public/${jr}/fichier?e=0`, { brut: true })).status, 410);
    assert.equal((await a.post(`/api/partages/${r.id}/retablir`)).donnees.partage.statut, 'actif');
    assert.equal((await v.requete('GET', `/api/public/${jr}/fichier?e=0`, { brut: true })).status, 200);
  });

  test('révocation automatique : droit de partage retiré, auteur désactivé', async () => {
    const p = await lien({ elements: [{ racine: D, chemin: '/projets/notes.txt' }] });
    app.db.prepare("UPDATE droits SET partager = 0 WHERE sujet_id = ? AND chemin = '/projets'").run(alice);
    const { r } = await visiter(app.url, p.url);
    assert.equal(r.donnees.partage.statut, 'revoque');
    app.db.prepare("UPDATE droits SET partager = 1 WHERE sujet_id = ? AND chemin = '/projets'").run(alice);
    assert.equal((await visiter(app.url, p.url)).r.donnees.partage.statut, 'revoque', 'la révocation reste');
    const ligne = app.db.prepare('SELECT motif FROM partages WHERE id = ?').get(p.id);
    assert.equal(ligne.motif, 'droit de partage retiré');

    const q = await lien({ elements: [{ racine: D, chemin: '/projets/notes.txt' }] });
    app.db.prepare('UPDATE utilisateurs SET actif = 0 WHERE id = ?').run(alice);
    assert.equal((await visiter(app.url, q.url)).r.donnees.partage.statut, 'revoque');
    app.db.prepare('UPDATE utilisateurs SET actif = 1 WHERE id = ?').run(alice);
  });

  test('le lien suit un renommage ; un élément supprimé devient absent', async () => {
    creerArbre(app.tmp, { 'docs/projets/brouillon.txt': 'v1' });
    const p = await lien({ elements: [{ racine: D, chemin: '/projets/brouillon.txt' }] });
    assert.equal((await a.post('/api/renommer', { racine: D, chemin: '/projets/brouillon.txt', nom: 'final.txt' })).statut, 200);
    const { v, r } = await visiter(app.url, p.url);
    assert.equal(r.donnees.partage.elements[0].nom, 'final.txt');
    const f = await v.requete('GET', `/api/public/${jetonDe(p.url)}/fichier?e=0`, { brut: true });
    assert.equal(await f.text(), 'v1');
    assert.equal((await a.post('/api/corbeille', { elements: [{ racine: D, chemin: '/projets/final.txt' }] })).statut, 200);
    const apres = await v.get(`/api/public/${jetonDe(p.url)}`);
    assert.equal(apres.donnees.partage.statut, 'actif');
    assert.equal(apres.donnees.partage.elements[0].absent, true);
  });

  test('transfert : envoi tus, finalisation, page, zip, quota, purge', async () => {
    const t = (await a.post('/api/transferts', {})).donnees;
    assert.ok(Number.isSafeInteger(t.id));
    const b = client(app.url);
    await b.connecter('bob');
    assert.equal((await envoyerTus(b, '/api/televersements', 'x', { transfert: t.id, nom: 'x.txt' })).status, 404, 'brouillon d’un autre');
    const fin = await envoyerTus(a, '/api/televersements', 'bonjour', { transfert: t.id, nom: 'salut.txt', modifie: 1_700_000_000_000 });
    assert.equal(fin.status, 204);
    assert.ok(fin.headers.get('refile-fichier'));
    const copie = await a.post(`/api/transferts/${t.id}/elements`, { elements: [{ racine: D, chemin: '/projets/photos' }] });
    assert.deepEqual(copie.donnees.fichiers.map((f) => f.nom), ['salut.txt', 'photos/a.txt']);
    assert.equal((await a.get('/api/compte/quota')).donnees.quota.utilise, 10);

    const final = await a.post(`/api/transferts/${t.id}/finaliser`, { message: 'Pour toi', emails: ['ami@exemple.fr'] });
    assert.equal(final.statut, 200, JSON.stringify(final.donnees));
    const p = final.donnees.partage;
    assert.match(p.url, /\/t\/[A-Za-z0-9_-]{22}$/);
    assert.equal(p.titre, '2 fichiers');
    assert.ok(p.expire > Date.now() + 6 * 86_400_000 && p.expire <= Date.now() + 7 * 86_400_000);
    assert.equal((await a.post(`/api/transferts/${t.id}/finaliser`, {})).statut, 404, 'déjà parti');

    // E-mail de test, en texte brut.
    await new Promise((r) => setTimeout(r, 50));
    const mail = app.ctx.courriel.envoyes.at(-1);
    assert.equal(mail.to[0].address, 'ami@exemple.fr');
    assert.ok(mail.text.includes(p.url));
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE utilisateur_id = ?').get(alice).n, 1);

    const { v, r } = await visiter(app.url, p.url);
    assert.deepEqual(r.donnees.partage.fichiers.map((f) => f.nom), ['salut.txt', 'photos/a.txt']);
    const j = jetonDe(p.url);
    const f = await v.requete('GET', `/api/public/${j}/fichier?f=${r.donnees.partage.fichiers[0].id}&telecharger=1`, { brut: true });
    assert.equal(await f.text(), 'bonjour');
    assert.match(f.headers.get('content-disposition'), /filename="salut\.txt"/);
    const zip = await v.requete('GET', `/api/public/${j}/zip`, { brut: true });
    assert.deepEqual(entreesZip(Buffer.from(await zip.arrayBuffer())), ['salut.txt', 'photos/a.txt']);
    assert.equal((await v.requete('GET', `/api/public/${j}/fichier?f=999999`, { brut: true })).status, 404);

    // Expiré : fichiers effacés par la purge, quota libéré, historique gardé.
    app.db.prepare('UPDATE partages SET expire_le = ? WHERE id = ?').run(Date.now() - 1, p.id);
    await app.ctx.partages.purger();
    assert.equal(fs.existsSync(path.join(app.ctx.config.dossierTransferts, String(p.id))), false);
    assert.equal((await a.get('/api/compte/quota')).donnees.quota.utilise, 0);
    const liste = (await a.get('/api/partages')).donnees.partages;
    assert.equal(liste.find((x) => x.id === p.id).statut, 'expire');
  });

  test('transfert : brouillon abandonné, envoi en cours, fichier retiré', async () => {
    const t = (await a.post('/api/transferts', {})).donnees;
    assert.equal((await a.post(`/api/transferts/${t.id}/finaliser`, {})).statut, 400, 'aucun fichier');
    const creation = await tus(a, 'POST', '/api/televersements', {
      entetes: { 'upload-length': '10', 'upload-metadata': `transfert ${b64(String(t.id))},nom ${b64('long.bin')}` },
    });
    assert.equal(creation.status, 201);
    assert.equal((await a.post(`/api/transferts/${t.id}/finaliser`, {})).statut, 409, 'envoi pas fini');
    await tus(a, 'DELETE', creation.headers.get('location'));
    await envoyerTus(a, '/api/televersements', 'abc', { transfert: t.id, nom: 'a.txt' });
    const { fichiers } = (await a.get(`/api/transferts/${t.id}`)).donnees;
    assert.equal((await a.requete('DELETE', `/api/transferts/${t.id}/fichiers/${fichiers[0].id}`)).donnees.fichiers.length, 0);
    assert.equal((await a.requete('DELETE', `/api/transferts/${t.id}`)).statut, 204);
    assert.equal(fs.existsSync(path.join(app.ctx.config.dossierTransferts, String(t.id))), false);
  });

  test('File-moi : dépôt sans compte, confiné, sans rien écraser, réservé au déposant', async () => {
    assert.equal((await a.post('/api/demandes', { racine: D, chemin: '/voisin', titre: 'Non' })).statut, 403, 'pas de droit d’écriture');
    const d = (await a.post('/api/demandes', { racine: D, chemin: '/depots', titre: 'Vos photos', tailleMax: 100 })).donnees.partage;
    assert.match(d.url, /\/d\/[A-Za-z0-9_-]{22}$/);
    const j = jetonDe(d.url);
    const { v, r } = await visiter(app.url, d.url);
    assert.equal(r.donnees.partage.titre, 'Vos photos');
    assert.equal(r.donnees.partage.tailleMax, 100);
    const collection = `/api/public/${j}/televersements`;

    assert.equal((await envoyerTus(v, collection, 'x'.repeat(101), { nom: 'gros.bin' })).status, 413);
    for (const nom of ['../evade.txt', 'a/b.txt', '.htaccess']) {
      assert.equal((await envoyerTus(v, collection, 'x', { nom })).status, 400, nom);
    }
    assert.equal((await envoyerTus(v, collection, 'un', { nom: 'photo.jpg' })).status, 204);
    const second = await envoyerTus(v, collection, 'deux', { nom: 'photo.jpg' });
    assert.equal(decodeURIComponent(second.headers.get('refile-nom')), 'photo (2).jpg');
    assert.equal(fs.readFileSync(disque('depots', 'photo.jpg'), 'utf8'), 'un');
    assert.equal(fs.readFileSync(disque('depots', 'photo (2).jpg'), 'utf8'), 'deux');
    assert.equal(app.db.prepare('SELECT depots FROM partages WHERE id = ?').get(d.id).depots, 2);

    // Un envoi en cours n'est visible que de son déposant.
    const creation = await tus(v, 'POST', collection, { entetes: { 'upload-length': '5', 'upload-metadata': `nom ${b64('lent.txt')}` } });
    const autre = (await visiter(app.url, d.url)).v;
    assert.equal((await tus(autre, 'HEAD', creation.headers.get('location'))).status, 404);
    assert.equal((await tus(v, 'HEAD', creation.headers.get('location'))).status, 200);
    // Pas d'envoi tus vers une demande sans jeton CSRF.
    const sansCsrf = client(app.url);
    assert.equal((await envoyerTus(sansCsrf, collection, 'x', { nom: 'x.txt' })).status, 403);
    // Une demande close ne reçoit plus rien.
    await a.requete('DELETE', `/api/partages/${d.id}`);
    assert.equal((await envoyerTus(v, collection, 'x', { nom: 'tard.txt' })).status, 410);
  });

  test('Partagés avec moi et rangée « Refiler à »', async () => {
    const pers = (await a.get('/api/personnes')).donnees;
    assert.deepEqual(pers.utilisateurs.map((u) => u.identifiant).sort(), ['admin', 'bob', 'lea']);
    assert.equal(pers.courriel, true);
    const p = await lien({ elements: [{ racine: D, chemin: '/projets/notes.txt' }], pour: [{ type: 'utilisateur', id: bob }] });
    assert.deepEqual(p.comptes.map((c) => c.nom), ['bob']);
    const b = client(app.url);
    await b.connecter('bob');
    const recus = (await b.get('/api/partages/recus')).donnees.partages;
    assert.ok(recus.some((x) => x.id === p.id && x.auteur === 'alice'));
    const l = client(app.url);
    await l.connecter('lea');
    assert.equal((await l.get('/api/partages/recus')).donnees.partages.length, 0);
    assert.equal((await a.post('/api/partages', { elements: [{ racine: D, chemin: '/projets/notes.txt' }], pour: [{ type: 'utilisateur', id: 9999 }] })).statut, 404);
    assert.equal((await a.post('/api/partages', { elements: [{ racine: D, chemin: '/projets/notes.txt' }], emails: ['pas-une-adresse'] })).statut, 400);
  });
});

describe('pages publiques : limitation de débit', () => {
  let app;
  before(async () => {
    app = await demarrer({ REFILE_DEBIT_PUBLIC: '10' });
  });
  after(() => app.fermer());

  test('au-delà de REFILE_DEBIT_PUBLIC requêtes par minute : 429', async () => {
    const v = client(app.url);
    const statuts = [];
    for (let i = 0; i < 12; i += 1) statuts.push((await v.get(`/api/public/${'A'.repeat(22)}`)).statut);
    assert.deepEqual(statuts.slice(0, 10), Array(10).fill(404));
    assert.deepEqual(statuts.slice(10), [429, 429]);
  });
});
