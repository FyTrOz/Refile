// Administration par l'API : réservée aux administrateurs, comptes (création,
// mot de passe provisoire, désactivation, garde-fous), groupes, matrice des
// droits (héritage, refus explicite) et journal filtrable.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { MDP, ajouterDroit, client, creerArbre, creerUtilisateur, demarrer } from './aide.js';

const D = 'documents';

describe('administration', () => {
  let app;
  let adminId;
  let admin;
  let alice;

  const req = (c, methode, chemin, corps) => c.requete(methode, chemin, { corps });

  before(async () => {
    app = await demarrer();
    adminId = await creerUtilisateur(app.db, 'admin', 'admin');
    alice = await creerUtilisateur(app.db, 'alice');
    creerArbre(app.tmp, {
      'docs/projets/plan.txt': 'plan',
      'docs/projets/secret/x.txt': 'x',
      'docs/projets/vide/': null,
      'docs/perso/note.txt': 'note',
    });
    admin = client(app.url);
    await admin.connecter('admin');
  });
  after(() => app.fermer());

  test('réservée aux administrateurs : 404 pour les autres, 401 sans session', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    for (const chemin of ['/api/admin/utilisateurs', '/api/admin/journal', '/api/admin/groupes', `/api/admin/droits?racine=${D}`]) {
      assert.equal((await a.get(chemin)).statut, 404, chemin);
    }
    assert.equal((await req(a, 'POST', '/api/admin/utilisateurs', { identifiant: 'pirate', nom: 'P' })).statut, 404);
    assert.equal((await client(app.url).get('/api/admin/utilisateurs')).statut, 401);
    const r = await admin.get('/api/admin/resume');
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.racines.length, 2);
    assert.equal(r.donnees.racines.find((x) => x.id === 'medias').lectureSeule, true);
  });

  test('créer un compte : mot de passe provisoire, doublons, validations', async () => {
    const r = await req(admin, 'POST', '/api/admin/utilisateurs', { identifiant: 'camille', nom: 'Camille Laurent', email: 'Camille@Exemple.fr', quota: 1024 });
    assert.equal(r.statut, 201);
    assert.match(r.donnees.motDePasse, /^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);
    assert.equal(r.donnees.utilisateur.email, 'camille@exemple.fr');
    assert.equal(r.donnees.utilisateur.mdpProvisoire, true);
    assert.equal(r.donnees.utilisateur.limite, 1024);

    const c = client(app.url);
    const connexion = await c.connecter('camille', r.donnees.motDePasse);
    assert.equal(connexion.statut, 200);
    assert.equal(connexion.donnees.utilisateur.mdpProvisoire, true);
    assert.equal((await c.post('/api/compte/mot-de-passe', { actuel: r.donnees.motDePasse, nouveau: 'nouveau-mot-de-passe' })).statut, 200);
    assert.equal((await c.get('/api/session')).donnees.utilisateur.mdpProvisoire, false);

    assert.equal((await req(admin, 'POST', '/api/admin/utilisateurs', { identifiant: 'CAMILLE', nom: 'Autre' })).statut, 409);
    for (const corps of [
      { identifiant: 'a', nom: 'Court' },
      { identifiant: 'avec espace', nom: 'X' },
      { identifiant: 'ok', nom: '' },
      { identifiant: 'ok', nom: 'X', role: 'dieu' },
      { identifiant: 'ok', nom: 'X', email: 'pas-une-adresse' },
      { identifiant: 'ok', nom: 'X', motDePasse: 'court' },
      { identifiant: 'ok', nom: 'X', quota: -1 },
    ]) {
      assert.equal((await req(admin, 'POST', '/api/admin/utilisateurs', corps)).statut, 400, JSON.stringify(corps));
    }
    const choisi = await req(admin, 'POST', '/api/admin/utilisateurs', { identifiant: 'dom', nom: 'Dom', role: 'invite', motDePasse: MDP });
    assert.equal(choisi.statut, 201);
    assert.equal(choisi.donnees.motDePasse, undefined, 'mot de passe choisi : jamais renvoyé');
  });

  test('modifier : rôle, quota, désactivation qui déconnecte, nouveau mot de passe', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    assert.equal((await a.get('/api/session')).donnees.utilisateur.role, 'utilisateur');

    let r = await req(admin, 'PATCH', `/api/admin/utilisateurs/${alice}`, { role: 'invite', quota: null });
    assert.equal(r.statut, 200);
    assert.equal(r.donnees.utilisateur.role, 'invite');
    assert.equal((await a.get('/api/session')).donnees.utilisateur.role, 'invite', 'rôle relu à chaque requête');

    r = await req(admin, 'PATCH', `/api/admin/utilisateurs/${alice}`, { actif: false });
    assert.equal(r.donnees.utilisateur.actif, false);
    assert.equal((await a.get('/api/comptoir')).statut, 401, 'session fermée');
    assert.equal((await client(app.url).connecter('alice')).statut, 401, 'connexion refusée');

    r = await req(admin, 'PATCH', `/api/admin/utilisateurs/${alice}`, { actif: true, role: 'utilisateur', motDePasse: true });
    assert.equal(r.statut, 200);
    const nouveau = r.donnees.motDePasse;
    assert.ok(nouveau);
    assert.equal((await client(app.url).connecter('alice')).statut, 401, 'ancien mot de passe refusé');
    assert.equal((await client(app.url).connecter('alice', nouveau)).statut, 200);
    await req(admin, 'PATCH', `/api/admin/utilisateurs/${alice}`, { motDePasse: MDP });
    assert.equal((await client(app.url).connecter('alice')).statut, 200);
  });

  test('garde-fous : soi-même et dernier administrateur', async () => {
    assert.equal((await req(admin, 'PATCH', `/api/admin/utilisateurs/${adminId}`, { role: 'utilisateur' })).statut, 409);
    assert.equal((await req(admin, 'PATCH', `/api/admin/utilisateurs/${adminId}`, { actif: false })).statut, 409);
    assert.equal((await req(admin, 'PATCH', `/api/admin/utilisateurs/${adminId}`, { motDePasse: true })).statut, 409);
    assert.equal((await req(admin, 'DELETE', `/api/admin/utilisateurs/${adminId}`)).statut, 409);
    assert.equal((await req(admin, 'PATCH', `/api/admin/utilisateurs/${adminId}`, { nom: 'Admin Principal' })).statut, 200);

    const second = await req(admin, 'POST', '/api/admin/utilisateurs', { identifiant: 'admin2', nom: 'Second', role: 'admin', motDePasse: MDP });
    const id = second.donnees.utilisateur.id;
    const a2 = client(app.url);
    await a2.connecter('admin2');
    // Le premier administrateur désactivé, le second reste seul : il ne peut plus être rétrogradé.
    assert.equal((await req(a2, 'PATCH', `/api/admin/utilisateurs/${adminId}`, { actif: false })).statut, 200);
    assert.equal((await req(a2, 'PATCH', `/api/admin/utilisateurs/${id}`, { role: 'utilisateur' })).statut, 409);
    assert.equal((await req(a2, 'PATCH', `/api/admin/utilisateurs/${adminId}`, { actif: true })).statut, 200);
    await admin.connecter('admin');
    assert.equal((await req(admin, 'DELETE', `/api/admin/utilisateurs/${id}`)).statut, 200);
    assert.equal((await req(admin, 'DELETE', '/api/admin/utilisateurs/9999')).statut, 404);
  });

  test('groupes : création, membres, suppression qui retire ses règles', async () => {
    let r = await req(admin, 'POST', '/api/admin/groupes', { nom: 'Famille', description: 'Les proches', couleur: 140 });
    assert.equal(r.statut, 201);
    const g = r.donnees.groupe.id;
    assert.equal((await req(admin, 'POST', '/api/admin/groupes', { nom: 'famille' })).statut, 409);
    assert.equal((await req(admin, 'POST', '/api/admin/groupes', { nom: 'X', couleur: 400 })).statut, 400);
    r = await req(admin, 'PUT', `/api/admin/groupes/${g}/membres/${alice}`);
    assert.deepEqual(r.donnees.groupe.membres, [alice]);
    r = await req(admin, 'PATCH', `/api/admin/groupes/${g}`, { nom: 'Famille proche' });
    assert.equal(r.donnees.groupe.nom, 'Famille proche');

    await req(admin, 'PUT', '/api/admin/droits', { racine: D, chemin: '/perso', sujet: { type: 'groupe', id: g }, lire: true, ecrire: false, supprimer: false, partager: false });
    const a = client(app.url);
    await a.connecter('alice');
    assert.equal((await a.get(`/api/dossier?racine=${D}&chemin=/perso`)).statut, 200, 'droit du groupe');

    r = await req(admin, 'DELETE', `/api/admin/groupes/${g}/membres/${alice}`);
    assert.deepEqual(r.donnees.groupe.membres, []);
    assert.equal((await a.get(`/api/dossier?racine=${D}&chemin=/perso`)).statut, 404, 'plus membre');
    await req(admin, 'PUT', `/api/admin/groupes/${g}/membres/${alice}`);
    assert.equal((await req(admin, 'DELETE', `/api/admin/groupes/${g}`)).statut, 200);
    assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM droits WHERE sujet_type = 'groupe' AND sujet_id = ?").get(g).n, 0);
    assert.equal((await a.get(`/api/dossier?racine=${D}&chemin=/perso`)).statut, 404);
  });

  test('matrice des droits : héritage, refus explicite, lire impliqué, chemins refusés', async () => {
    const sujet = { type: 'utilisateur', id: alice };
    let r = await req(admin, 'PUT', '/api/admin/droits', { racine: D, chemin: '/projets', sujet, lire: false, ecrire: true, supprimer: false, partager: true });
    assert.equal(r.statut, 200);
    const directe = r.donnees.regles.find((x) => x.sujet.id === alice);
    assert.deepEqual([directe.lire, directe.ecrire, directe.partager, directe.herite], [true, true, true, false], 'écrire implique lire');

    r = await admin.get(`/api/admin/droits?racine=${D}&chemin=/projets/secret`);
    const heritee = r.donnees.regles.find((x) => x.sujet.id === alice);
    assert.equal(heritee.herite, true);
    assert.equal(heritee.chemin, '/projets');

    const a = client(app.url);
    await a.connecter('alice');
    assert.equal((await a.get(`/api/dossier?racine=${D}&chemin=/projets/secret`)).statut, 200);
    // Refus explicite plus profond : masque le sous-dossier.
    r = await req(admin, 'PUT', '/api/admin/droits', { racine: D, chemin: '/projets/secret', sujet, lire: false, ecrire: false, supprimer: false, partager: false });
    assert.equal(r.donnees.regles.find((x) => x.sujet.id === alice).herite, false);
    assert.equal((await a.get(`/api/dossier?racine=${D}&chemin=/projets/secret`)).statut, 404);
    const liste = await a.get(`/api/dossier?racine=${D}&chemin=/projets`);
    assert.ok(!liste.donnees.elements.some((e) => e.nom === 'secret'));

    r = await admin.get(`/api/admin/effectifs?compte=${alice}&racine=${D}&chemin=/projets/secret`);
    assert.deepEqual([r.donnees.droits.lire, r.donnees.droits.herite], [false, '/projets/secret']);

    const arbre = await admin.get(`/api/admin/arbre?racine=${D}&chemin=/projets`);
    assert.deepEqual(arbre.donnees.dossiers.map((d) => [d.nom, d.regles]), [['secret', 1], ['vide', 0]]);
    assert.equal(arbre.donnees.regles, 1, 'règles du dossier lui-même');
    assert.equal((await admin.get(`/api/admin/arbre?racine=${D}`)).donnees.dossiers.find((d) => d.nom === 'projets').reglesDessous, true);

    // Supprimer la règle : l'héritage reprend.
    const id = (await admin.get(`/api/admin/droits?racine=${D}&chemin=/projets/secret`)).donnees.regles.find((x) => !x.herite).id;
    r = await req(admin, 'DELETE', `/api/admin/droits/${id}`);
    assert.equal(r.donnees.regles.find((x) => x.sujet.id === alice).herite, true);
    assert.equal((await a.get(`/api/dossier?racine=${D}&chemin=/projets/secret`)).statut, 200);

    for (const corps of [
      { racine: D, chemin: '/../x', sujet, lire: true, ecrire: false, supprimer: false, partager: false },
      { racine: D, chemin: '/.refile-corbeille', sujet, lire: true, ecrire: false, supprimer: false, partager: false },
      { racine: 'inconnue', chemin: '/', sujet, lire: true, ecrire: false, supprimer: false, partager: false },
      { racine: D, chemin: '/', sujet: { type: 'groupe', id: 999 }, lire: true, ecrire: false, supprimer: false, partager: false },
      { racine: D, chemin: '/', sujet, lire: 'oui', ecrire: false, supprimer: false, partager: false },
    ]) {
      assert.ok([400, 404].includes((await req(admin, 'PUT', '/api/admin/droits', corps)).statut), JSON.stringify(corps));
    }
    ajouterDroit(app.db, D, '/', 'utilisateur', alice, { lire: true });
    assert.equal((await admin.get(`/api/admin/droits?racine=${D}&chemin=/perso`)).donnees.regles.find((x) => x.sujet.id === alice).chemin, '/');
  });

  test('journal : familles, compte, texte, visiteurs, pages', async () => {
    const a = client(app.url);
    await a.connecter('alice');
    await a.get(`/api/contenu?racine=${D}&chemin=/projets/plan.txt`);
    await client(app.url).connecter('alice', 'mauvais-mot-de-passe');

    let r = await admin.get('/api/admin/journal?type=securite');
    const actions = new Set(r.donnees.evenements.map((e) => e.action));
    for (const a of ['compte_cree', 'compte_modifie', 'groupe_cree', 'membre_ajoute', 'droits', 'connexion', 'connexion_refusee']) assert.ok(actions.has(a), a);
    assert.ok(!actions.has('consultation'));

    r = await admin.get(`/api/admin/journal?type=fichiers&compte=${alice}`);
    const vue = r.donnees.evenements.find((e) => e.action === 'consultation');
    assert.equal(vue.chemin, '/projets/plan.txt');
    assert.equal(vue.compte.nom, 'alice');
    assert.equal(vue.lieu, 'Documents');

    r = await admin.get('/api/admin/journal?texte=plan.txt');
    assert.ok(r.donnees.evenements.length >= 1 && r.donnees.evenements.every((e) => e.chemin?.includes('plan.txt') || JSON.stringify(e.detail).includes('plan.txt')));
    r = await admin.get('/api/admin/journal?texte=%25');
    assert.equal(r.donnees.evenements.length, 0, '% est un caractère, pas un joker');

    r = await admin.get('/api/admin/journal?compte=visiteur');
    assert.ok(r.donnees.evenements.every((e) => e.compte === null));
    assert.ok(r.donnees.evenements.some((e) => e.action === 'connexion_refusee'));

    const p1 = await admin.get('/api/admin/journal?limite=3');
    assert.equal(p1.donnees.evenements.length, 3);
    assert.ok(p1.donnees.suite);
    const p2 = await admin.get(`/api/admin/journal?limite=3&avant=${p1.donnees.suite}`);
    assert.ok(p2.donnees.evenements.every((e) => e.id < p1.donnees.suite));
    assert.equal((await admin.get('/api/admin/journal?type=inconnu')).statut, 400);
  });
});
