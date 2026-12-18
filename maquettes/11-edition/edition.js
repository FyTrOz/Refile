/* =============================================================================
   Re:File · maquettes 11 : consulter et modifier les fichiers texte.

   Moteur commun aux trois pistes :
   - contenus de démonstration (docker-compose.yml, sauvegarde.json, notes en
     Markdown, journal, .env, fichier .nfo) ;
   - coloration, numéros de ligne, guides d'indentation, replis JSON ;
   - saisie réelle : une zone de texte transparente posée sur le rendu coloré,
     le rendu suit à chaque frappe (marques de lignes modifiées, JSON vérifié) ;
   - Ctrl+S, Échap, E, bascules, variantes, comparaison, toasts.

   Tout se branche par attributs data-* : voir les pages piste-*.html.
   Hors design : bandeau de maquette et sélecteur d'états.
   ============================================================================= */
(function () {
  'use strict';

  /* ---------------------------------------------------------------------------
     Icônes (trait arrondi, grille 24), injectées une fois pour les 4 pages.
     --------------------------------------------------------------------------- */
  var ICONES = {
    dossier: '<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.3l2 2h8.7A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>',
    fichier: '<path d="M6.5 3h7.5l4.5 4.5v12A1.5 1.5 0 0 1 17 21H6.5A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3z"/><path d="M14 3v4.5h4.5"/>',
    texte: '<path d="M5 5h14M5 9.5h14M5 14h14M5 18.5h9"/>',
    code: '<path d="M8 7.5L3.5 12 8 16.5M16 7.5l4.5 4.5-4.5 4.5M13.5 5.5l-3 13"/>',
    oeil: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    crayon: '<path d="M4.5 19.5l1-4.2L15.8 5a2.1 2.1 0 0 1 3 0l.2.2a2.1 2.1 0 0 1 0 3L8.7 18.5z"/><path d="M13.8 7l3.2 3.2"/>',
    disquette: '<path d="M5.5 4h10.2L20 8.3v10.2a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z"/><path d="M8 4v4.5h7V4M7.5 20v-6h9v6"/>',
    annuler: '<path d="M9 6.5L4.5 11 9 15.5"/><path d="M4.5 11h10a5 5 0 0 1 0 10H12"/>',
    retablir: '<path d="M15 6.5l4.5 4.5-4.5 4.5"/><path d="M19.5 11h-10a5 5 0 0 0 0 10H12"/>',
    recherche: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.6-4.6"/>',
    'retour-ligne': '<path d="M4 6.5h16M4 12h12a3.5 3.5 0 0 1 0 7h-4M13.5 16.5L11 19l2.5 2.5M4 17.5h4"/>',
    indenter: '<path d="M4 5.5h16M11 10h9M11 14h9M4 18.5h16M4.5 9.5L7.5 12l-3 2.5"/>',
    'chevron-b': '<path d="M6 9.5l6 6 6-6"/>',
    'chevron-d': '<path d="M9.5 6l6 6-6 6"/>',
    'chevron-g': '<path d="M14.5 6l-6 6 6 6"/>',
    'chevron-h': '<path d="M6 14.5l6-6 6 6"/>',
    cadenas: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2"/>',
    alerte: '<path d="M10.3 4.5L2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.5a2 2 0 0 0-3.4 0z"/><path d="M12 10v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
    croix: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    coche: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    copier: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.2"/><path d="M15.5 8.5V5.2a1.7 1.7 0 0 0-1.7-1.7H5.2a1.7 1.7 0 0 0-1.7 1.7v8.6a1.7 1.7 0 0 0 1.7 1.7h3.3"/>',
    telecharger: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/>',
    comptoir: '<path d="M2.5 13h19M4.5 13v7.5M19.5 13v7.5"/><path d="M6.5 13V9.5h7V13M10 9.5V6h7.5v7"/>',
    lien: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    agrandir: '<path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5l-6 6M4.5 19.5l6-6"/>',
    reduire: '<path d="M19.5 9.5H14V4M4.5 14.5H10V20M14 10l6-6M10 14l-6 6"/>',
    comparer: '<rect x="3.5" y="4" width="7" height="16" rx="1.8"/><rect x="13.5" y="4" width="7" height="16" rx="1.8"/><path d="M6 9h2M6 12h2M16 12h2M16 15h2"/>',
    regenerer: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5V9H15"/>',
    fusion: '<circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="12" r="2"/><path d="M6.5 7.5v9M6.5 9c0 2.5 2.5 3 9 3"/>',
    horloge: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    historique: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5V9H9M12 8v4.5l3 1.8"/>',
    utilisateur: '<circle cx="12" cy="8.5" r="3.7"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    groupe: '<circle cx="9" cy="9" r="3.2"/><circle cx="17" cy="10" r="2.5"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 15.2a4.6 4.6 0 0 1 6 4.3"/>',
    points: '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    lune: '<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z"/>',
    direct: '<circle cx="12" cy="12" r="2.2"/><path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8M5.2 5.2a9.6 9.6 0 0 0 0 13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>',
    plan: '<path d="M5 6h14M8 10.5h11M8 15h11M11 19.5h8"/>',
    disque: '<path d="M3 15l2.6-8.6A2 2 0 0 1 7.5 5h9a2 2 0 0 1 1.9 1.4L21 15"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M17 17h.01"/>',
    corbeille: '<path d="M4 7h16M10 11v6M14 11v6M6 7l.9 12.6A1.5 1.5 0 0 0 8.4 21h7.2a1.5 1.5 0 0 0 1.5-1.4L18 7M9 7V4.5h6V7"/>',
    etincelle: '<path d="M12 3.5l1.9 5.3 5.6 1.7-5.6 1.7L12 17.5l-1.9-5.3-5.6-1.7 5.6-1.7z"/>',
    clavier: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8 14h8"/>',
    'clavier-bas': '<rect x="3" y="3.5" width="18" height="11" rx="2.5"/><path d="M7 7.5h.01M10.5 7.5h.01M14 7.5h.01M17 7.5h.01M8 11h8M9 18l3 2.5 3-2.5"/>',
    retour: '<path d="M10 6l-6 6 6 6M4.5 12H20"/>',
    cle: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16.5 6.5l2.2 2.2M14.5 8.5l1.8 1.8"/>',
    gras: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
    italique: '<path d="M10 5h8M6 19h8M14 5l-4 14"/>',
    'liste-puces': '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.8" cy="6.5" r=".6"/><circle cx="4.8" cy="12" r=".6"/><circle cx="4.8" cy="17.5" r=".6"/>',
    'case-cochee': '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8 12.2l2.8 2.8L16 9.5"/>',
    titre: '<path d="M5 5v14M14 5v14M5 12h9M17.5 19v-6l-2 1.2"/>',
    partage: '<circle cx="17.5" cy="5.5" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="M8.7 10.8l6.6-4M8.7 13.2l6.6 4"/>',
    epingle: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3zM12 14v6"/>'
  };
  var sprite = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">' +
    Object.keys(ICONES).map(function (k) { return '<symbol id="i-' + k + '" viewBox="0 0 24 24">' + ICONES[k] + '</symbol>'; }).join('') + '</svg>';
  document.body.insertAdjacentHTML('afterbegin', sprite);

  function ico(nom, cls) { return '<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + nom + '"/></svg>'; }
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ESC[c]; }); }

  /* ---------------------------------------------------------------------------
     Contenus de démonstration
     --------------------------------------------------------------------------- */
  var F = {};
  var compose = [
    '# Refile sur LaTour : explorateur et partage de fichiers.',
    '# Mis à jour par Watchtower : ne rien construire ici.',
    '',
    'services:',
    '  refile:',
    '    image: ghcr.io/fytroz/refile/refile:latest',
    '    container_name: refile',
    '    restart: unless-stopped',
    '    ports:',
    '      # 3050 à 3052 sont déjà pris (coin lecture, quitus, spotymation).',
    '      - "3053:3000"',
    '    volumes:',
    '      - /mnt/user/appdata/refile:/data',
    '      - /mnt/user/Documents:/srv/Documents',
    '      - /mnt/user/Photos:/srv/Photos:ro',
    '    environment:',
    '      TZ: Europe/Paris',
    '      PUID: 99',
    '      PGID: 100',
    '      REFILE_DERRIERE_PROXY: true',
    '    env_file: .env',
    '    labels:',
    '      - com.centurylinklabs.watchtower.enable=true',
    '    logging:',
    '      driver: json-file',
    '      options:',
    '        max-size: 10m',
    '        max-file: "3"'
  ];
  function remplacer(lignes, n, nouvelle) { var c = lignes.slice(); c[n - 1] = nouvelle; return c; }
  function inserer(lignes, apres, nouvelles) { var c = lignes.slice(); c.splice.apply(c, [apres, 0].concat(nouvelles)); return c; }

  F.compose = { nom: 'docker-compose.yml', langage: 'yaml', texte: compose.join('\n') };
  // Vos modifications : un volume en plus, des journaux plus longs.
  var composeMoi = remplacer(inserer(compose, 15, ['      - /mnt/user/Medias:/srv/Medias:ro']), 28, '        max-size: 20m');
  F.composeMoi = { nom: 'docker-compose.yml', langage: 'yaml', texte: composeMoi.join('\n') };
  // Celles de Hugo, enregistrées pendant que vous modifiiez le fichier.
  var composeDisque = inserer(remplacer(compose, 8, '    restart: always'), 20, ['      REFILE_CONVERSIONS_MAX: 2']);
  F.composeDisque = { nom: 'docker-compose.yml', langage: 'yaml', texte: composeDisque.join('\n') };
  var composeReuni = remplacer(inserer(inserer(remplacer(compose, 8, '    restart: always'), 20, ['      REFILE_CONVERSIONS_MAX: 2']), 15, ['      - /mnt/user/Medias:/srv/Medias:ro']), 29, '        max-size: 20m');
  F.composeReuni = { nom: 'docker-compose.yml', langage: 'yaml', texte: composeReuni.join('\n') };

  var sauvegarde = [
    '{',
    '  "nom": "Sauvegarde nocturne de LaTour",',
    '  "actif": true,',
    '  "planification": "0 3 * * *",',
    '  "destination": {',
    '    "type": "sftp",',
    '    "hote": "boite-noire.local",',
    '    "utilisateur": "latour",',
    '    "port": 22,',
    '    "dossier": "/sauvegardes/latour"',
    '  },',
    '  "sources": [',
    '    "/mnt/user/Documents",',
    '    "/mnt/user/Photos",',
    '    "/mnt/user/appdata"',
    '  ],',
    '  "exclure": ["*.tmp", "Thumbs.db", ".refile-corbeille", ".refile-envois"],',
    '  "retention": {',
    '    "jours": 14,',
    '    "semaines": 8,',
    '    "mois": 12',
    '  },',
    '  "chiffrement": {',
    '    "actif": true,',
    '    "cle": "/boot/config/sauvegarde.cle"',
    '  },',
    '  "notifier": {',
    '    "email": "camille@latour.lan",',
    '    "seulementSiErreur": true',
    '  }',
    '}'
  ];
  F.sauvegarde = { nom: 'sauvegarde.json', langage: 'json', texte: sauvegarde.join('\n') };
  // Le port passe à 2222… et la virgule a sauté.
  F.sauvegardeInvalide = { nom: 'sauvegarde.json', langage: 'json', texte: remplacer(sauvegarde, 9, '    "port": 2222').join('\n') };

  F.notes = { nom: 'notes-serveur.md', langage: 'markdown', texte: [
    '# Notes du serveur LaTour',
    '',
    'Unraid 7 · 4 disques + 1 parité · onduleur branché en USB.',
    'Interface d\'administration : **http://latour.lan** (réseau local seulement).',
    '',
    '## À faire',
    '',
    '- [x] Remplacer le disque 3 (erreurs SMART)',
    '- [ ] Passer Refile derrière le proxy en HTTPS',
    '- [ ] Tester une restauration des sauvegardes',
    '',
    '## Ports',
    '',
    '| Service      | Port | Remarque          |',
    '|--------------|------|-------------------|',
    '| Coin lecture | 3050 |                   |',
    '| Quitus       | 3051 |                   |',
    '| SpotyMation  | 3052 |                   |',
    '| Refile       | 3053 | derrière le proxy |',
    '',
    '## Redémarrer un conteneur',
    '',
    '```sh',
    'docker restart refile',
    'docker logs -f --tail 100 refile',
    '```',
    '',
    '> Ne jamais arrêter la grappe pendant une vérification de parité.',
    '',
    'Voir aussi `docker-compose.yml` dans ce dossier.'
  ].join('\n') };
  // Pendant la modification : une case cochée, une ligne ajoutée.
  F.notesMoi = { nom: 'notes-serveur.md', langage: 'markdown', texte: F.notes.texte
    .replace('- [ ] Passer Refile derrière le proxy en HTTPS', '- [x] Passer Refile derrière le proxy en HTTPS')
    .replace('- [ ] Tester une restauration des sauvegardes', '- [ ] Tester une restauration des sauvegardes\n- [ ] Ajouter le partage Médias à Refile') };

  F.env = { nom: '.env', langage: 'env', texte: [
    '# Valeurs propres à LaTour : ne jamais versionner ce fichier.',
    'SESSION_SECRET=4f9c2e7a1b8d6f30c5e2a9174d3b8e61',
    'REFILE_RACINES=Documents:/srv/Documents:rw,Photos:/srv/Photos:ro',
    'REFILE_URL_PUBLIQUE=https://refile.latour.fr',
    'REFILE_PORT_HOTE=3053',
    'REFILE_CONVERSIONS_MAX=2',
    'SMTP_MOT_DE_PASSE=correct-cheval-pile-agrafe'
  ].join('\n') };

  F.nfo = { nom: 'tvshow.nfo', langage: 'xml', texte: [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<tvshow>',
    '  <title>Planète Terre</title>',
    '  <originaltitle>Planet Earth</originaltitle>',
    '  <year>2006</year>',
    '  <season>1</season>',
    '  <episode>11</episode>',
    '  <genre>Documentaire</genre>',
    '  <studio>BBC</studio>',
    '  <uniqueid type="tvdb" default="true">79257</uniqueid>',
    '  <plot>Onze épisodes, des pôles aux déserts, filmés en haute définition.</plot>',
    '</tvshow>'
  ].join('\n') };

  // Journal : les dernières lignes d'un fichier de 184 Mo.
  var MESSAGES = [
    ['INFO', 'connexion réussie : camille (192.168.1.24)'],
    ['INFO', 'aperçu : /Documents/Serveur/notes-serveur.md'],
    ['INFO', 'envoi terminé : IMG_4521.HEIC (3,2 Mo) par hugo'],
    ['WARN', 'conversion du son lente : F1.Grand.Prix.Abu.Dhabi.mkv (E-AC3)'],
    ['INFO', 'lien créé par hugo : 3 fichiers, expire dans 7 jours'],
    ['ERROR', 'miniature impossible : IMG_2041.HEIC (format non pris en charge)'],
    ['INFO', 'téléchargement public : vacances-2026.zip (1,4 Go)'],
    ['DEBUG', 'cache des miniatures : 12 412 éléments, 1,8 Go'],
    ['INFO', 'purge : 2 liens expirés supprimés'],
    ['WARN', 'quota presque atteint : lea (87 Go sur 100 Go)'],
    ['INFO', 'déconnexion : mehdi'],
    ['INFO', 'enregistrement : /Documents/Serveur/docker-compose.yml par camille'],
    ['INFO', 'transfert reçu : contrat-prestation-signe.pdf (880 Ko)'],
    ['ERROR', 'envoi interrompu : A001_C003_1205.mov (reprise possible)']
  ];
  var graine = 7;
  function hasard() { graine = (graine * 16807) % 2147483647; return (graine - 1) / 2147483646; }
  var secondes = 14 * 3600 + 2 * 60 + 11;
  function horodatage() {
    secondes += 1 + Math.floor(hasard() * 40);
    var h = Math.floor(secondes / 3600), m = Math.floor(secondes / 60) % 60, s = secondes % 60;
    return '2026-12-17 ' + [h, m, s].map(function (x) { return String(x).padStart(2, '0'); }).join(':');
  }
  function ligneJournal() {
    var msg = MESSAGES[Math.floor(hasard() * MESSAGES.length)];
    return horodatage() + ' ' + (msg[0] + '    ').slice(0, 6) + msg[1];
  }
  var journal = [];
  for (var k = 0; k < 42; k++) journal.push(ligneJournal());
  F.log = { nom: 'refile.log', langage: 'log', texte: journal.join('\n') };

  /* ---------------------------------------------------------------------------
     Coloration : chaque langage rend une liste de jetons [classe, texte] par ligne.
     --------------------------------------------------------------------------- */
  function valeurYaml(v, t) {
    var com = '';
    var i = v.search(/\s#/);
    if (i >= 0) { com = v.slice(i); v = v.slice(0, i); }
    var m = v.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (m[1]) t.push(['', m[1]]);
    var corps = m[2];
    if (corps) {
      var cls = 'val';
      if (/^(["']).*\1$/.test(corps)) cls = 'chaine';
      else if (/^-?\d+(\.\d+)?$/.test(corps)) cls = 'nombre';
      else if (/^(true|false|null|yes|no|on|off|~)$/i.test(corps)) cls = 'mot';
      else if (/^[|>][-+]?$/.test(corps)) cls = 'ponct';
      t.push([cls, corps]);
    }
    if (m[3]) t.push(['', m[3]]);
    if (com) t.push(['com', com]);
  }
  function tokYaml(l) {
    var m = l.match(/^(\s*)(#.*)$/);
    if (m) return [['', m[1]], ['com', m[2]]];
    m = l.match(/^(\s*)(- )?(?:([A-Za-z_][\w.\-]*)(:)(?=\s|$))?([\s\S]*)$/);
    var t = [['', m[1]]];
    if (m[2]) t.push(['ponct', m[2]]);
    if (m[3]) { t.push(['cle', m[3]]); t.push(['ponct', m[4]]); }
    valeurYaml(m[5], t);
    return t;
  }
  function tokJson(l) {
    var t = [], m, re = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false|null)\b|([{}\[\],:])|(\s+)|([^\s"{}\[\],:]+)|([\s\S])/g;
    while ((m = re.exec(l))) {
      if (m[1]) { if (m[2]) { t.push(['cle', m[1]]); t.push(['ponct', m[2]]); } else t.push(['chaine', m[1]]); }
      else if (m[3]) t.push(['nombre', m[3]]);
      else if (m[4]) t.push(['mot', m[4]]);
      else if (m[5]) t.push(['ponct', m[5]]);
      else if (m[6]) t.push(['', m[6]]);
      else t.push(['', m[7] || m[8]]);
    }
    return t;
  }
  function inlineMd(s, t) {
    var m, re = /(\*\*[^*]+\*\*)|(`[^`]+`)|(\[[^\]]+\])(\([^)]+\))|([^*`\[]+|[*`\[])/g;
    while ((m = re.exec(s))) {
      if (m[1]) t.push(['gras', m[1]]);
      else if (m[2]) t.push(['chaine', m[2]]);
      else if (m[3]) { t.push(['lien', m[3]]); t.push(['com', m[4]]); }
      else t.push(['', m[5]]);
    }
  }
  function tokMd(l, etat) {
    var m;
    if (/^```/.test(l)) { etat.code = !etat.code; return [['com', l]]; }
    if (etat.code) return [['code', l]];
    if ((m = l.match(/^(#{1,6} )(.*)$/))) return [['ponct', m[1]], ['titre', m[2]]];
    if ((m = l.match(/^(>\s?)(.*)$/))) return [['ponct', m[1]], ['com', m[2]]];
    if (/^\|/.test(l)) return l.split(/(\|)/).filter(Boolean).map(function (s) { return s === '|' || /^[-\s:]+$/.test(s) ? ['ponct', s] : ['', s]; });
    var t = [];
    if ((m = l.match(/^(\s*)([-*+] |\d+\. )(\[[ x]\] )?/))) {
      if (m[1]) t.push(['', m[1]]);
      t.push(['ponct', m[2]]);
      if (m[3]) t.push(['mot', m[3]]);
      l = l.slice(m[0].length);
    }
    inlineMd(l, t);
    return t;
  }
  function tokLog(l) {
    var m = l.match(/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)(\s+)(INFO|WARN|ERROR|DEBUG)(\s+)(.*)$/);
    if (!m) return [['', l]];
    var niv = { INFO: 'niv-info', WARN: 'niv-warn', ERROR: 'niv-err', DEBUG: 'com' }[m[3]];
    var t = [['com', m[1]], ['', m[2]], [niv, m[3]], ['', m[4]]];
    var r = m[5].match(/^([^:]+: )(.*)$/);
    if (r) { t.push(['', r[1]]); t.push(['chaine', r[2]]); } else t.push(['', m[5]]);
    return t;
  }
  var SECRET = /SECRET|MOT_DE_PASSE|PASSWORD|TOKEN|CLE_/;
  function tokEnv(l, etat) {
    var m;
    if ((m = l.match(/^(\s*)(#.*)$/))) return [['', m[1]], ['com', m[2]]];
    if ((m = l.match(/^([A-Za-z_][\w]*)(=)(.*)$/))) {
      if (etat.masquer && SECRET.test(m[1])) return [['cle', m[1]], ['ponct', m[2]], ['masque', m[3].replace(/./g, '•')]];
      return [['cle', m[1]], ['ponct', m[2]], [/^\d+$/.test(m[3]) ? 'nombre' : 'chaine', m[3]]];
    }
    return [['', l]];
  }
  function tokXml(l) {
    var t = [], m, re = /(<\?|<\/|<)([\w:-]+)|(\s+)([\w:-]+)(=)("[^"]*")|(\?>|\/>|>)|([^<]+)/g, dansBalise = false;
    while ((m = re.exec(l))) {
      if (m[2]) { t.push(['ponct', m[1]]); t.push(['cle', m[2]]); dansBalise = true; }
      else if (m[4]) { t.push(['', m[3]]); t.push(['mot', m[4]]); t.push(['ponct', m[5]]); t.push(['chaine', m[6]]); }
      else if (m[7]) { t.push(['ponct', m[7]]); dansBalise = false; }
      else t.push([dansBalise ? '' : 'val', m[8]]);
    }
    return t;
  }
  function tokeniser(texte, langage, options) {
    var etat = { code: false, masquer: options && options.masquer };
    return texte.split('\n').map(function (l) {
      switch (langage) {
        case 'yaml': return tokYaml(l);
        case 'json': return tokJson(l);
        case 'markdown': return tokMd(l, etat);
        case 'log': return tokLog(l);
        case 'env': return tokEnv(l, etat);
        case 'xml': return tokXml(l);
        default: return [['', l]];
      }
    });
  }

  /* ---------------------------------------------------------------------------
     Outils : comparaison de lignes, blocs JSON, erreurs JSON, positions
     --------------------------------------------------------------------------- */
  function diffLignes(a, b) {
    var n = a.length, m = b.length, i, j;
    var dp = [];
    for (i = 0; i <= n; i++) dp.push(new Int32Array(m + 1));
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var ops = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { ops.push({ t: '=', a: i + 1, b: j + 1, s: a[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ t: '-', a: i + 1, s: a[i] }); i++; }
      else { ops.push({ t: '+', b: j + 1, s: b[j] }); j++; }
    }
    for (; i < n; i++) ops.push({ t: '-', a: i + 1, s: a[i] });
    for (; j < m; j++) ops.push({ t: '+', b: j + 1, s: b[j] });
    return ops;
  }
  // Marques de marge (ajout, mod, suppr) du texte courant par rapport à l'original.
  function marquesModifs(original, courant) {
    var ops = diffLignes(original.split('\n'), courant.split('\n'));
    var res = {}, compte = 0, bloc = [];
    function vider(suivante) {
      if (!bloc.length) return;
      var plus = bloc.filter(function (o) { return o.t === '+'; });
      var moins = bloc.filter(function (o) { return o.t === '-'; });
      plus.forEach(function (o) { res[o.b] = moins.length ? 'mod' : 'ajout'; });
      if (!plus.length && moins.length && suivante) res[suivante] = res[suivante] || 'suppr';
      compte += Math.max(plus.length, moins.length);
      bloc = [];
    }
    ops.forEach(function (o) { if (o.t === '=') vider(o.b); else bloc.push(o); });
    vider(courant.split('\n').length);
    return { lignes: res, compte: compte };
  }
  function blocsJson(texte) {
    var pile = [], blocs = {};
    texte.split('\n').forEach(function (l, i) {
      var s = l.replace(/"(?:[^"\\]|\\.)*"/g, '""');
      for (var c = 0; c < s.length; c++) {
        var ch = s[c];
        if (ch === '{' || ch === '[') pile.push({ ligne: i + 1, ch: ch });
        else if (ch === '}' || ch === ']') {
          var o = pile.pop();
          if (o && o.ligne !== i + 1) blocs[o.ligne] = { fin: i + 1, ch: o.ch };
        }
      }
    });
    return blocs;
  }
  function resumeBloc(lignes, debut, fin, ch) {
    var ind = (lignes[debut - 1].match(/^\s*/)[0].length) + 2, n = 0;
    for (var i = debut; i < fin - 1; i++) {
      var l = lignes[i], lead = l.match(/^\s*/)[0].length;
      if (lead === ind && l.trim() && !/^[}\]]/.test(l.trim())) n++;
    }
    if (ch === '{') return n + (n > 1 ? ' clés' : ' clé');
    return n + (n > 1 ? ' éléments' : ' élément');
  }
  function erreurJson(texte) {
    try { JSON.parse(texte); return null; } catch (e) {
      var msg = String(e.message), l, c, m;
      var lignes = texte.split('\n');
      if ((m = msg.match(/line (\d+) column (\d+)/))) { l = +m[1]; c = +m[2]; }
      else if ((m = msg.match(/position (\d+)/))) { var avant = texte.slice(0, +m[1]).split('\n'); l = avant.length; c = avant[avant.length - 1].length + 1; }
      else { l = lignes.length; c = 1; }
      var texteFr = 'JSON invalide à la ligne ' + l + ', colonne ' + c, virgule = false;
      if (/after property value|after array element/i.test(msg)) {
        // La virgule manque à la fin de la ligne non vide précédente.
        var p = l - 1;
        while (p > 1 && !lignes[p - 1].trim()) p--;
        if (c <= (lignes[l - 1].match(/^\s*/)[0].length + 1) && p >= 1) l = p;
        texteFr = 'Virgule manquante à la fin de la ligne ' + l;
        virgule = true;
      } else if (/double-quoted property name/i.test(msg)) texteFr = 'Nom de clé attendu ligne ' + l + ' : une virgule de trop juste avant ?';
      else if (/Unexpected end/i.test(msg)) texteFr = 'Le JSON s\'arrête trop tôt : une accolade ou un crochet n\'est pas fermé';
      else if (/Unterminated string|Bad control/i.test(msg)) texteFr = 'Guillemet non fermé ligne ' + l;
      else if (/Unexpected token|Unexpected non-whitespace/i.test(msg)) texteFr = 'Caractère inattendu ligne ' + l + ', colonne ' + c;
      var ligne = lignes[l - 1] || '';
      var fin = ligne.replace(/\s+$/, '').length;
      var debut = virgule ? ligne.lastIndexOf(' ', fin - 1) + 1 : Math.max(0, c - 1);
      if (!virgule) fin = Math.min(Math.max(debut + 1, fin), debut + 12);
      return { l: l, de: debut, a: fin, message: texteFr, virgule: virgule };
    }
  }
  function cheminJson(texte, n) {
    var pile = [];
    var lignes = texte.split('\n');
    for (var i = 0; i < n && i < lignes.length; i++) {
      var l = lignes[i], niv = Math.floor(l.match(/^\s*/)[0].length / 2);
      var m = l.match(/^\s*"([^"]+)"\s*:/);
      pile.length = niv;
      if (m) pile[niv] = m[1];
    }
    return pile.filter(Boolean).join('.') || '(racine)';
  }
  function cheminYaml(texte, n) {
    var pile = [];
    var lignes = texte.split('\n');
    for (var i = 0; i < n && i < lignes.length; i++) {
      var l = lignes[i];
      if (!l.trim() || /^\s*#/.test(l)) continue;
      var niv = Math.floor(l.match(/^\s*/)[0].length / 2);
      var m = l.match(/^\s*(?:- )?([A-Za-z_][\w.\-]*):(?=\s|$)/);
      pile.length = niv;
      if (m) pile[niv] = m[1];
    }
    return pile.filter(Boolean).join(' › ') || '';
  }
  function posDe(ta) {
    var avant = ta.value.slice(0, ta.selectionStart).split('\n');
    return { l: avant.length, c: avant[avant.length - 1].length + 1 };
  }
  function indexDe(texte, l, c) {
    var L = texte.split('\n'), i = 0;
    for (var k = 0; k < l - 1 && k < L.length; k++) i += L[k].length + 1;
    return i + Math.min(c - 1, (L[l - 1] || '').length);
  }
  function lirePos(s) { if (!s) return null; var p = s.split(':'); return { l: +p[0], c: +(p[1] || 1) }; }
  function heure() { var d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function nombre(n) { return n.toLocaleString('fr-FR'); }

  /* ---------------------------------------------------------------------------
     Rendu d'une ligne : jetons découpés aux bornes (curseur, erreur, recherche)
     --------------------------------------------------------------------------- */
  var CURSEUR = '<span class="ed-curseur" aria-hidden="true"></span>';
  function rendreLigne(jetons, marques) {
    // Guides d'indentation : l'indentation de tête est découpée par 2 espaces.
    if (marques.guides && jetons.length && jetons[0][0] === '' && /^ +$/.test(jetons[0][1])) {
      var tete = jetons[0][1], nouv = [];
      while (tete.length >= 2) { nouv.push(['ind', '  ']); tete = tete.slice(2); }
      if (tete) nouv.push(['', tete]);
      jetons = nouv.concat(jetons.slice(1));
    }
    var bornes = [];
    marques.plages.forEach(function (p) { bornes.push(p.de, p.a); });
    if (marques.curseur != null) bornes.push(marques.curseur);
    var pos = 0, html = '', curseurPose = false;
    jetons.forEach(function (j) {
      var cls = j[0], txt = j[1];
      var coupes = bornes.filter(function (b) { return b > pos && b < pos + txt.length; }).map(function (b) { return b - pos; });
      coupes = coupes.filter(function (v, i) { return coupes.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
      coupes.push(txt.length);
      var debut = 0;
      coupes.forEach(function (coupe) {
        var morceau = txt.slice(debut, coupe), p = pos + debut;
        if (!curseurPose && marques.curseur === p) { html += CURSEUR; curseurPose = true; }
        var extra = marques.plages.filter(function (r) { return p >= r.de && p < r.a; }).map(function (r) { return r.cls; });
        var classes = (cls ? 't-' + cls : '') + (extra.length ? ' ' + extra.join(' ') : '');
        html += classes.trim() ? '<span class="' + classes.trim() + '">' + esc(morceau) + '</span>' : esc(morceau);
        debut = coupe;
      });
      pos += txt.length;
    });
    if (!curseurPose && marques.curseur != null) html += CURSEUR;
    return html;
  }

  /* ---------------------------------------------------------------------------
     Éditeur : <div class="ed" data-fichier="compose" [data-texte="composeMoi"]
       [data-editable] [data-curseur="16:38"] [data-replis="18,23"] [data-debut]
       [data-recherche="Medias"] [data-masquer] [data-focus] [data-sans-guides]>
     --------------------------------------------------------------------------- */
  function editable(ed) {
    if (!ed.hasAttribute('data-editable')) return false;
    var z = ed.closest('[data-mode]');
    return !z || z.dataset.mode === 'modifier';
  }
  function scene(el) { return el.closest('.etat') || document; }
  function initEditeur(ed) {
    if (ed._pret) return;
    ed._pret = true;
    var f = F[ed.dataset.fichier];
    ed._langage = ed.dataset.langage || f.langage;
    ed._nom = f.nom;
    ed._original = f.texte;
    ed._initial = (F[ed.dataset.texte] || f).texte;
    ed._texte = ed._initial;
    ed._curseur = lirePos(ed.dataset.curseur);
    ed._replis = {};
    (ed.dataset.replis || '').split(',').filter(Boolean).forEach(function (n) { ed._replis[+n] = true; });
    ed.innerHTML = '<div class="ed-defile"><div class="ed-lignes"><div class="ed-rendu"></div></div></div>';
    ed.addEventListener('click', function (e) {
      var b = e.target.closest('.ed-plier, .ed-resume');
      if (!b) return;
      var n = +b.dataset.ligne;
      ed._replis[n] = !ed._replis[n];
      rendre(ed);
    });
    ed.addEventListener('mouseover', function (e) {
      var r = e.target.closest('.ed-l');
      if (!r) return;
      var s = scene(ed), cible = s.querySelector('[data-role="chemin"]');
      if (!cible) return;
      var n = +r.dataset.n;
      var ch = ed._langage === 'json' ? cheminJson(ed._texte, n) : ed._langage === 'yaml' ? cheminYaml(ed._texte, n) : '';
      if (ch) cible.textContent = ch;
    });
  }
  function rendre(ed) {
    initEditeur(ed);
    var d = ed.dataset, texte = ed._texte, langage = ed._langage, modif = editable(ed);
    var lignesTxt = texte.split('\n');
    var jetons = tokeniser(texte, langage, { masquer: 'masquer' in d });
    var debut = +d.debut || 1;
    var curseur = ed._curseur;
    var actif = d.actif ? +d.actif : (modif && curseur ? curseur.l : 0);
    var modifs = ed._original !== texte ? marquesModifs(ed._original, texte) : { lignes: {}, compte: 0 };
    ed._compte = modifs.compte;
    ed._erreur = langage === 'json' && (modif || d.texte) ? erreurJson(texte) : null;
    var err = ed._erreur;
    var blocs = langage === 'json' && !modif ? blocsJson(texte) : null;
    var guides = !('sansGuides' in d) && (langage === 'json' || langage === 'yaml' || langage === 'xml');
    var recherche = d.recherche ? d.recherche.toLowerCase() : '';
    var chiffres = String(debut + lignesTxt.length - 1).length;
    ed.style.setProperty('--ed-nw', Math.max(2, chiffres) + 'ch');
    ed.classList.toggle('en-edition', modif);
    var html = '', cache = 0;
    for (var i = 0; i < jetons.length; i++) {
      var n = i + 1, replie = false;
      if (n <= cache) continue;
      var plages = [];
      if (err && err.l === n) plages.push({ de: err.de, a: Math.max(err.a, err.de + 1), cls: 'ed-souligne' });
      if (recherche) {
        var bas = lignesTxt[i].toLowerCase(), p = bas.indexOf(recherche);
        while (p >= 0) { plages.push({ de: p, a: p + recherche.length, cls: 'ed-trouve' }); p = bas.indexOf(recherche, p + recherche.length); }
      }
      var contenu = rendreLigne(jetons[i], { guides: guides, plages: plages, curseur: modif && curseur && curseur.l === n ? curseur.c - 1 : null });
      var marge = '';
      if (blocs && blocs[n]) {
        replie = !!ed._replis[n];
        marge += '<button type="button" class="ed-plier" data-ligne="' + n + '" aria-expanded="' + !replie + '" aria-label="' + (replie ? 'Déplier' : 'Replier') + ' les lignes ' + n + ' à ' + blocs[n].fin + '">' + ico('chevron-b') + '</button>';
        if (replie) {
          var finTxt = lignesTxt[blocs[n].fin - 1].trim();
          contenu += '<button type="button" class="ed-resume" data-ligne="' + n + '" title="Déplier">' + resumeBloc(lignesTxt, n, blocs[n].fin, blocs[n].ch) + '</button>' + rendreLigne(tokJson(finTxt), { plages: [] });
          cache = blocs[n].fin;
        }
      }
      if (modifs.lignes[n]) marge += '<i class="ed-trait ' + modifs.lignes[n] + '"></i>';
      if (err && err.l === n) {
        marge = '<i class="ed-pastille-err" title="' + esc(err.message) + '">!</i>';
        contenu += '<span class="ed-lens" aria-hidden="true">' + esc(err.message) + '</span>';
      }
      var cls = 'ed-l' + (n === actif ? ' actif' : '') + (err && err.l === n ? ' err' : '') + (replie ? ' replie' : '');
      html += '<div class="' + cls + '" data-n="' + n + '"><span class="ed-n">' + (debut + i) + '</span><span class="ed-m">' + marge + '</span><span class="ed-c">' + contenu + '</span></div>';
    }
    ed.querySelector('.ed-rendu').innerHTML = html;
    if (modif) brancherSaisie(ed); else { var ta = ed.querySelector('.ed-saisie'); if (ta) ta.remove(); }
    if ('fin' in d && !ed._finFaite && ed.offsetParent) { var df = ed.querySelector('.ed-defile'); df.scrollTop = df.scrollHeight; ed._finFaite = true; }
    if (d.defiler && !ed._defile && ed.offsetParent) {
      var cible = ed.querySelector('.ed-l[data-n="' + d.defiler + '"]'), df2 = ed.querySelector('.ed-defile');
      if (cible) { df2.scrollTop = cible.offsetTop - df2.clientHeight * 0.55; ed._defile = true; }
    }
    // Rendu Markdown lié à cet éditeur
    if (ed.id) document.querySelectorAll('[data-md-de="' + ed.id + '"]').forEach(function (r) { r.innerHTML = mdVersHtml(ed._texte); });
  }
  function brancherSaisie(ed) {
    var ta = ed.querySelector('.ed-saisie');
    if (!ta) {
      ta = document.createElement('textarea');
      ta.className = 'ed-saisie';
      ta.spellcheck = false;
      ['autocapitalize', 'autocomplete', 'autocorrect'].forEach(function (a) { ta.setAttribute(a, 'off'); });
      ta.setAttribute('aria-label', 'Contenu de ' + ed._nom);
      ed.querySelector('.ed-lignes').appendChild(ta);
      ta.value = ed._texte;
      ta.addEventListener('input', function () {
        ed._texte = ta.value;
        ed._curseur = posDe(ta);
        rendre(ed);
        majScene(scene(ed));
        majPosition(ed);
      });
      ['keyup', 'click', 'select', 'focus'].forEach(function (t) { ta.addEventListener(t, function () { ed._curseur = posDe(ta); majPosition(ed); }); });
      ta.addEventListener('blur', function () { ed._curseur = posDe(ta); rendre(ed); });
      ta.addEventListener('keydown', function (e) {
        if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          if (!document.execCommand('insertText', false, '  ')) ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
        }
      });
    } else if (ta.value !== ed._texte) ta.value = ed._texte;
  }
  function majPosition(ed) {
    var s = scene(ed), c = ed._curseur;
    if (!c) return;
    s.querySelectorAll('[data-role="position"]').forEach(function (p) { p.textContent = 'Ligne ' + c.l + ', colonne ' + c.c; });
    ed.querySelectorAll('.ed-l.actif').forEach(function (r) { r.classList.remove('actif'); });
    var r = ed.querySelector('.ed-l[data-n="' + c.l + '"]');
    if (r) r.classList.add('actif');
    var ch = s.querySelector('[data-role="chemin"]');
    if (ch) ch.textContent = ed._langage === 'json' ? cheminJson(ed._texte, c.l) : ed._langage === 'yaml' ? cheminYaml(ed._texte, c.l) : ch.textContent;
  }
  function focaliser(ed, pos) {
    var ta = ed.querySelector('.ed-saisie');
    if (!ta) return;
    var p = pos || ed._curseur || { l: 1, c: 1 };
    ta.focus({ preventScroll: true });
    var i = indexDe(ed._texte, p.l, p.c);
    ta.setSelectionRange(i, i);
    ed._curseur = posDe(ta);
    majPosition(ed);
    var r = ed.querySelector('.ed-l[data-n="' + p.l + '"]'), df = ed.querySelector('.ed-defile');
    if (r && df && (r.offsetTop > df.scrollTop + df.clientHeight - 40 || r.offsetTop < df.scrollTop)) df.scrollTop = r.offsetTop - df.clientHeight / 2;
  }

  /* ---------------------------------------------------------------------------
     Markdown : rendu du sous-ensemble utilisé par les notes
     --------------------------------------------------------------------------- */
  function enLigne(s) {
    return esc(s)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" data-faux>$1</a>');
  }
  function mdVersHtml(src) {
    var L = src.split('\n'), i = 0, h = '', m, n = 0;
    function ligneDe() { return ' data-ligne="' + (i + 1) + '"'; }
    while (i < L.length) {
      var l = L[i];
      if (!l.trim()) { i++; continue; }
      if ((m = l.match(/^(#{1,6}) (.*)$/))) { h += '<h' + m[1].length + ligneDe() + ' id="t-' + (++n) + '">' + enLigne(m[2]) + '</h' + m[1].length + '>'; i++; continue; }
      if (/^```/.test(l)) { var code = [], a = ligneDe(); i++; while (i < L.length && !/^```/.test(L[i])) code.push(L[i++]); i++; h += '<pre' + a + '><code>' + esc(code.join('\n')) + '</code></pre>'; continue; }
      if (/^>/.test(l)) { var q = [], aq = ligneDe(); while (i < L.length && /^>/.test(L[i])) q.push(L[i++].replace(/^>\s?/, '')); h += '<blockquote' + aq + '><p>' + enLigne(q.join(' ')) + '</p></blockquote>'; continue; }
      if (/^\|/.test(l)) {
        var rangs = [], at = ligneDe();
        while (i < L.length && /^\|/.test(L[i])) rangs.push(L[i++]);
        var cellules = function (r) { return r.replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); };
        h += '<table' + at + '><thead><tr>' + cellules(rangs[0]).map(function (c) { return '<th>' + enLigne(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rangs.slice(2).map(function (r) { return '<tr>' + cellules(r).map(function (c) { return '<td>' + enLigne(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
        continue;
      }
      if (/^\s*[-*+] /.test(l)) {
        var items = [], al = ligneDe();
        while (i < L.length && /^\s*[-*+] /.test(L[i])) items.push(L[i++].replace(/^\s*[-*+] /, ''));
        var taches = items.some(function (x) { return /^\[[ x]\] /.test(x); });
        h += '<ul' + al + (taches ? ' class="taches"' : '') + '>' + items.map(function (x) {
          var t = x.match(/^\[([ x])\] (.*)$/);
          return t ? '<li><span class="case-md' + (t[1] === 'x' ? ' coche' : '') + '">' + (t[1] === 'x' ? ico('coche') : '') + '</span>' + enLigne(t[2]) + '</li>' : '<li>' + enLigne(x) + '</li>';
        }).join('') + '</ul>';
        continue;
      }
      var p = [], ap = ligneDe();
      while (i < L.length && L[i].trim() && !/^(#{1,6} |```|>|\||\s*[-*+] )/.test(L[i])) p.push(L[i++]);
      h += '<p' + ap + '>' + enLigne(p.join(' ')) + '</p>';
    }
    return h;
  }

  /* ---------------------------------------------------------------------------
     Plan (sommaire) : titres Markdown, clés YAML ou JSON
     --------------------------------------------------------------------------- */
  function rendrePlan(el) {
    var f = F[el.dataset.plan], L = f.texte.split('\n'), items = [];
    L.forEach(function (l, i) {
      var m;
      if (f.langage === 'markdown' && (m = l.match(/^(#{1,3}) (.*)$/))) items.push({ n: i + 1, niv: m[1].length - 1, t: m[2] });
      if (f.langage === 'yaml' && (m = l.match(/^(\s*)([A-Za-z_][\w.\-]*):(?=\s|$)/)) && m[1].length <= 4) items.push({ n: i + 1, niv: m[1].length / 2, t: m[2] });
      if (f.langage === 'json' && (m = l.match(/^(\s*)"([^"]+)"\s*:\s*(.)/)) && m[1].length <= 4) {
        var type = m[3] === '{' ? '{ }' : m[3] === '[' ? '[ ]' : '';
        items.push({ n: i + 1, niv: m[1].length / 2 - 1, t: m[2], type: type });
      }
    });
    var actif = +el.dataset.actif || 0;
    el.innerHTML = items.map(function (it) {
      return '<button type="button" class="plan-el' + (it.n === actif ? ' actif' : '') + '" data-aller-ligne="' + it.n + '" style="--niv:' + it.niv + '"><span>' + esc(it.t) + '</span>' + (it.type ? '<small>' + it.type + '</small>' : '') + '</button>';
    }).join('');
  }

  /* ---------------------------------------------------------------------------
     Comparaison : <div class="diff" data-gauche="composeDisque" data-droite="composeMoi"
       data-base="compose" data-vue="unifie|cote" data-qui="HM">
     --------------------------------------------------------------------------- */
  function badge(qui) {
    if (qui === 'moi') return '<span class="auteur moi" title="Votre modification">Vous</span>';
    return '<span class="auteur autre" title="Modification de Hugo Martin">HM</span>';
  }
  function rendreDiff(el) {
    el.classList.toggle('cote', el.dataset.vue === 'cote');
    var g = F[el.dataset.gauche].texte.split('\n'), dr = F[el.dataset.droite].texte.split('\n');
    var base = el.dataset.base ? F[el.dataset.base].texte.split('\n') : null;
    var dansBase = function (s) { return base ? base.indexOf(s) >= 0 : false; };
    var ops = diffLignes(g, dr);
    // Blocs : retraits d'abord, puis ajouts ; auteur déduit de la version d'origine.
    var rangs = [], bloc = [];
    function vider() {
      if (!bloc.length) return;
      var lignes = bloc.map(function (o) {
        // '-' : seulement sur le disque ; '+' : seulement chez vous.
        var surDisque = o.t === '-';
        var ajout = !dansBase(o.s);
        var qui = surDisque ? (ajout ? 'autre' : 'moi') : (ajout ? 'moi' : 'autre');
        return { t: ajout ? 'ajout' : 'retrait', o: o, qui: qui };
      });
      lignes.sort(function (a, b) { return (a.t === 'retrait' ? 0 : 1) - (b.t === 'retrait' ? 0 : 1); });
      rangs.push({ bloc: lignes, brut: bloc });
      bloc = [];
    }
    ops.forEach(function (o) { if (o.t === '=') { vider(); rangs.push({ egal: o }); } else bloc.push(o); });
    vider();
    var ctx = 2;
    if (el.dataset.vue === 'cote') { rendreCote(el, rangs); return; }
    var html = '', i = 0;
    while (i < rangs.length) {
      if (rangs[i].egal) {
        var j = i;
        while (j < rangs.length && rangs[j].egal) j++;
        var run = rangs.slice(i, j), avantChang = i > 0, apresChang = j < rangs.length;
        var garde = run.map(function (r, k) { return (avantChang && k < ctx) || (apresChang && k >= run.length - ctx); });
        var k = 0;
        while (k < run.length) {
          if (garde[k]) { var o = run[k].egal; html += ligneDiff('egal', o.a, o.b, o.s, ''); k++; }
          else { var deb = k; while (k < run.length && !garde[k]) k++; html += '<button type="button" class="dl pli" data-deplier>' + ico('chevron-b', 'ico-s') + (k - deb) + (k - deb > 1 ? ' lignes identiques' : ' ligne identique') + '</button><template>' + run.slice(deb, k).map(function (r) { return ligneDiff('egal', r.egal.a, r.egal.b, r.egal.s, ''); }).join('') + '</template>'; }
        }
        i = j;
      } else {
        rangs[i].bloc.forEach(function (x) { html += ligneDiff(x.t, x.o.a || '', x.o.b || '', x.o.s, badge(x.qui)); });
        i++;
      }
    }
    el.innerHTML = '<div class="dl-tete"><span>LaTour</span><span>Vous</span><span></span><span></span><span>Contenu</span></div>' + html;
  }
  function ligneDiff(t, a, b, s, qui) {
    var signe = t === 'ajout' ? '+' : t === 'retrait' ? '−' : '';
    return '<div class="dl ' + t + '"><span class="dn">' + a + '</span><span class="dn">' + b + '</span><span class="dq">' + qui + '</span><span class="ds">' + signe + '</span><span class="dc">' + rendreLigne(tokYaml(s), { plages: [] }) + '</span></div>';
  }
  function rendreCote(el, rangs) {
    var g = '', d = '';
    rangs.forEach(function (r, idx) {
      if (r.egal) {
        g += cote('egal', r.egal.a, r.egal.s); d += cote('egal', r.egal.b, r.egal.s);
        return;
      }
      var moins = r.brut.filter(function (o) { return o.t === '-'; }), plus = r.brut.filter(function (o) { return o.t === '+'; });
      var n = Math.max(moins.length, plus.length);
      var quiBloc = r.bloc.some(function (x) { return x.qui === 'autre'; }) ? 'autre' : 'moi';
      for (var k = 0; k < n; k++) {
        var debutBloc = k === 0;
        g += moins[k] ? cote('disque', moins[k].a, moins[k].s, debutBloc ? choixBloc(idx, quiBloc) : '') : cote('creux', '', '', debutBloc ? choixBloc(idx, quiBloc) : '');
        d += plus[k] ? cote('vous', plus[k].b, plus[k].s) : cote('creux', '', '');
      }
    });
    el.innerHTML = '<div class="cote-col"><div class="cote-tete">' + ico('disque', 'ico-s') + '<b>Sur LaTour</b><span>enregistré par Hugo Martin à 14:32</span></div>' + g + '</div>' +
      '<div class="cote-col"><div class="cote-tete">' + ico('crayon', 'ico-s') + '<b>Votre version</b><span>non enregistrée</span></div>' + d + '</div>';
  }
  function choixBloc(idx, qui) {
    return '<span class="cote-choix">' + (qui === 'autre'
      ? '<button type="button" class="pastille-btn" data-pris="' + idx + '" title="Garder ce changement de Hugo">' + ico('coche', 'ico-s') + 'Garder (Hugo)</button>'
      : '<button type="button" class="pastille-btn moi" data-pris="' + idx + '" title="Garder votre changement">' + ico('coche', 'ico-s') + 'Garder (vous)</button>') + '</span>';
  }
  function cote(t, n, s, extra) {
    return '<div class="cl ' + t + '"><span class="dn">' + n + '</span><span class="dc">' + (s ? rendreLigne(tokYaml(s), { plages: [] }) : '') + '</span>' + (extra || '') + '</div>';
  }

  /* ---------------------------------------------------------------------------
     Gabarits : décor commun (en-tête, lieux, liste, arbre, téléphone, clavier)
     --------------------------------------------------------------------------- */
  var MARQUE = '<span class="marque-r"><svg viewBox="0 0 32 32" aria-hidden="true" shape-rendering="geometricPrecision"><rect width="32" height="32" rx="8" class="ms-fond-r"/><path d="M9.5 8.5H18a5 5 0 0 1 0 10h-4.5l7 6.5" class="ms-r"/><circle cx="13.5" cy="13.5" r="1.5" class="ms-point"/></svg><span>Re<i>:</i>File</span></span>';
  var DOSSIER = [
    { nom: 'scripts', dossier: true, date: '2 déc.', taille: '4 éléments' },
    { nom: 'docker-compose.yml', cat: 'code', ext: 'YML', date: 'il y a 3 jours', taille: '1,1 Ko' },
    { nom: '.env', cat: 'code', ext: 'ENV', date: 'il y a 3 jours', taille: '412 o' },
    { nom: 'notes-serveur.md', cat: 'markdown', ext: 'MD', date: 'hier', taille: '1,4 Ko' },
    { nom: 'README.md', cat: 'markdown', ext: 'MD', date: '12 nov.', taille: '2,3 Ko' },
    { nom: 'sauvegarde.json', cat: 'code', ext: 'JSON', date: '28 nov.', taille: '812 o' },
    { nom: 'refile.log', cat: 'texte', ext: 'LOG', date: 'à l\'instant', taille: '184 Mo' },
    { nom: 'base.sqlite', cat: 'autre', ext: 'DB', date: 'à l\'instant', taille: '48,2 Mo' }
  ];
  function vignette(f, cls) {
    if (f.dossier) return '<span class="vg vg-dossier ' + (cls || '') + '" style="--h:30">' + ico('dossier') + '</span>';
    var h = { code: 262, markdown: 30, texte: 40, autre: 210 }[f.cat];
    var i = { code: 'code', markdown: 'texte', texte: 'texte', autre: 'fichier' }[f.cat];
    return '<span class="vg avec-ext ' + (cls || '') + '" style="--h:' + h + '">' + ico(i) + '<span class="vg-ext">' + f.ext + '</span></span>';
  }
  var G = {};
  G.tete = function (d) {
    return '<header class="tete-m" aria-hidden="true">' + MARQUE +
      '<span class="rech">' + ico('recherche', 'ico-s') + '<span>Chercher partout sur LaTour</span><kbd>/</kbd></span>' +
      '<span class="actions"><span class="btn-icone">' + ico('etincelle') + '</span><span class="btn-icone">' + ico('clavier') + '</span>' +
      '<span class="btn-icone theme-ico">' + ico('soleil', 'ico-soleil') + ico('lune', 'ico-lune') + '</span>' +
      '<span class="avatar" style="--h:' + (d.qui === 'HM' ? 18 : 262) + '">' + (d.qui || 'CL') + '</span></span></header>';
  };
  function lieu(i, nom, actif, ro) {
    return '<span class="lieu-m' + (actif ? ' actif' : '') + '">' + ico(i) + '<span>' + nom + '</span>' + (ro ? '<small title="Lecture seule">' + ico('cadenas', 'ico-s') + '</small>' : '') + '</span>';
  }
  G.lieux = function (d) {
    var ici = d.lieu || 'Documents';
    return '<nav class="lieux-m" aria-hidden="true"><p>Lieux</p>' +
      lieu('disque', 'Documents', ici === 'Documents') + lieu('dossier', 'Photos', ici === 'Photos', true) + lieu('dossier', 'Médias', ici === 'Médias', true) + lieu('dossier', 'Atelier', ici === 'Atelier') +
      '<p class="sep">Échanges</p>' + lieu('groupe', 'Partagés avec moi') + lieu('lien', 'Liens et transferts') + lieu('corbeille', 'Corbeille') + '</nav>';
  };
  G.liste = function (d) {
    var sel = d.sel || '', modif = (d.modif || '').split(','), att = d.attente || '';
    return '<main class="centre-m" aria-hidden="true"><div class="barre-m"><h2>Serveur</h2><span class="pastille neutre">8 éléments</span>' + (d.verrou ? '<span class="pastille neutre">' + ico('cadenas') + 'Lecture seule</span>' : '') + '</div>' +
      '<div class="ariane-m">Documents <span>›</span> Serveur</div>' +
      '<div class="entetes-m"><span></span><span>Nom</span><span>Modifié</span><span class="droite">Taille</span></div><div class="liste-m">' +
      DOSSIER.map(function (f) {
        var m = modif.indexOf(f.nom) >= 0;
        return '<div class="rg' + (f.nom === sel ? ' sel' : '') + (f.nom === att ? ' survol' : '') + '">' + vignette(f) + '<span class="rg-nom"><span>' + esc(f.nom) + '</span>' +
          (m ? '<span class="pastille-modif" title="Modifications non enregistrées">' + (d.brouillon ? 'brouillon' : 'modifié') + '</span>' : '') + '</span><span class="rg-date">' + f.date + '</span><span class="rg-taille">' + f.taille + '</span></div>';
      }).join('') + '</div></main>';
  };
  G.fond = function (d) { return '<div class="app-m fond-app" aria-hidden="true">' + G.tete(d) + G.lieux(d) + G.liste(d) + '</div>'; };
  G.arbre = function (d) {
    var sel = d.sel || '', ouverts = (d.ouverts || '').split(','), modif = (d.modif || '').split(',');
    function el(f) {
      if (f.dossier) return '<span class="arb" style="--niv:1">' + ico('chevron-d', 'ico-s') + ico('dossier') + '<span>' + f.nom + '</span></span>';
      var classes = 'arb' + (f.nom === sel ? ' sel' : '') + (ouverts.indexOf(f.nom) >= 0 ? ' ouvert' : '') + (f.cat === 'autre' ? ' inerte' : '');
      var fin = modif.indexOf(f.nom) >= 0 ? '<i class="point-modif" title="Modifié"></i>' : (f.cat === 'autre' ? '<small>binaire</small>' : f.nom === 'refile.log' ? '<small>184 Mo</small>' : '');
      return '<span class="' + classes + '" style="--niv:1"><span class="arb-esp"></span>' + ico(f.cat === 'markdown' || f.cat === 'texte' ? 'texte' : f.cat === 'autre' ? 'fichier' : 'code') + '<span>' + esc(f.nom) + '</span>' + fin + '</span>';
    }
    return '<nav class="at-fichiers" aria-label="Fichiers du dossier"><p class="at-titre-col"><span>Serveur</span><span class="at-titre-act">' + ico('plus', 'ico-s') + '</span></p>' +
      '<span class="arb ouvert-d" style="--niv:0">' + ico('chevron-b', 'ico-s') + ico('dossier') + '<span>Serveur</span>' + (d.verrou ? '<small>' + ico('cadenas', 'ico-s') + '</small>' : '') + '</span>' +
      DOSSIER.map(el).join('') + '<p class="at-titre-col at-sous">Ouverts récemment</p>' +
      '<span class="arb" style="--niv:0"><span class="arb-esp"></span>' + ico('code') + '<span>Atelier › site › config.toml</span></span>' +
      '<span class="arb" style="--niv:0"><span class="arb-esp"></span>' + ico('texte') + '<span>Famille › liste-noel.txt</span></span></nav>';
  };
  G.statut = function () {
    return '<div class="tel-statut" aria-hidden="true"><span>14:37</span><span class="tel-icones"><svg viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg><svg viewBox="0 0 16 12"><path d="M8 11.5l2.3-2.8a3.6 3.6 0 0 0-4.6 0zM3.3 5.8a7.4 7.4 0 0 1 9.4 0l-1.4 1.7a5.2 5.2 0 0 0-6.6 0zM.8 2.9a11.3 11.3 0 0 1 14.4 0l-1.4 1.7a9 9 0 0 0-11.6 0z"/></svg><svg viewBox="0 0 26 12"><rect x=".5" y=".5" width="22" height="11" rx="3" fill="none" stroke="currentColor" opacity=".45"/><rect x="2" y="2" width="15" height="8" rx="1.6"/><rect x="23.6" y="4" width="1.6" height="4" rx=".8" opacity=".45"/></svg></span></div><div class="tel-ilot"></div>';
  };
  G.clavier = function () {
    var r = ['azertyuiop', 'qsdfghjklm', 'wxcvbn'];
    function touches(s) { return s.split('').map(function (c) { return '<span class="tc">' + c + '</span>'; }).join(''); }
    return '<div class="clavier-m" aria-hidden="true"><div class="rangee-t">' + touches(r[0]) + '</div><div class="rangee-t">' + touches(r[1]) + '</div>' +
      '<div class="rangee-t"><span class="tc fn">⇧</span>' + touches(r[2]) + '<span class="tc">\'</span><span class="tc fn">⌫</span></div>' +
      '<div class="rangee-t"><span class="tc fn l2">123</span><span class="tc fn">☺</span><span class="tc espace">espace</span><span class="tc fn l2">retour</span></div></div>';
  };

  /* ---------------------------------------------------------------------------
     États de la scène : pastille, enregistrer, erreurs, onglets
     --------------------------------------------------------------------------- */
  function editeurs(s) { return Array.prototype.filter.call(s.querySelectorAll('.ed[data-editable]'), function (ed) { return ed._pret && editable(ed) && !ed.closest('[hidden]'); }); }
  function modifie(ed) { return ed._texte !== ed._original; }
  function majScene(s) {
    var eds = editeurs(s);
    var mods = eds.filter(modifie), errs = eds.filter(function (ed) { return ed._erreur; });
    var compte = mods.reduce(function (t, ed) { return t + (ed._compte || 0); }, 0);
    var conflit = enConflit(s);
    s.querySelectorAll('[data-role="pastille"]').forEach(function (p) {
      p.classList.toggle('modifie', mods.length > 0 && !errs.length && !conflit);
      p.classList.toggle('erreur', errs.length > 0 || conflit);
      if (conflit) p.textContent = 'Conflit avec la version de Hugo';
      else if (errs.length) p.textContent = errs.length > 1 ? errs.length + ' erreurs' : '1 erreur';
      else if (mods.length) p.textContent = 'Modifié · ' + compte + (compte > 1 ? ' lignes' : ' ligne');
      else p.textContent = p.dataset.enregistre ? 'Enregistré à ' + p.dataset.enregistre : 'Aucune modification';
    });
    s.querySelectorAll('[data-role="enregistrer"]').forEach(function (b) {
      b.classList.toggle('bloque', errs.length > 0 || conflit);
      b.setAttribute('aria-disabled', String(!mods.length && !conflit));
    });
    s.querySelectorAll('[data-role="erreurs"]').forEach(function (z) {
      z.hidden = !errs.length;
      var e = errs[0] && errs[0]._erreur;
      var t = z.querySelector('[data-role="erreur-texte"]');
      if (e && t) t.textContent = e.message + '.';
      var c = z.querySelector('[data-role="correctif"]');
      if (c) c.hidden = !(e && e.virgule);
      var a = z.querySelector('[data-role="aller-erreur"]');
      if (a && e) a.textContent = 'Aller à la ligne ' + e.l;
    });
    s.querySelectorAll('[data-role="si-erreur"]').forEach(function (z) { z.hidden = !errs.length; });
    s.querySelectorAll('[data-role="si-propre"]').forEach(function (z) { z.hidden = errs.length > 0; });
    s.querySelectorAll('[data-role="compte-erreurs"]').forEach(function (z) { z.textContent = String(errs.length); });
    eds.forEach(function (ed) {
      if (!ed.id) return;
      s.querySelectorAll('[data-onglet-de="' + ed.id + '"]').forEach(function (o) { o.classList.toggle('modifie', modifie(ed)); });
    });
    s.querySelectorAll('[data-role="si-modifie"]').forEach(function (z) { z.hidden = !mods.length; });
  }

  function enConflit(s) { return Array.prototype.some.call(s.querySelectorAll('[data-avant]'), function (z) { return !z.hidden; }); }
  function enregistrer(s, forcer) {
    if (enConflit(s)) { toast('Conflit à régler d\'abord', 'Choisissez : réunir les deux versions, reprendre celle de Hugo ou écraser avec la vôtre.', 'alerte'); return; }
    var eds = editeurs(s);
    if (!eds.length) { toast('Lecture seule', 'Rien à enregistrer ici.', 'cadenas'); return; }
    var mods = eds.filter(modifie);
    if (!mods.length) { toast('Aucune modification', 'Le fichier est déjà à jour sur LaTour.', 'info'); return; }
    if (mods.some(function (ed) { return ed._erreur; }) && !forcer) {
      var c = s.querySelector('[data-role="confirmer"]');
      if (c) { c.hidden = false; var b = c.querySelector('[data-choix="corriger"]'); if (b) b.focus(); }
      else toast('Enregistrement bloqué', 'Le JSON n\'est pas valide : corrigez l\'erreur signalée.', 'alerte');
      return;
    }
    mods.forEach(function (ed) { ed._original = ed._texte; rendre(ed); });
    var h = heure();
    s.querySelectorAll('[data-role="pastille"]').forEach(function (p) { p.dataset.enregistre = h; });
    majScene(s);
    var c2 = s.querySelector('[data-role="confirmer"]'); if (c2) c2.hidden = true;
    toast(mods.length > 1 ? mods.length + ' fichiers enregistrés' : mods[0]._nom + ' enregistré', 'La version précédente reste 30 jours dans l\'historique.', 'coche', 'Voir l\'historique');
  }
  function jeter(s) {
    var eds = editeurs(s).filter(modifie), avant = eds.map(function (ed) { return ed._texte; });
    eds.forEach(function (ed) { ed._texte = ed._original; var ta = ed.querySelector('.ed-saisie'); if (ta) ta.value = ed._texte; rendre(ed); });
    majScene(s);
    toast('Modifications abandonnées', eds.length ? eds[0]._nom + ' est revenu à la version enregistrée.' : '', 'annuler', 'Rétablir', function () {
      eds.forEach(function (ed, i) { ed._texte = avant[i]; var ta = ed.querySelector('.ed-saisie'); if (ta) ta.value = ed._texte; rendre(ed); });
      majScene(s);
    });
  }
  function changerMode(z, mode) {
    if (z.hasAttribute('data-verrou') && mode === 'modifier') {
      toast('Modification impossible', z.dataset.verrou, 'cadenas');
      return;
    }
    z.dataset.mode = mode;
    z.querySelectorAll('[data-mode-vers]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.modeVers === mode)); });
    if (mode === 'modifier') z.querySelectorAll('[data-bascule-zone]').forEach(function (bz) { montrerVue(bz, 'source'); });
    z.querySelectorAll('.ed').forEach(function (ed) { ed._curseur = ed._curseur || { l: 1, c: 1 }; rendre(ed); });
    var s = scene(z);
    majScene(s);
    if (mode === 'modifier') { var ed = editeurs(s)[0]; if (ed) focaliser(ed); }
  }
  function montrerVue(bz, vue) {
    bz.dataset.vue = vue;
    bz.querySelectorAll('[data-vue]').forEach(function (b) { if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(b.dataset.vue === vue)); });
    bz.querySelectorAll('.ong[data-vue]').forEach(function (o) { o.classList.toggle('actif', o.dataset.vue === vue); o.setAttribute('aria-selected', String(o.dataset.vue === vue)); });
    bz.querySelectorAll('[data-panneau]').forEach(function (p) { p.hidden = p.dataset.panneau.split(' ').indexOf(vue) < 0; });
    bz.querySelectorAll('.ed').forEach(function (ed) { if (!ed.closest('[hidden]')) rendre(ed); });
    var vz = Array.prototype.filter.call(bz.querySelectorAll('.ed'), function (e) { var pp = e.closest('[data-panneau]'); return !e.hidden && pp && !pp.hidden; })[0];
    if (vz) bz.querySelectorAll('[data-role="langage-vue"]').forEach(function (l) { l.textContent = ({ yaml: 'YAML', json: 'JSON', markdown: 'Markdown', env: 'Variables', log: 'Journal', xml: 'XML' })[vz._langage] || 'Texte'; });
  }
  function echap(s) {
    var couche = s.querySelector('[data-role="dlg-fermer"]:not([hidden]), [data-role="confirmer"]:not([hidden]), [data-role="barre-fermer"]:not([hidden])');
    if (couche) { couche.hidden = true; var ed = editeurs(s)[0]; if (ed) focaliser(ed); return true; }
    var eds = editeurs(s);
    if (eds.some(modifie)) { demanderFermeture(s); return true; }
    var z = s.querySelector('[data-mode]');
    if (z && z.dataset.mode === 'modifier') { changerMode(z, 'consulter'); toast('Retour en consultation', 'Aucune modification en cours.', 'oeil'); return true; }
    return false;
  }
  // Demande de confirmation : dialogue (pistes 1 et 3) ou barre dans le panneau (piste 2).
  function demanderFermeture(s, sansFocus) {
    var d = s.querySelector('[data-role="dlg-fermer"], [data-role="barre-fermer"]');
    var eds = editeurs(s).filter(modifie);
    var ed = eds[0];
    var nom = ed ? ed._nom : 'ce fichier', n = ed ? ed._compte : 0;
    var lignes = n + (n > 1 ? ' lignes modifiées' : ' ligne modifiée');
    if (!d) {
      var hote = document.body.dataset.fermeture === 'barre' ? s.querySelector('.pe-corps') : s.querySelector('.cadre');
      if (!hote) { toast('Modifications non enregistrées', 'Enregistrez (Ctrl+S) ou abandonnez-les avant de fermer.', 'alerte'); return; }
      var id = 'dlg-' + Math.random().toString(36).slice(2, 8);
      if (document.body.dataset.fermeture === 'barre') {
        hote.insertAdjacentHTML('beforeend', '<div class="barre-fermer" data-role="barre-fermer" role="alertdialog" aria-labelledby="' + id + '">' +
          '<b id="' + id + '">' + ico('alerte') + 'Fermer sans enregistrer ?</b><p><span data-role="f-texte"></span> En changeant de fichier, elles seraient gardées en brouillon ; en fermant le panneau, non.</p>' +
          '<div class="actions"><button type="button" class="btn btn-s btn-accent" data-choix="enregistrer">Enregistrer</button><button type="button" class="btn btn-s btn-danger" data-choix="jeter">Ne pas enregistrer</button><button type="button" class="btn btn-s btn-fantome" data-choix="annuler">Continuer</button></div></div>');
      } else {
        hote.insertAdjacentHTML('beforeend', '<div class="couche" data-role="dlg-fermer"><div class="carte-dlg" role="alertdialog" aria-modal="true" aria-labelledby="' + id + '">' +
          '<div class="dlg-tete"><span class="dlg-ico">' + ico('alerte') + '</span><h2 id="' + id + '">Enregistrer les modifications ?</h2></div>' +
          '<div class="dlg-corps"><p data-role="f-texte"></p></div>' +
          '<div class="dlg-pied"><button type="button" class="btn btn-fantome gauche" data-choix="annuler">Continuer à modifier</button><button type="button" class="btn btn-danger" data-choix="jeter">Ne pas enregistrer</button><button type="button" class="btn btn-accent" data-choix="enregistrer">Enregistrer<kbd>Entrée</kbd></button></div></div></div>');
      }
      d = s.querySelector('[data-role="dlg-fermer"], [data-role="barre-fermer"]');
    }
    var t = d.querySelector('[data-role="f-texte"]');
    if (t) t.innerHTML = d.dataset.role === 'barre-fermer'
      ? '<b>' + esc(nom) + '</b> : ' + lignes + '.'
      : 'Vous avez modifié <b>' + esc(nom) + '</b> (' + lignes + '). Si vous fermez sans enregistrer, ces modifications sont perdues.';
    d.hidden = false;
    var b = d.querySelector('[data-choix="enregistrer"]');
    if (b && !sansFocus) b.focus();
  }

  /* ---------------------------------------------------------------------------
     Toasts
     --------------------------------------------------------------------------- */
  var zoneToasts = document.createElement('div');
  zoneToasts.className = 'toasts mq-toasts';
  zoneToasts.setAttribute('aria-live', 'polite');
  document.body.appendChild(zoneToasts);
  function toast(titre, sous, icone, action, faire) {
    var t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = ico(icone || 'coche') + '<div class="toast-texte">' + esc(titre) + (sous ? '<small>' + esc(sous) + '</small>' : '') + '</div>' + (action ? '<button class="btn btn-s" type="button">' + esc(action) + '</button>' : '');
    zoneToasts.appendChild(t);
    var partir = function () { t.classList.add('sort'); setTimeout(function () { t.remove(); }, 250); };
    var minuteur = setTimeout(partir, 4200);
    if (action) t.querySelector('button').addEventListener('click', function () { clearTimeout(minuteur); if (faire) faire(); partir(); });
  }

  /* ---------------------------------------------------------------------------
     Thème (partagé avec maquettes/index.html : localStorage « refile-theme »)
     --------------------------------------------------------------------------- */
  var racine = document.documentElement;
  function lireTheme() {
    try { var t = localStorage.getItem('refile-theme'); if (t === 'clair' || t === 'sombre') return t; } catch (e) { /* stockage indisponible */ }
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair';
  }
  function appliquerTheme(t) {
    racine.dataset.theme = t;
    document.querySelectorAll('[data-action="theme"]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(t === 'sombre'));
      var s = b.querySelector('.theme-texte');
      if (s) s.textContent = t === 'sombre' ? 'Thème clair' : 'Thème sombre';
    });
  }
  appliquerTheme(lireTheme());
  addEventListener('storage', function (e) { if (e.key === 'refile-theme') appliquerTheme(lireTheme()); });

  /* ---------------------------------------------------------------------------
     Montage
     --------------------------------------------------------------------------- */
  document.querySelectorAll('[data-gabarit]').forEach(function (el) { el.outerHTML = G[el.dataset.gabarit](el.dataset); });
  document.querySelectorAll('.ed').forEach(rendre);
  document.querySelectorAll('.diff').forEach(rendreDiff);
  document.querySelectorAll('[data-md]').forEach(function (el) { el.innerHTML = mdVersHtml(F[el.dataset.md].texte); });
  document.querySelectorAll('[data-md-de]').forEach(function (el) { var ed = document.getElementById(el.dataset.mdDe); if (ed) el.innerHTML = mdVersHtml(ed._texte); });
  document.querySelectorAll('[data-plan]').forEach(rendrePlan);
  document.querySelectorAll('[data-bascule-zone]').forEach(function (bz) { montrerVue(bz, bz.dataset.vue); });
  document.querySelectorAll('.etat').forEach(majScene);

  // Sélecteur d'états (hors design)
  var nav = document.querySelector('.mq-etats');
  var sections = Array.prototype.slice.call(document.querySelectorAll('section.etat'));
  if (nav && sections.length) {
    nav.innerHTML = sections.map(function (s, i) {
      return '<button type="button" role="tab" data-aller="' + s.dataset.etat + '" aria-selected="false"><i>' + (i + 1) + '</i>' + s.dataset.titre + '</button>';
    }).join('');
  }
  function montrerEtat(id, pousser) {
    var cible = sections.filter(function (s) { return s.dataset.etat === id; })[0] || sections[0];
    if (!cible) return;
    sections.forEach(function (s) { s.hidden = s !== cible; });
    document.querySelectorAll('[data-aller]').forEach(function (b) {
      var on = b.dataset.aller === cible.dataset.etat;
      b.setAttribute('aria-selected', String(on));
      if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    if (pousser) history.replaceState(null, '', '?etat=' + cible.dataset.etat);
    cible.querySelectorAll('.ed').forEach(function (ed) { if (!ed.closest('[hidden]')) rendre(ed); });
    majScene(cible);
    var f = cible.querySelector('.ed[data-focus]');
    if (f && editable(f)) setTimeout(function () { focaliser(f); }, 60);
    if (cible.hasAttribute('data-demander-fermeture')) demanderFermeture(cible, true);
  }
  if (sections.length) montrerEtat(new URLSearchParams(location.search).get('etat'), false);

  /* ---------------------------------------------------------------------------
     Interactions
     --------------------------------------------------------------------------- */
  document.addEventListener('click', function (e) {
    var t = e.target, b;
    if ((b = t.closest('[data-aller]'))) { montrerEtat(b.dataset.aller, true); return; }
    if ((b = t.closest('[data-action="theme"]'))) {
      var nt = racine.dataset.theme === 'sombre' ? 'clair' : 'sombre';
      var faire = function () { appliquerTheme(nt); try { localStorage.setItem('refile-theme', nt); } catch (err) { /* rien */ } };
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(faire); else faire();
      return;
    }
    if (t.closest('a[data-faux]')) { e.preventDefault(); toast('Lien ouvert dans un nouvel onglet', t.closest('a').getAttribute('href'), 'lien'); return; }
    var s = scene(t);
    if ((b = t.closest('[data-mode-vers]'))) { var z = b.closest('[data-mode]'); if (z) changerMode(z, b.dataset.modeVers); return; }
    if ((b = t.closest('[data-disposition-vers]'))) {
      var sp = document.getElementById(b.closest('[data-split]').dataset.split);
      sp.dataset.disposition = b.dataset.dispositionVers;
      b.parentNode.querySelectorAll('[data-disposition-vers]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      sp.querySelectorAll('.ed').forEach(rendre);
      return;
    }
    if ((b = t.closest('.ong .x'))) {
      var og = b.closest('.ong');
      if (og.classList.contains('modifie')) { montrerVue(og.closest('[data-bascule-zone]'), og.dataset.vue); demanderFermeture(s); }
      else toast('Onglet fermé', og.querySelector('span').textContent + ' (maquette : l\'onglet reste là).', 'croix');
      return;
    }
    if ((b = t.closest('[data-bascule] [data-vue]'))) { montrerVue(b.closest('[data-bascule-zone]'), b.dataset.vue); majScene(s); return; }
    if ((b = t.closest('[data-role="enregistrer"]'))) { enregistrer(s); return; }
    if ((b = t.closest('[data-role="forcer"]'))) { enregistrer(s, true); return; }
    if ((b = t.closest('[data-role="abandonner"]'))) { if (editeurs(s).some(modifie)) jeter(s); else toast('Aucune modification', '', 'info'); return; }
    if ((b = t.closest('[data-role="fermer"]'))) {
      if (editeurs(s).some(modifie)) demanderFermeture(s);
      else toast('Aperçu fermé', 'Retour à la liste (maquette : rien ne se ferme).', 'croix');
      return;
    }
    if ((b = t.closest('[data-choix]'))) {
      var couche = b.closest('[data-role]');
      var choix = b.dataset.choix;
      if (choix === 'enregistrer') { enregistrer(s); if (couche) couche.hidden = true; var z2 = s.querySelector('[data-mode]'); if (z2 && !editeurs(s).some(modifie)) changerMode(z2, 'consulter'); }
      else if (choix === 'jeter') { if (couche) couche.hidden = true; jeter(s); var z3 = s.querySelector('[data-mode]'); if (z3) changerMode(z3, 'consulter'); }
      else if (choix === 'annuler' || choix === 'corriger') { if (couche) couche.hidden = true; var ed = editeurs(s)[0]; if (ed) focaliser(ed, ed._erreur ? { l: ed._erreur.l, c: ed._erreur.a + 1 } : null); }
      else if (choix === 'forcer') { if (couche) couche.hidden = true; enregistrer(s, true); }
      return;
    }
    if ((b = t.closest('[data-role="correctif"]'))) {
      editeurs(s).forEach(function (ed) {
        if (!ed._erreur || !ed._erreur.virgule) return;
        var L = ed._texte.split('\n');
        L[ed._erreur.l - 1] = L[ed._erreur.l - 1].replace(/\s*$/, ',');
        var l = ed._erreur.l;
        ed._texte = L.join('\n');
        var ta = ed.querySelector('.ed-saisie'); if (ta) ta.value = ed._texte;
        rendre(ed);
        focaliser(ed, { l: l, c: L[l - 1].length + 1 });
      });
      majScene(s);
      var c = s.querySelector('[data-role="confirmer"]'); if (c) c.hidden = true;
      toast('Virgule ajoutée', 'Le JSON est de nouveau valide : vous pouvez enregistrer.', 'coche');
      return;
    }
    if ((b = t.closest('[data-role="aller-erreur"]'))) { var e1 = editeurs(s).filter(function (ed) { return ed._erreur; })[0]; if (e1) focaliser(e1, { l: e1._erreur.l, c: e1._erreur.a + 1 }); return; }
    if ((b = t.closest('[data-role="replier-tout"], [data-role="deplier-tout"]'))) {
      var tout = b.dataset.role === 'replier-tout';
      s.querySelectorAll('.ed').forEach(function (ed) {
        if (ed._langage !== 'json') return;
        var bl = blocsJson(ed._texte);
        ed._replis = {};
        if (tout) Object.keys(bl).forEach(function (n) { if (+n > 1) ed._replis[n] = true; });
        rendre(ed);
      });
      return;
    }
    if ((b = t.closest('[data-deplier]'))) { var tpl = b.nextElementSibling; b.insertAdjacentHTML('afterend', tpl.innerHTML); tpl.remove(); b.remove(); return; }
    if ((b = t.closest('[data-conflit]'))) {
      var quoi = b.dataset.conflit;
      var msg = {
        reunir: ['Versions réunies', 'Les changements de Hugo et les vôtres sont dans le fichier. Relisez puis enregistrez (Ctrl+S).'],
        disque: ['Version de Hugo reprise', 'Vos modifications sont gardées en brouillon pendant 7 jours.'],
        mienne: ['Votre version remplace celle de Hugo', 'La sienne reste dans l\'historique du fichier.']
      }[quoi];
      s.dataset.resolu = quoi;
      s.querySelectorAll('[data-apres]').forEach(function (z) { z.hidden = z.dataset.apres.split(' ').indexOf(quoi) < 0; });
      s.querySelectorAll('[data-avant]').forEach(function (z) { z.hidden = true; });
      s.querySelectorAll('[data-apres]:not([hidden]) .ed').forEach(rendre);
      majScene(s);
      toast(msg[0], msg[1], quoi === 'mienne' ? 'alerte' : 'fusion');
      return;
    }
    if ((b = t.closest('[data-pris]'))) { b.classList.toggle('pris'); b.closest('.cl').classList.toggle('garde'); return; }
    if ((b = t.closest('[data-aller-ligne]'))) {
      var n = +b.dataset.allerLigne;
      b.parentNode.querySelectorAll('.plan-el').forEach(function (x) { x.classList.toggle('actif', x === b); });
      s.querySelectorAll('.ed:not([hidden])').forEach(function (ed) {
        var r = ed.querySelector('.ed-l[data-n="' + n + '"]');
        if (!r) return;
        var df = ed.querySelector('.ed-defile');
        df.scrollTo({ top: r.offsetTop - 40, behavior: 'smooth' });
        r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash');
      });
      s.querySelectorAll('[data-md], [data-md-de]').forEach(function (m) { var h = m.querySelector('[data-ligne="' + n + '"]'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      return;
    }
    if ((b = t.closest('[data-variante]'))) {
      var sec = b.closest('.etat');
      sec.querySelectorAll('[data-variante]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      sec.querySelectorAll('[data-variante-de]').forEach(function (x) { x.hidden = x.dataset.varianteDe !== b.dataset.variante; });
      sec.querySelectorAll('[data-variante-de="' + b.dataset.variante + '"] .ed').forEach(rendre);
      return;
    }
    if ((b = t.closest('[data-role="suivre"]'))) {
      var on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on));
      var eds = s.querySelectorAll('.ed[data-fichier="log"]');
      clearInterval(s._suivi);
      if (on) {
        var ajouter = function () {
          eds.forEach(function (ed) {
            ed._texte += '\n' + ligneJournal();
            ed._original = ed._texte;
            var L = ed._texte.split('\n');
            if (L.length > 60) { ed._texte = L.slice(-60).join('\n'); ed._original = ed._texte; ed.dataset.debut = String((+ed.dataset.debut || 1) + (L.length - 60)); }
            rendre(ed);
            var df = ed.querySelector('.ed-defile'); df.scrollTop = df.scrollHeight;
            var r = ed.querySelector('.ed-l:last-child'); if (r) r.classList.add('flash');
          });
        };
        ajouter();
        s._suivi = setInterval(ajouter, 1800);
      }
      return;
    }
    if ((b = t.closest('[data-role="fin"], [data-role="debut"]'))) {
      var fin = b.dataset.role === 'fin';
      b.parentNode.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      s.querySelectorAll('.ed[data-fichier="log"]').forEach(function (ed) { var df = ed.querySelector('.ed-defile'); df.scrollTop = fin ? df.scrollHeight : 0; });
      if (!fin) toast('Début du fichier', 'Maquette : on affiche les 2 000 premières lignes à la place des dernières.', 'info');
      return;
    }
    if ((b = t.closest('[data-role="elargir"]'))) {
      var app = b.closest('.app-m');
      var large = !app.classList.contains('large');
      app.classList.toggle('large', large);
      app.style.removeProperty('--lp');
      b.setAttribute('aria-pressed', String(large));
      return;
    }
    if ((b = t.closest('[data-toast]'))) { var p = b.dataset.toast.split('|'); toast(p[0], p[1] || '', p[2] || 'info'); return; }
  });

  document.addEventListener('keydown', function (e) {
    var s = sections.filter(function (x) { return !x.hidden; })[0];
    if (!s) return;
    var saisie = e.target.closest && e.target.closest('input, textarea, [contenteditable]');
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); enregistrer(s); return; }
    if (e.key === 'Escape') { if (echap(s)) e.preventDefault(); return; }
    if (!saisie && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'e') {
      var z = s.querySelector('[data-mode]');
      if (z && z.dataset.mode === 'consulter') { e.preventDefault(); changerMode(z, 'modifier'); }
      return;
    }
    if (!saisie && e.target.closest && e.target.closest('.mq-etats') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      var i = sections.indexOf(s) + (e.key === 'ArrowRight' ? 1 : -1);
      if (sections[i]) { montrerEtat(sections[i].dataset.etat, true); document.querySelector('[data-aller="' + sections[i].dataset.etat + '"]').focus(); }
    }
  });

  // Poignée du panneau (piste 2) : glisser pour élargir.
  document.querySelectorAll('.poignee-p').forEach(function (p) {
    p.addEventListener('pointerdown', function (e) {
      var cadre = p.closest('.app-m');
      var depart = e.clientX, largeur = cadre.querySelector('.panneau-ed').getBoundingClientRect().width;
      p.setPointerCapture(e.pointerId);
      cadre.classList.add('glisse');
      function bouger(ev) { cadre.style.setProperty('--lp', Math.min(Math.max(largeur - (ev.clientX - depart), 380), cadre.clientWidth - 420) + 'px'); }
      function lacher() { p.removeEventListener('pointermove', bouger); p.removeEventListener('pointerup', lacher); cadre.classList.remove('glisse'); }
      p.addEventListener('pointermove', bouger);
      p.addEventListener('pointerup', lacher);
    });
  });

  window.EDITION = { F: F, rendre: rendre, toast: toast };
})();
