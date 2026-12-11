/* =============================================================================
   Refile : données fictives communes à toutes les maquettes.
   Source de référence : maquettes/_commun/donnees.js. Chaque maquette en garde
   une copie locale pour rester autonome (ouverture par double-clic).

   Expose window.REFILE :
     moi, serveur, racines, utilisateurs, groupes, droits,
     partages, transferts, demandes, activite, notifications
     arbre            : arbre des fichiers (dossiers et fichiers)
     trouver(chemin)  : nœud à partir d'un chemin « /documents/Factures »
     enfants(chemin)  : contenu d'un dossier
     tous()           : liste à plat de tous les fichiers (avec .chemin)
     chercher(texte)  : recherche plein texte tolérante aux accents
     recents(n)       : n fichiers modifiés le plus récemment
     fmt.taille, fmt.date, fmt.dateLongue, fmt.heure, fmt.duree
     categorie(nom)   : image | video | audio | pdf | texte | code | markdown
                        | archive | document | tableur | presentation | autre
   Les dates sont relatives à l'ouverture de la page : la maquette paraît
   toujours « vivante ».
   ============================================================================= */
(function () {
  'use strict';

  var MAINTENANT = Date.now();
  var MIN = 60 * 1000, H = 60 * MIN, J = 24 * H;
  function il_y_a(ms) { return new Date(MAINTENANT - ms).toISOString(); }
  function dans(ms) { return new Date(MAINTENANT + ms).toISOString(); }

  // Générateur pseudo-aléatoire déterministe : mêmes données à chaque ouverture.
  var graine = 42;
  function hasard() { graine = (graine * 16807) % 2147483647; return (graine - 1) / 2147483646; }
  function entre(a, b) { return Math.floor(a + hasard() * (b - a + 1)); }

  var Ko = 1024, Mo = Ko * 1024, Go = Mo * 1024;

  /* --- Utilisateurs et groupes ------------------------------------------- */
  var utilisateurs = [
    { id: 'u1', identifiant: 'camille', nom: 'Camille Laurent', initiales: 'CL', email: 'camille@latour.lan', role: 'admin', groupes: ['g1', 'g2'], couleur: 262, quota: null, utilise: 182 * Go, totp: true, derniereConnexion: il_y_a(4 * MIN), actif: true },
    { id: 'u2', identifiant: 'hugo', nom: 'Hugo Martin', initiales: 'HM', email: 'hugo.martin@exemple.fr', role: 'utilisateur', groupes: ['g2', 'g3'], couleur: 18, quota: 200 * Go, utilise: 61 * Go, totp: false, derniereConnexion: il_y_a(3 * H), actif: true },
    { id: 'u3', identifiant: 'lea', nom: 'Léa Dubois', initiales: 'LD', email: 'lea.dubois@exemple.fr', role: 'utilisateur', groupes: ['g2'], couleur: 152, quota: 100 * Go, utilise: 87 * Go, totp: true, derniereConnexion: il_y_a(1 * J + 2 * H), actif: true },
    { id: 'u4', identifiant: 'mehdi', nom: 'Mehdi Benali', initiales: 'MB', email: 'mehdi.b@exemple.fr', role: 'utilisateur', groupes: ['g3'], couleur: 200, quota: 50 * Go, utilise: 12.4 * Go, totp: false, derniereConnexion: il_y_a(6 * J), actif: true },
    { id: 'u5', identifiant: 'sarah', nom: 'Sarah Nguyen', initiales: 'SN', email: 'sarah.nguyen@exemple.fr', role: 'utilisateur', groupes: ['g3'], couleur: 330, quota: 50 * Go, utilise: 3.1 * Go, totp: false, derniereConnexion: il_y_a(14 * J), actif: true },
    { id: 'u6', identifiant: 'papi.jean', nom: 'Jean Laurent', initiales: 'JL', email: 'jean.laurent@exemple.fr', role: 'invite', groupes: ['g2'], couleur: 40, quota: 5 * Go, utilise: 0.4 * Go, totp: false, derniereConnexion: il_y_a(21 * J), actif: true },
    { id: 'u7', identifiant: 'ancien.coloc', nom: 'Thomas Petit', initiales: 'TP', email: 'thomas.petit@exemple.fr', role: 'invite', groupes: [], couleur: 90, quota: 1 * Go, utilise: 0, totp: false, derniereConnexion: il_y_a(140 * J), actif: false }
  ];

  var groupes = [
    { id: 'g1', nom: 'Administrateurs', description: 'Accès complet au serveur', membres: ['u1'], couleur: 262 },
    { id: 'g2', nom: 'Famille', description: 'Photos, films et papiers de la maison', membres: ['u1', 'u2', 'u3', 'u6'], couleur: 18 },
    { id: 'g3', nom: 'Projet Atelier', description: 'Dossiers partagés du collectif graphisme', membres: ['u2', 'u4', 'u5'], couleur: 200 }
  ];

  /* --- Racines (volumes montés) ------------------------------------------ */
  var racines = [
    { id: 'documents', nom: 'Documents', chemin: '/srv/documents', source: '/mnt/user/documents', mode: 'rw', capacite: 2 * 1024 * Go, utilise: 412 * Go },
    { id: 'photos', nom: 'Photos', chemin: '/srv/photos', source: '/mnt/user/photos', mode: 'rw', capacite: 4 * 1024 * Go, utilise: 1.9 * 1024 * Go },
    { id: 'medias', nom: 'Médias', chemin: '/srv/medias', source: '/mnt/user/medias', mode: 'ro', capacite: 12 * 1024 * Go, utilise: 8.7 * 1024 * Go },
    { id: 'atelier', nom: 'Atelier', chemin: '/srv/atelier', source: '/mnt/user/atelier', mode: 'rw', capacite: 1024 * Go, utilise: 238 * Go }
  ];

  /* --- Contenus textuels pour les aperçus -------------------------------- */
  var LISEZMOI = [
    '# Atelier Lumen : identité visuelle',
    '',
    'Refonte de l\'identité de la **brasserie Lumen** (Nantes). Livraison prévue le 18 décembre.',
    '',
    '## Arborescence',
    '',
    '- `01-brief/` : brief client et moodboard',
    '- `02-logo/` : pistes de logo, version retenue en SVG',
    '- `03-etiquettes/` : étiquettes des 4 bières de saison',
    '- `livrables/` : exports finaux pour l\'imprimeur',
    '',
    '## À faire',
    '',
    '1. Valider les Pantone avec l\'imprimeur',
    '2. Exporter les étiquettes en CMJN, 3 mm de fond perdu',
    '3. Envoyer le lien de téléchargement au client',
    '',
    '> Penser à mettre une date d\'expiration sur le lien client.'
  ].join('\n');

  var NOTES = [
    'Liste des courses du réveillon',
    '-----------------------------',
    '- huîtres x3 douzaines (commander chez Le Gall)',
    '- chapon fermier 3 kg',
    '- marrons, cèpes, échalotes',
    '- bûche : glace vanille-marron (Léa s\'en charge)',
    '- champagne x4, jus de pomme pétillant pour les petits',
    '',
    'Arrivée de Papi Jean : 23/12 vers 16 h, gare de Nantes.'
  ].join('\n');

  var CODE = [
    'import express from \'express\';',
    'import { creerBase } from \'./base.js\';',
    '',
    'const app = express();',
    'const base = creerBase(process.env.REFILE_DOSSIER_DONNEES ?? \'data\');',
    '',
    '// Sonde de vie utilisée par le HEALTHCHECK Docker.',
    'app.get(\'/api/sante\', (req, res) => {',
    '  res.json({ ok: true, version: process.env.npm_package_version });',
    '});',
    '',
    'app.listen(3000, () => console.log(\'Refile écoute sur :3000\'));'
  ].join('\n');

  var RECETTE = [
    '# Far breton de Mamie',
    '',
    '*Pour 8 personnes, 1 h de cuisson.*',
    '',
    '## Ingrédients',
    '',
    '- 250 g de farine',
    '- 200 g de sucre',
    '- 6 œufs',
    '- 1 L de lait entier',
    '- 300 g de pruneaux dénoyautés',
    '- 1 sachet de sucre vanillé',
    '',
    '## Étapes',
    '',
    '1. Mélanger farine et sucre, ajouter les œufs un à un.',
    '2. Verser le lait **petit à petit** pour éviter les grumeaux.',
    '3. Laisser reposer 1 h au frais.',
    '4. Beurrer le plat, répartir les pruneaux, verser la pâte.',
    '5. Cuire 1 h à 200 °C, jusqu\'à ce que le dessus soit bien doré.'
  ].join('\n');

  var CSV = 'date;libellé;montant\n2026-11-02;EDF;-87,40\n2026-11-05;Salaire;2 480,00\n2026-11-08;Free;-29,99\n2026-11-12;Biocoop;-64,15';

  /* --- Construction de l'arbre ------------------------------------------- */
  function D(nom, enfants, extra) {
    var n = { type: 'dossier', nom: nom, enfants: enfants || [] };
    if (extra) for (var k in extra) n[k] = extra[k];
    return n;
  }
  function F(nom, taille, ageMs, extra) {
    var n = { type: 'fichier', nom: nom, taille: Math.round(taille), modifie: il_y_a(ageMs) };
    if (extra) for (var k in extra) n[k] = extra[k];
    return n;
  }

  // 240 photos de vacances : un dossier volumineux pour tester la virtualisation.
  function photos(prefixe, nb, debut, ageBase, teinteBase) {
    var l = [];
    for (var i = 0; i < nb; i++) {
      l.push(F(prefixe + String(debut + i).padStart(4, '0') + '.jpg', entre(2.1 * Mo, 6.8 * Mo), ageBase - i * 7 * MIN,
        { teinte: (teinteBase + entre(-25, 25) + 360) % 360, ratio: hasard() < 0.25 ? 0.75 : 1.5, auteur: 'u1' }));
    }
    return l;
  }

  var arbre = D('LaTour', [
    D('documents', [
      D('Administratif', [
        D('Impôts 2026', [
          F('avis-imposition-2026.pdf', 412 * Ko, 38 * J, { pages: 4, auteur: 'u1' }),
          F('declaration-revenus-2025.pdf', 1.2 * Mo, 220 * J, { pages: 9, auteur: 'u1' })
        ]),
        D('Factures', [
          F('EDF-novembre-2026.pdf', 188 * Ko, 6 * J, { pages: 2, auteur: 'u1' }),
          F('Free-novembre-2026.pdf', 96 * Ko, 9 * J, { pages: 1, auteur: 'u1' }),
          F('Assurance-habitation-2027.pdf', 640 * Ko, 2 * J, { pages: 12, auteur: 'u1' }),
          F('comptes-novembre.csv', 4 * Ko, 1 * J, { auteur: 'u1', contenu: CSV })
        ]),
        F('bail-appartement-signe.pdf', 3.4 * Mo, 400 * J, { pages: 18, auteur: 'u1' }),
        F('carte-grise-clio.jpg', 1.8 * Mo, 95 * J, { teinte: 210, ratio: 1.4, auteur: 'u1' })
      ]),
      D('Cuisine', [
        F('far-breton-de-mamie.md', 1.1 * Ko, 12 * J, { auteur: 'u3', contenu: RECETTE }),
        F('menu-reveillon.txt', 640, 3 * H, { auteur: 'u3', contenu: NOTES }),
        F('tarte-tatin.jpg', 2.9 * Mo, 30 * J, { teinte: 30, ratio: 1.5, auteur: 'u3' })
      ]),
      D('Travail', [
        F('CV-Camille-Laurent-2026.pdf', 220 * Ko, 60 * J, { pages: 2, auteur: 'u1' }),
        F('Budget-2027.xlsx', 84 * Ko, 26 * H, { auteur: 'u1' }),
        F('Présentation-bilan-annuel.pptx', 14.6 * Mo, 4 * J, { auteur: 'u1' }),
        F('Compte-rendu-réunion.docx', 46 * Ko, 50 * MIN, { auteur: 'u1' })
      ]),
      F('Lisez-moi.txt', 312, 300 * J, { auteur: 'u1', contenu: 'Dossier Documents du serveur LaTour.\nSauvegarde chaque nuit à 3 h sur le disque externe.' })
    ]),
    D('photos', [
      D('2026', [
        D('Vacances Bretagne', photos('IMG_', 240, 4102, 140 * J, 200)),
        D('Anniversaire Léa', photos('DSC_', 36, 1201, 64 * J, 330)),
        D('Noël en famille', photos('IMG_', 18, 5560, 2 * H, 12)),
        F('portrait-papi-jean.jpg', 5.2 * Mo, 19 * J, { teinte: 35, ratio: 0.75, auteur: 'u3' })
      ]),
      D('2025', [
        D('Mariage Hugo & Inès', photos('MAR_', 64, 1, 410 * J, 45)),
        D('Japon', photos('JPN_', 48, 300, 520 * J, 350))
      ]),
      D('Scans anciens', [
        F('album-1987-page-01.tif', 48 * Mo, 900 * J, { teinte: 40, ratio: 1.4, auteur: 'u1' }),
        F('album-1987-page-02.tif', 47.5 * Mo, 900 * J, { teinte: 38, ratio: 1.4, auteur: 'u1' })
      ])
    ]),
    D('medias', [
      D('Films', [
        F('Le Voyage de Chihiro (2001).mkv', 4.3 * Go, 300 * J, { duree: 125 * 60, teinte: 190, auteur: 'u1' }),
        F('La Haine (1995).mkv', 2.1 * Go, 310 * J, { duree: 98 * 60, teinte: 0, auteur: 'u1' }),
        F('Le Fabuleux Destin d\'Amélie Poulain (2001).mp4', 3.8 * Go, 120 * J, { duree: 122 * 60, teinte: 110, auteur: 'u1' }),
        F('Portrait de la jeune fille en feu (2019).mkv', 5.6 * Go, 45 * J, { duree: 122 * 60, teinte: 25, auteur: 'u1' })
      ]),
      D('Séries', [
        D('Kaamelott', [
          D('Livre I', []),
          D('Livre II', [])
        ])
      ]),
      D('Musique', [
        D('Daft Punk - Discovery', [
          F('01 - One More Time.flac', 38 * Mo, 700 * J, { duree: 320, teinte: 280, auteur: 'u1' }),
          F('02 - Aerodynamic.flac', 25 * Mo, 700 * J, { duree: 212, teinte: 280, auteur: 'u1' }),
          F('03 - Digital Love.flac', 35 * Mo, 700 * J, { duree: 301, teinte: 280, auteur: 'u1' })
        ]),
        D('Podcasts', [
          F('Les Couilles sur la table - ép. 112.mp3', 58 * Mo, 8 * J, { duree: 2460, teinte: 15, auteur: 'u2' })
        ])
      ]),
      F('vacances-bretagne-montage.mp4', 1.4 * Go, 12 * J, { duree: 362, teinte: 200, auteur: 'u2' })
    ]),
    D('atelier', [
      D('Brasserie Lumen', [
        F('LISEZMOI.md', 1.4 * Ko, 5 * H, { auteur: 'u2', contenu: LISEZMOI }),
        D('01-brief', [
          F('brief-client.pdf', 2.2 * Mo, 21 * J, { pages: 6, auteur: 'u2' }),
          F('moodboard.png', 8.4 * Mo, 20 * J, { teinte: 45, ratio: 1.6, auteur: 'u4' })
        ]),
        D('02-logo', [
          F('lumen-logo-v3.svg', 18 * Ko, 3 * J, { teinte: 45, ratio: 1, auteur: 'u4' }),
          F('lumen-logo-pistes.pdf', 6.1 * Mo, 9 * J, { pages: 14, auteur: 'u4' })
        ]),
        D('03-etiquettes', [
          F('etiquette-blonde.psd', 182 * Mo, 2 * J, { auteur: 'u5' }),
          F('etiquette-ambree.psd', 176 * Mo, 2 * J, { auteur: 'u5' }),
          F('etiquette-ipa.psd', 190 * Mo, 1 * J, { auteur: 'u5' }),
          F('etiquette-stout.psd', 171 * Mo, 20 * H, { auteur: 'u5' })
        ]),
        D('livrables', [
          F('Lumen-livrables-final.zip', 742 * Mo, 40 * MIN, { auteur: 'u2' })
        ])
      ]),
      D('Site du collectif', [
        F('serveur.js', 2.3 * Ko, 2 * J, { auteur: 'u4', contenu: CODE }),
        F('styles.css', 14 * Ko, 2 * J, { auteur: 'u4', contenu: ':root {\n  --encre: #1b1a17;\n  --papier: #f6f1e7;\n}\n\nbody {\n  font: 16px/1.6 system-ui;\n  color: var(--encre);\n  background: var(--papier);\n}' }),
        F('maquette-accueil.fig', 36 * Mo, 6 * J, { auteur: 'u5' })
      ]),
      D('Ressources', [
        D('Polices', [
          F('Fraunces.zip', 4.8 * Mo, 90 * J, { auteur: 'u4' }),
          F('Inter.zip', 6.2 * Mo, 90 * J, { auteur: 'u4' })
        ]),
        F('palette-2026.ase', 6 * Ko, 40 * J, { auteur: 'u5' })
      ]),
      D('Vide', [])
    ])
  ]);

  // Chemins, tailles de dossiers, propriétaires.
  (function indexer(n, chemin) {
    n.chemin = chemin || '/';
    if (n.type === 'dossier') {
      var total = 0, recent = 0;
      n.enfants.forEach(function (e) {
        indexer(e, (chemin === '/' || !chemin ? '' : chemin) + '/' + e.nom);
        total += e.taille || 0;
        var t = Date.parse(e.modifie || 0) || 0;
        if (t > recent) recent = t;
      });
      n.taille = total;
      n.nbElements = n.enfants.length;
      n.modifie = recent ? new Date(recent).toISOString() : il_y_a(200 * J);
    }
  })(arbre, '');
  arbre.chemin = '/';

  /* --- Droits par dossier (héritage vers les sous-dossiers) --------------- */
  var droits = [
    { id: 'd1', chemin: '/documents', sujet: { type: 'groupe', id: 'g1' }, lire: true, ecrire: true, supprimer: true, partager: true },
    { id: 'd2', chemin: '/documents/Cuisine', sujet: { type: 'groupe', id: 'g2' }, lire: true, ecrire: true, supprimer: false, partager: true },
    { id: 'd3', chemin: '/photos', sujet: { type: 'groupe', id: 'g2' }, lire: true, ecrire: true, supprimer: false, partager: true },
    { id: 'd4', chemin: '/photos/2026/Anniversaire Léa', sujet: { type: 'utilisateur', id: 'u3' }, lire: true, ecrire: true, supprimer: true, partager: true },
    { id: 'd5', chemin: '/medias', sujet: { type: 'groupe', id: 'g2' }, lire: true, ecrire: false, supprimer: false, partager: false },
    { id: 'd6', chemin: '/atelier', sujet: { type: 'groupe', id: 'g3' }, lire: true, ecrire: true, supprimer: true, partager: true },
    { id: 'd7', chemin: '/atelier/Brasserie Lumen/livrables', sujet: { type: 'utilisateur', id: 'u5' }, lire: true, ecrire: false, supprimer: false, partager: false },
    { id: 'd8', chemin: '/photos/2026/Noël en famille', sujet: { type: 'utilisateur', id: 'u6' }, lire: true, ecrire: true, supprimer: false, partager: false }
  ];

  /* --- Partages (liens vers des fichiers déjà sur le serveur) ------------ */
  var partages = [
    { id: 'p1', jeton: 'k7Qm2vXa9LpR4tZw8NcY3e', cible: '/atelier/Brasserie Lumen/livrables/Lumen-livrables-final.zip', type: 'fichier', auteur: 'u2', cree: il_y_a(35 * MIN), expire: dans(7 * J), motDePasse: true, maxTelechargements: 5, telechargements: 1, vues: 3, actif: true, note: 'Livrables finaux pour la brasserie' },
    { id: 'p2', jeton: 'R2d9XkPq7MwA1sVb6HjT0u', cible: '/photos/2026/Vacances Bretagne', type: 'dossier', auteur: 'u1', cree: il_y_a(3 * J), expire: dans(27 * J), motDePasse: false, maxTelechargements: null, telechargements: 14, vues: 41, actif: true, note: 'Pour toute la famille' },
    { id: 'p3', jeton: 'b8Ze4QwN5yLc2FgK9rUa7m', cible: '/documents/Cuisine/far-breton-de-mamie.md', type: 'fichier', auteur: 'u3', cree: il_y_a(12 * J), expire: null, motDePasse: false, maxTelechargements: null, telechargements: 6, vues: 9, actif: true, note: '' },
    { id: 'p4', jeton: 'T5nV1cXr8KjP3wQm6YeA2s', cible: '/medias/vacances-bretagne-montage.mp4', type: 'fichier', auteur: 'u2', cree: il_y_a(10 * J), expire: il_y_a(3 * J), motDePasse: true, maxTelechargements: 10, telechargements: 10, vues: 12, actif: false, note: 'Expiré' },
    { id: 'p5', jeton: 'H3sK9mWq2RxB7vLp4NcZ1t', cible: '/documents/Administratif/bail-appartement-signe.pdf', type: 'fichier', auteur: 'u1', cree: il_y_a(40 * J), expire: dans(2 * H), motDePasse: true, maxTelechargements: 1, telechargements: 0, vues: 1, actif: true, note: 'Pour l\'agence' }
  ];

  /* --- Transferts façon WeTransfer (fichiers uploadés) ------------------- */
  var transferts = [
    { id: 't1', jeton: 'Wq8Lm3Za5XcV9bN2kR7yP4', titre: 'Rushs tournage Lumen', message: 'Salut ! Voici les rushs de samedi. Le lien expire dans 7 jours.', auteur: 'u2', destinataires: ['regie@brasserie-lumen.fr'], cree: il_y_a(2 * H), expire: dans(7 * J), motDePasse: false, maxTelechargements: null, telechargements: 2,
      fichiers: [{ nom: 'A001_C003_1205.mov', taille: 3.1 * Go }, { nom: 'A001_C004_1205.mov', taille: 2.7 * Go }, { nom: 'son-ambiance.wav', taille: 412 * Mo }, { nom: 'notes-tournage.pdf', taille: 210 * Ko }] },
    { id: 't2', jeton: 'Nf2Hc8Jq4WzL6tX1vB9mK3', titre: 'Photos mariage (HD)', message: 'Toutes les photos en haute définition. Bisous !', auteur: 'u1', destinataires: ['ines.martin@exemple.fr', 'hugo.martin@exemple.fr'], cree: il_y_a(5 * J), expire: dans(9 * J), motDePasse: true, maxTelechargements: 20, telechargements: 7,
      fichiers: [{ nom: 'Mariage-Hugo-Ines-HD.zip', taille: 6.4 * Go }] },
    { id: 't3', jeton: 'Pc4Xr7Kd1ZmQ8wN5bV2jL9', titre: 'Contrat signé', message: '', auteur: 'u1', destinataires: [], cree: il_y_a(20 * J), expire: il_y_a(6 * J), motDePasse: false, maxTelechargements: 3, telechargements: 3,
      fichiers: [{ nom: 'contrat-prestation-signe.pdf', taille: 880 * Ko }] }
  ];

  /* --- Demandes de fichiers (« File-moi ») -------------------------------- */
  var demandes = [
    { id: 'r1', jeton: 'Yt6Bm2Kq9XwP4cR7nL1zV8', titre: 'Vos photos du mariage', destination: '/photos/2025/Mariage Hugo & Inès', auteur: 'u1', cree: il_y_a(8 * J), expire: dans(22 * J), tailleMax: 20 * Go, recus: 46, deposants: 7, actif: true },
    { id: 'r2', jeton: 'Gs3Wn8Lq5ZkM1vX7bC4jR2', titre: 'Visuels pour la brasserie', destination: '/atelier/Brasserie Lumen/01-brief', auteur: 'u2', cree: il_y_a(1 * J), expire: dans(6 * J), tailleMax: 2 * Go, recus: 0, deposants: 0, actif: true }
  ];

  /* --- Journal d'activité ------------------------------------------------- */
  var activite = [
    { quand: il_y_a(2 * MIN), qui: 'externe', ip: '86.247.12.8', action: 'telechargement', cible: '/atelier/Brasserie Lumen/livrables/Lumen-livrables-final.zip', partage: 'p1' },
    { quand: il_y_a(35 * MIN), qui: 'u2', action: 'partage', cible: '/atelier/Brasserie Lumen/livrables/Lumen-livrables-final.zip', partage: 'p1' },
    { quand: il_y_a(40 * MIN), qui: 'u2', action: 'upload', cible: '/atelier/Brasserie Lumen/livrables/Lumen-livrables-final.zip' },
    { quand: il_y_a(50 * MIN), qui: 'u1', action: 'modification', cible: '/documents/Travail/Compte-rendu-réunion.docx' },
    { quand: il_y_a(2 * H), qui: 'u2', action: 'transfert', cible: 'Rushs tournage Lumen', transfert: 't1' },
    { quand: il_y_a(2 * H + 10 * MIN), qui: 'u1', action: 'upload', cible: '/photos/2026/Noël en famille', nombre: 18 },
    { quand: il_y_a(3 * H), qui: 'u3', action: 'creation', cible: '/documents/Cuisine/menu-reveillon.txt' },
    { quand: il_y_a(5 * H), qui: 'externe', ip: '92.184.3.77', action: 'consultation', cible: '/photos/2026/Vacances Bretagne', partage: 'p2' },
    { quand: il_y_a(20 * H), qui: 'u5', action: 'upload', cible: '/atelier/Brasserie Lumen/03-etiquettes/etiquette-stout.psd' },
    { quand: il_y_a(1 * J + 3 * H), qui: 'u1', action: 'suppression', cible: '/documents/Travail/brouillon-budget.xlsx' },
    { quand: il_y_a(1 * J + 4 * H), qui: 'u3', action: 'connexion', cible: '' },
    { quand: il_y_a(2 * J), qui: 'u1', action: 'droits', cible: '/photos/2026/Noël en famille', detail: 'Jean Laurent : lire, écrire' },
    { quand: il_y_a(3 * J), qui: 'externe', ip: '78.112.40.3', action: 'depot', cible: '/photos/2025/Mariage Hugo & Inès', demande: 'r1', nombre: 12 },
    { quand: il_y_a(6 * J), qui: 'inconnu', ip: '45.155.205.9', action: 'echec-connexion', cible: '', detail: '5 tentatives, IP bloquée 15 min' }
  ];

  var notifications = [
    { quand: il_y_a(2 * MIN), texte: 'Lumen-livrables-final.zip téléchargé par un destinataire', lu: false },
    { quand: il_y_a(3 * J), texte: '12 photos déposées dans « Vos photos du mariage »', lu: false },
    { quand: il_y_a(3 * J), texte: 'Le lien vers vacances-bretagne-montage.mp4 a expiré', lu: true }
  ];

  var serveur = { nom: 'LaTour', version: '0.1.0', url: 'https://refile.latour.lan', espaceTotal: 19 * 1024 * Go, espaceUtilise: 11.25 * 1024 * Go };

  /* --- Outils --------------------------------------------------------------- */
  var EXT = {
    image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'tif', 'tiff', 'heic', 'avif'],
    video: ['mp4', 'mkv', 'mov', 'webm', 'avi'],
    audio: ['mp3', 'flac', 'wav', 'ogg', 'm4a'],
    pdf: ['pdf'],
    markdown: ['md'],
    texte: ['txt', 'csv', 'log'],
    code: ['js', 'ts', 'css', 'html', 'json', 'py', 'sh', 'yml'],
    archive: ['zip', 'rar', '7z', 'tar', 'gz'],
    document: ['doc', 'docx', 'odt', 'rtf'],
    tableur: ['xls', 'xlsx', 'ods'],
    presentation: ['ppt', 'pptx', 'odp']
  };
  function extension(nom) { var i = nom.lastIndexOf('.'); return i > 0 ? nom.slice(i + 1).toLowerCase() : ''; }
  function categorie(nom) {
    var e = extension(nom);
    for (var c in EXT) if (EXT[c].indexOf(e) >= 0) return c;
    return 'autre';
  }

  function trouver(chemin) {
    if (!chemin || chemin === '/') return arbre;
    var parts = chemin.split('/').filter(Boolean), n = arbre;
    for (var i = 0; i < parts.length; i++) {
      if (!n.enfants) return null;
      n = n.enfants.find(function (e) { return e.nom === parts[i]; });
      if (!n) return null;
    }
    return n;
  }
  function enfants(chemin) { var n = trouver(chemin); return n && n.enfants ? n.enfants.slice() : []; }

  var aplati = null;
  function tous() {
    if (aplati) return aplati;
    aplati = [];
    (function p(n) { if (n.type === 'fichier') aplati.push(n); else n.enfants.forEach(p); })(arbre);
    return aplati;
  }
  function sansAccents(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function chercher(texte, limite) {
    var q = sansAccents(texte || '').trim();
    if (!q) return [];
    var mots = q.split(/\s+/), res = [];
    (function p(n) {
      if (n !== arbre) {
        var cible = sansAccents(n.chemin);
        if (mots.every(function (m) { return cible.indexOf(m) >= 0; })) {
          var nom = sansAccents(n.nom);
          res.push({ noeud: n, score: (nom.indexOf(mots[0]) === 0 ? 3 : 0) + (nom.indexOf(q) >= 0 ? 2 : 0) + (n.type === 'dossier' ? 1 : 0) });
        }
      }
      if (n.enfants) n.enfants.forEach(p);
    })(arbre);
    res.sort(function (a, b) { return b.score - a.score || a.noeud.nom.localeCompare(b.noeud.nom); });
    return res.slice(0, limite || 50).map(function (r) { return r.noeud; });
  }
  function recents(n) {
    return tous().slice().sort(function (a, b) { return Date.parse(b.modifie) - Date.parse(a.modifie); }).slice(0, n || 20);
  }
  function utilisateur(id) { return utilisateurs.find(function (u) { return u.id === id; }) || null; }
  function groupe(id) { return groupes.find(function (g) { return g.id === id; }) || null; }

  /* Droits effectifs d'un utilisateur sur un chemin : la règle la plus proche
     (chemin le plus long) l'emporte, l'admin a tout. */
  function droitsEffectifs(idUtilisateur, chemin) {
    var u = utilisateur(idUtilisateur);
    if (!u) return null;
    if (u.role === 'admin') return { lire: true, ecrire: true, supprimer: true, partager: true, source: 'rôle administrateur' };
    var meilleure = null;
    droits.forEach(function (d) {
      var concerne = (d.sujet.type === 'utilisateur' && d.sujet.id === u.id) || (d.sujet.type === 'groupe' && u.groupes.indexOf(d.sujet.id) >= 0);
      var applique = chemin === d.chemin || chemin.indexOf(d.chemin + '/') === 0;
      if (concerne && applique && (!meilleure || d.chemin.length > meilleure.chemin.length)) meilleure = d;
    });
    if (!meilleure) return { lire: false, ecrire: false, supprimer: false, partager: false, source: 'aucune règle' };
    return { lire: meilleure.lire, ecrire: meilleure.ecrire, supprimer: meilleure.supprimer, partager: meilleure.partager, source: meilleure.chemin === chemin ? 'règle directe' : 'hérité de ' + meilleure.chemin };
  }

  var fmt = {
    taille: function (o) {
      if (o == null) return '';
      if (o < 1024) return o + ' o';
      var u = ['Ko', 'Mo', 'Go', 'To'], i = -1;
      do { o /= 1024; i++; } while (o >= 1024 && i < u.length - 1);
      return (o >= 100 ? Math.round(o) : o.toFixed(1).replace('.', ',')) + ' ' + u[i];
    },
    date: function (iso) {
      var t = Date.parse(iso), d = MAINTENANT - t, a = Math.abs(d), futur = d < 0;
      if (a < MIN) return futur ? 'dans un instant' : 'à l\'instant';
      if (a < H) return (futur ? 'dans ' : 'il y a ') + Math.round(a / MIN) + ' min';
      if (a < J) return (futur ? 'dans ' : 'il y a ') + Math.round(a / H) + ' h';
      if (a < 2 * J) return futur ? 'demain' : 'hier';
      if (a < 7 * J) return (futur ? 'dans ' : 'il y a ') + Math.round(a / J) + ' jours';
      return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date(MAINTENANT).getFullYear() ? undefined : 'numeric' });
    },
    dateLongue: function (iso) { return new Date(iso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); },
    heure: function (iso) { return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); },
    duree: function (s) {
      s = Math.round(s);
      var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
      return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0');
    }
  };

  window.REFILE = {
    maintenant: MAINTENANT,
    moi: utilisateurs[0],
    serveur: serveur,
    racines: racines,
    utilisateurs: utilisateurs,
    groupes: groupes,
    droits: droits,
    partages: partages,
    transferts: transferts,
    demandes: demandes,
    activite: activite,
    notifications: notifications,
    arbre: arbre,
    trouver: trouver,
    enfants: enfants,
    tous: tous,
    chercher: chercher,
    recents: recents,
    utilisateur: utilisateur,
    groupe: groupe,
    droitsEffectifs: droitsEffectifs,
    extension: extension,
    categorie: categorie,
    fmt: fmt
  };
})();
