/* =============================================================================
   Re:File · « Le Comptoir » : logique de la maquette (vanilla, sans dépendance)
   ============================================================================= */
(function () {
  'use strict';

  var R = window.REFILE, F = R.fmt;
  var Ko = 1024, Mo = Ko * 1024, Go = Mo * 1024;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var params = new URLSearchParams(location.search);
  var mqReduit = matchMedia('(prefers-reduced-motion: reduce)');
  var mqMobile = matchMedia('(max-width: 600px)');
  function reduit() { return mqReduit.matches; }
  function mobile() { return mqMobile.matches; }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ico(nom, cls) { return '<svg class="ico ' + (cls || '') + '" aria-hidden="true"><use href="#i-' + nom + '"/></svg>'; }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function pluriel(n, mot, motPl) { return n + ' ' + (n > 1 ? (motPl || mot + 's') : mot); }
  function annoncer(t) { var a = $('#annonce'); a.textContent = ''; setTimeout(function () { a.textContent = t; }, 30); }

  /* ---------------------------------------------------------------------------
     État
     --------------------------------------------------------------------------- */
  var etat = {
    ecran: 'explorateur',
    theme: 'clair',
    chemin: '/atelier/Brasserie Lumen',
    vue: 'liste',
    tri: { cle: 'nom', sens: 1 },
    recherche: '',
    selection: new Set(),
    ancre: null,
    focus: null,
    comptoir: [],
    historique: [],
    elements: [],
    modeSelection: false
  };
  var idSeq = 1;

  /* ---------------------------------------------------------------------------
     Thème
     --------------------------------------------------------------------------- */
  function themeInitial() {
    var p = params.get('theme');
    if (p === 'clair' || p === 'sombre') return p;
    try { var s = localStorage.getItem('refile-theme'); if (s === 'clair' || s === 'sombre') return s; } catch (e) { /* stockage indisponible */ }
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair';
  }
  function appliquerTheme(t) {
    etat.theme = t;
    document.documentElement.dataset.theme = t;
    var meta = $('meta[name="theme-color"]'); if (meta) meta.content = t === 'sombre' ? '#141716' : '#F6F2EA';
    $$('.btn-theme').forEach(function (b) {
      b.setAttribute('aria-pressed', t === 'sombre' ? 'true' : 'false');
      b.setAttribute('aria-label', t === 'sombre' ? 'Passer en thème clair' : 'Passer en thème sombre');
    });
  }
  function basculerTheme() {
    var t = etat.theme === 'clair' ? 'sombre' : 'clair';
    try { localStorage.setItem('refile-theme', t); } catch (e) { /* stockage indisponible */ }
    if (document.startViewTransition && !reduit()) document.startViewTransition(function () { appliquerTheme(t); });
    else appliquerTheme(t);
  }
  window.addEventListener('storage', function (e) {
    if (e.key === 'refile-theme' && (e.newValue === 'clair' || e.newValue === 'sombre')) appliquerTheme(e.newValue);
  });

  /* ---------------------------------------------------------------------------
     Arbre : outils et modifications en mémoire
     --------------------------------------------------------------------------- */
  var RACINES = {}; R.racines.forEach(function (r) { RACINES[r.id] = r; });
  function racineDe(chemin) { return RACINES[(chemin || '').split('/')[1]]; }
  function lectureSeule(chemin) { var r = racineDe(chemin); return !!r && r.mode === 'ro'; }
  function estRacine(n) { return n.chemin.split('/').length === 2; }
  function nomAffiche(n) { if (n === R.arbre) return 'LaTour'; if (estRacine(n) && RACINES[n.nom]) return RACINES[n.nom].nom; return n.nom; }
  function nomCheminAffiche(chemin) {
    if (!chemin || chemin === '/') return 'LaTour';
    var parts = chemin.split('/').filter(Boolean);
    if (RACINES[parts[0]]) parts[0] = RACINES[parts[0]].nom;
    return parts.join(' / ');
  }
  function parentChemin(c) { var i = c.lastIndexOf('/'); return i <= 0 ? '/' : c.slice(0, i); }
  function parentDe(n) { return R.trouver(parentChemin(n.chemin)); }
  function cheminDans(p, nom) { return (p.chemin === '/' ? '' : p.chemin) + '/' + nom; }
  function reindexer(n, chemin) { n.chemin = chemin; if (n.enfants) n.enfants.forEach(function (e) { reindexer(e, cheminDans(n, e.nom)); }); }
  function recalculer(n) {
    n = n || R.arbre;
    if (n.type === 'fichier') return n.taille;
    var t = 0; n.enfants.forEach(function (e) { t += recalculer(e); });
    n.taille = t; n.nbElements = n.enfants.length; return t;
  }
  function dans(a, b) { return a === b || a.chemin.indexOf(b.chemin + '/') === 0; }
  function nomLibre(parent, nom, ignorer) {
    var pris = function (x) { return parent.enfants.some(function (e) { return e !== ignorer && e.nom === x; }); };
    if (!pris(nom)) return nom;
    var i = nom.lastIndexOf('.'), base = i > 0 ? nom.slice(0, i) : nom, ext = i > 0 ? nom.slice(i) : '';
    for (var k = 2; k < 999; k++) { var c = base + ' (' + k + ')' + ext; if (!pris(c)) return c; }
    return nom + ' ' + Date.now();
  }
  function cloner(n) { var c = {}; for (var k in n) c[k] = n[k]; if (n.enfants) c.enfants = n.enfants.map(cloner); return c; }
  function retirer(n) { var p = parentDe(n); var i = p.enfants.indexOf(n); if (i >= 0) p.enfants.splice(i, 1); return { p: p, i: i }; }
  function libelleNb(noeuds) {
    if (noeuds.length === 1) return '« ' + nomAffiche(noeuds[0]) + ' »';
    return pluriel(noeuds.length, 'élément');
  }

  /* ---------------------------------------------------------------------------
     Vignettes procédurales
     --------------------------------------------------------------------------- */
  function teinteDe(n) {
    if (n.teinte != null) return n.teinte;
    if (n.type === 'dossier') {
      var r = racineDe(n.chemin);
      var base = { documents: 32, photos: 200, medias: 280, atelier: 150 };
      return r ? (base[r.id] + (hash(n.nom) % 30) - 15 + 360) % 360 : 32;
    }
    return hash(n.nom) % 360;
  }
  function stylePhoto(n) {
    var h = teinteDe(n), r = hash(n.nom || 'x');
    var sx = 18 + r % 64, sy = 18 + (r >> 7) % 26, hor = 50 + (r >> 13) % 20, px = 20 + (r >> 9) % 60;
    var ciel1 = 'hsl(' + h + ' 62% 80%)', ciel2 = 'hsl(' + ((h + 24) % 360) + ' 58% 66%)';
    var sol1 = 'hsl(' + ((h + 40) % 360) + ' 30% 42%)', sol2 = 'hsl(' + ((h + 10) % 360) + ' 32% 24%)';
    var soleil = 'radial-gradient(circle at ' + sx + '% ' + sy + '%, hsl(' + ((h + 50) % 360) + ' 100% 94% / .95) 0, hsl(' + ((h + 50) % 360) + ' 100% 90% / .0) 22%)';
    var sujet = 'radial-gradient(ellipse 18% 26% at ' + px + '% ' + (hor + 8) + '%, hsl(' + ((h + 200) % 360) + ' 30% 20% / .55), transparent 70%)';
    var brume = 'linear-gradient(180deg, transparent ' + (hor - 6) + '%, hsl(' + h + ' 40% 90% / .45) ' + hor + '%, transparent ' + (hor + 5) + '%)';
    return 'background:' + soleil + ',' + sujet + ',' + brume + ',linear-gradient(180deg,' + ciel1 + ' 0%,' + ciel2 + ' ' + hor + '%,' + sol1 + ' ' + (hor + .5) + '%,' + sol2 + ' 100%)';
  }
  function ondeSVG(nom, nb, cls) {
    var r = hash(nom), barres = '';
    nb = nb || 18;
    for (var i = 0; i < nb; i++) {
      r = (r * 1103515245 + 12345) >>> 0;
      var v = .25 + ((r >> 8) % 100) / 100 * .75 * (0.6 + 0.4 * Math.sin(i / nb * Math.PI));
      var hgt = Math.max(2, v * 20);
      barres += '<rect x="' + (i * 100 / nb + .6) + '" y="' + (10 - hgt / 2) + '" width="' + (100 / nb - 1.6) + '" height="' + hgt + '" rx="1"/>';
    }
    return '<svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true" class="' + (cls || '') + '"><g fill="currentColor">' + barres + '</g></svg>';
  }
  var ICO_CAT = { image: 'image', video: 'video', audio: 'audio', pdf: 'pdf', texte: 'texte', code: 'code', markdown: 'texte', archive: 'archive', document: 'document', tableur: 'tableur', presentation: 'presentation', autre: 'fichier' };
  var TEINTE_CAT = { texte: 40, code: 262, markdown: 30, archive: 45, document: 215, tableur: 140, presentation: 18, autre: 30 };
  function vignette(n, extraCls) {
    extraCls = extraCls || '';
    if (n.type === 'dossier') return '<span class="vg vg-dossier ' + extraCls + '" style="--h:' + teinteDe(n) + '">' + ico('dossier') + '</span>';
    var c = R.categorie(n.nom), ext = R.extension(n.nom);
    if (c === 'image') return '<span class="vg vg-photo ' + extraCls + '" style="' + stylePhoto(n) + '"></span>';
    if (c === 'video') return '<span class="vg vg-video ' + extraCls + '" style="--h:' + teinteDe(n) + '">' + ico('lecture', 'plein') + '</span>';
    if (c === 'audio') return '<span class="vg vg-audio ' + extraCls + '" style="--h:' + teinteDe(n) + '">' + ondeSVG(n.nom, 9) + '</span>';
    if (c === 'pdf') return '<span class="vg vg-pdf ' + extraCls + '"><b></b><span class="vg-ext">PDF</span></span>';
    return '<span class="vg ' + extraCls + '" style="--h:' + (TEINTE_CAT[c] || 30) + '">' + ico(ICO_CAT[c] || 'fichier') + (ext && ext.length <= 4 ? '<span class="vg-ext">' + esc(ext.toUpperCase()) + '</span>' : '') + '</span>';
  }
  function vignetteLocale(f) { return vignette({ type: 'fichier', nom: f.nom, teinte: hash(f.nom) % 360 }); }

  /* ---------------------------------------------------------------------------
     Personnes : contacts et groupes fréquents
     --------------------------------------------------------------------------- */
  var PERSONNES = [];
  ['u3', 'u2', 'u6', 'u4', 'u5'].forEach(function (id) {
    var u = R.utilisateur(id);
    PERSONNES.push({ id: id, type: 'utilisateur', nom: u.nom, court: u.nom.split(' ')[0], initiales: u.initiales, h: u.couleur, compte: true });
  });
  R.groupes.filter(function (g) { return g.id !== 'g1'; }).forEach(function (g) {
    PERSONNES.push({ id: g.id, type: 'groupe', nom: 'Groupe ' + g.nom, court: g.nom, initiales: g.nom.split(' ').map(function (m) { return m[0]; }).join('').slice(0, 2).toUpperCase(), h: g.couleur, compte: true, membres: g.membres.length });
  });
  PERSONNES.push({ id: 'x1', type: 'externe', nom: 'Inès Martin', court: 'Inès', email: 'ines.martin@exemple.fr', initiales: 'IM', h: 300, compte: false });
  PERSONNES.push({ id: 'x2', type: 'externe', nom: 'Régie Lumen', court: 'Régie Lumen', email: 'regie@brasserie-lumen.fr', initiales: 'RL', h: 45, compte: false });
  function personne(id) { return PERSONNES.find(function (p) { return p.id === id; }); }
  function avatarPersonne(p, cls) {
    var c = 'avatar ' + (cls || '') + (p.type === 'groupe' ? ' groupe' : '') + (p.type === 'externe' ? ' externe' : '');
    return '<span class="' + c + '" style="--h:' + p.h + '" aria-hidden="true">' + (p.type === 'groupe' ? ico('groupe', 'ico-s') : esc(p.initiales)) + '</span>';
  }
  function avatarUtilisateur(u, cls) { return '<span class="avatar ' + (cls || '') + '" style="--h:' + u.couleur + '" aria-hidden="true">' + esc(u.initiales) + '</span>'; }

  /* ---------------------------------------------------------------------------
     Toasts (avec « Annuler » réellement fonctionnel)
     --------------------------------------------------------------------------- */
  function toast(texte, opts) {
    opts = opts || {};
    var zone = $('#toasts');
    var el = document.createElement('div');
    el.className = 'toast'; el.setAttribute('role', 'status');
    var duree = opts.duree || (opts.annuler ? 8000 : 4200);
    el.innerHTML = ico(opts.icone || 'coche') + '<div class="toast-texte">' + texte + (opts.sous ? '<small>' + opts.sous + '</small>' : '') + (opts.progres ? '<div class="toast-progres"><i></i></div>' : '') + '</div>' +
      (opts.annuler ? '<span class="toast-delai" aria-hidden="true">' + Math.round(duree / 1000) + ' s</span><button class="btn btn-s" type="button">Annuler</button><div class="toast-barre" style="animation-duration:' + duree + 'ms"></div>' : '') +
      (opts.action ? '<button class="btn btn-s" type="button">' + opts.action.texte + '</button>' : '');
    while (zone.children.length >= 3) zone.firstElementChild.remove();
    zone.appendChild(el);
    var fini = false, restant = Math.round(duree / 1000), minuteur = null;
    function fermer() {
      if (fini) return; fini = true; clearTimeout(minuteur);
      el.classList.add('sort');
      setTimeout(function () { el.remove(); }, reduit() ? 10 : 260);
    }
    function tic() {
      restant--;
      var d = el.querySelector('.toast-delai'); if (d) d.textContent = Math.max(0, restant) + ' s';
      if (restant <= 0) fermer(); else minuteur = setTimeout(tic, 1000);
    }
    if (opts.annuler) {
      minuteur = setTimeout(tic, 1000);
      el.querySelector('button').addEventListener('click', function () {
        if (fini) return;
        opts.annuler();
        fermer();
        toast('Action annulée', { icone: 'regenerer', duree: 2500 });
      });
    } else if (!opts.persistant) {
      minuteur = setTimeout(fermer, duree);
    }
    if (opts.action) el.querySelector('button').addEventListener('click', function () { opts.action.faire(); fermer(); });
    return { el: el, fermer: fermer, progres: function (p) { var i = el.querySelector('.toast-progres i'); if (i) i.style.transform = 'scaleX(' + p + ')'; }, texte: function (t) { el.querySelector('.toast-texte').firstChild.textContent = t; } };
  }

  /* ---------------------------------------------------------------------------
     Dialogues natifs : piège du focus, retour du focus à l'origine
     --------------------------------------------------------------------------- */
  function ouvrirDialogue(dlg, origine) {
    dlg._origine = origine || document.activeElement;
    dlg.classList.remove('ferme');
    if (!dlg.open) dlg.showModal();
  }
  function fermerDialogue(dlg) {
    if (!dlg.open || dlg.classList.contains('ferme')) return;
    var fin = function () {
      dlg.classList.remove('ferme');
      if (dlg.open) dlg.close();
    };
    if (reduit()) fin();
    else { dlg.classList.add('ferme'); setTimeout(fin, dlg.id === 'depliant' ? 280 : 190); }
  }
  $$('dialog').forEach(function (dlg) {
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); fermerDialogue(dlg); });
    dlg.addEventListener('close', function () {
      dlg.style.animation = '';
      if (dlg._surFermeture) { var f = dlg._surFermeture; dlg._surFermeture = null; f(); }
      var o = dlg._origine; dlg._origine = null;
      if (o && document.contains(o) && o.focus) o.focus();
    });
    dlg.addEventListener('mousedown', function (e) { if (e.target === dlg && dlg.id !== 'depliant') fermerDialogue(dlg); });
  });
  function dansChamp(e) { var t = e.target; return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); }
  function dialogueOuvert() { return $$('dialog').some(function (d) { return d.open; }); }

  /* ---------------------------------------------------------------------------
     Vol en arc (transform uniquement) : d'un élément vers un autre
     --------------------------------------------------------------------------- */
  function voler(depuis, vers, html, opts) {
    opts = opts || {};
    if (!depuis || !vers) return;
    var a = depuis.getBoundingClientRect(), b = vers.getBoundingClientRect();
    if (!a.width || !b.width) return;
    var v = document.createElement('div');
    v.className = 'volant'; v.innerHTML = html;
    v.style.left = a.left + 'px'; v.style.top = a.top + 'px';
    document.body.appendChild(v);
    var w = v.offsetWidth, hh = v.offsetHeight;
    var dx = b.left + b.width / 2 - (a.left + w / 2), dy = b.top + b.height / 2 - (a.top + hh / 2);
    if (reduit()) {
      v.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], { duration: 300 }).onfinish = function () { v.remove(); };
      return;
    }
    var cy = Math.min(0, dy) - (opts.hauteur || 150), rot = opts.rotation == null ? -14 : opts.rotation, ech = opts.echelle || .7;
    var frames = [];
    for (var i = 0; i <= 16; i++) {
      var t = i / 16, u = 1 - t;
      var x = dx * t, y = 2 * u * t * cy + t * t * dy;
      frames.push({ transform: 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' + (rot * Math.sin(t * Math.PI)).toFixed(1) + 'deg) scale(' + (1 + (ech - 1) * t + .12 * Math.sin(t * Math.PI)).toFixed(3) + ')', opacity: t > .92 ? 0 : 1 });
    }
    var anim = v.animate(frames, { duration: opts.duree || 640, delay: opts.retard || 0, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' });
    anim.onfinish = anim.oncancel = function () { v.remove(); };
  }
  function htmlVolant(n) { return (n.local ? vignetteLocale(n) : vignette(n)) + '<span>' + esc(n.local ? n.nom : nomAffiche(n)) + '</span>'; }

  /* Jeton aléatoire 128 bits en base64url */
  function jeton() {
    var o = new Uint8Array(16); crypto.getRandomValues(o);
    var s = ''; o.forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function urlLien(j, type) { return R.serveur.url + '/' + (type || 'r') + '/' + j; }
  function copier(texte) {
    try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(texte).catch(function () {}); } catch (e) { /* repli */ }
    var t = document.createElement('textarea'); t.value = texte; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch (e) { /* tant pis */ }
    t.remove(); return Promise.resolve();
  }

  /* ===========================================================================
     LIEUX (barre latérale)
     =========================================================================== */
  function rendreLieux() {
    var nav = $('#lieux');
    var racineActive = etat.ecran === 'admin' ? null : (etat.chemin.split('/')[1] || '');
    var h = '<div><p class="lieux-titre" id="t-lieux">Lieux</p><ul aria-labelledby="t-lieux">';
    h += '<li><button class="lieu" data-aller="/" ' + (etat.ecran !== 'admin' && etat.chemin === '/' && !etat.recherche ? 'aria-current="true"' : '') + '>' + ico('disque', 'lieu-ico') + '<span class="lieu-texte">LaTour<span class="lieu-badge">' + F.taille(R.serveur.espaceUtilise) + ' sur ' + F.taille(R.serveur.espaceTotal) + '</span></span></button></li>';
    R.racines.forEach(function (r) {
      var actif = racineActive === r.id && !etat.recherche;
      h += '<li><button class="lieu" data-aller="/' + r.id + '" data-depot="/' + r.id + '" ' + (actif ? 'aria-current="true"' : '') + '>' +
        ico({ documents: 'document', photos: 'image', medias: 'video', atelier: 'code' }[r.id] || 'dossier', 'lieu-ico') +
        '<span class="lieu-texte"><span>' + esc(r.nom) + '</span>' +
        (r.mode === 'ro' ? '<span class="lieu-badge">' + ico('cadenas') + 'Lecture seule</span>' : '<span class="lieu-jauge"><i style="transform:scaleX(' + (r.utilise / r.capacite).toFixed(3) + ')"></i></span>') +
        '</span></button></li>';
    });
    h += '</ul></div>';
    var actifs = R.partages.filter(function (p) { return p.actif; }).length;
    h += '<div><p class="lieux-titre" id="t-refiler">Refiler</p><ul aria-labelledby="t-refiler">' +
      '<li><button class="lieu" data-depliant="lien">' + ico('lien', 'lieu-ico') + '<span class="lieu-texte">Mes liens</span><span class="lieu-compte">' + actifs + '</span></button></li>' +
      '<li><button class="lieu" data-depliant="transfert">' + ico('envoyer', 'lieu-ico') + '<span class="lieu-texte">Transferts</span><span class="lieu-compte">' + R.transferts.length + '</span></button></li>' +
      '<li><button class="lieu" data-depliant="filemoi">' + ico('boite', 'lieu-ico') + '<span class="lieu-texte">File-moi</span><span class="lieu-compte">' + R.demandes.length + '</span></button></li>' +
      '</ul></div>';
    h += '<div><p class="lieux-titre" id="t-serveur">Serveur</p><ul aria-labelledby="t-serveur">' +
      '<li><button class="lieu" data-ecran="admin" ' + (etat.ecran === 'admin' ? 'aria-current="page"' : '') + '>' + ico('bouclier', 'lieu-ico') + '<span class="lieu-texte">Administration</span></button></li></ul></div>';
    h += '<div class="lieux-pied"><b>' + esc(R.serveur.nom) + '</b> · Unraid<div class="jauge"><i style="--p:' + (R.serveur.espaceUtilise / R.serveur.espaceTotal).toFixed(3) + '"></i></div>' + F.taille(R.serveur.espaceTotal - R.serveur.espaceUtilise) + ' libres · v' + esc(R.serveur.version) + '</div>';
    nav.innerHTML = h;
  }

  /* ===========================================================================
     EXPLORATEUR
     =========================================================================== */
  function elementsCourants() {
    var l;
    if (etat.recherche) l = R.chercher(etat.recherche, 200);
    else { var n = R.trouver(etat.chemin); l = n && n.enfants ? n.enfants.slice() : []; }
    if (!etat.recherche) {
      var c = etat.tri.cle, s = etat.tri.sens;
      l.sort(function (a, b) {
        if (a.type !== b.type) return a.type === 'dossier' ? -1 : 1;
        var v;
        if (c === 'taille') v = (a.taille || 0) - (b.taille || 0);
        else if (c === 'modifie') v = Date.parse(a.modifie) - Date.parse(b.modifie);
        else v = nomAffiche(a).localeCompare(nomAffiche(b), 'fr', { numeric: true, sensitivity: 'base' });
        return v * s;
      });
    }
    return l;
  }

  function enteteTri(cle, libelle, cls) {
    var actif = etat.tri.cle === cle;
    return '<button data-tri="' + cle + '" class="' + (cls || '') + '" ' + (actif ? 'aria-sort="' + (etat.tri.sens > 0 ? 'ascending' : 'descending') + '"' : '') + '>' + libelle + (actif ? ico('chevron-h') : '') + '</button>';
  }

  function rendreExplorateur(opts) {
    opts = opts || {};
    var ex = $('#explorateur');
    var n = R.trouver(etat.chemin) || R.arbre;
    var ro = !etat.recherche && lectureSeule(etat.chemin);
    var titre = etat.recherche ? 'Résultats pour « ' + esc(etat.recherche) + ' »' : esc(nomAffiche(n));
    etat.elements = elementsCourants();
    var h = '<div class="barre">' +
      '<h1 class="titre-dossier" id="titre-dossier"><span>' + titre + '</span>' +
      (ro ? '<span class="pastille" title="Racine montée en lecture seule">' + ico('cadenas') + 'Lecture seule</span>' : '') +
      (etat.recherche ? '<span class="pastille neutre">' + pluriel(etat.elements.length, 'résultat') + '</span>' : '') + '</h1>' +
      '<div class="barre-outils">' +
      (!etat.recherche ? '<button class="btn btn-s btn-fantome" id="btn-nouveau-dossier" ' + (ro || etat.chemin === '/' ? 'disabled' : '') + ' title="Nouveau dossier (N)">' + ico('nouveau-dossier') + '<span class="btn-texte">Nouveau dossier</span></button>' +
        '<button class="btn btn-s btn-fantome" id="btn-envoyer-ici" ' + (ro || etat.chemin === '/' ? 'disabled' : '') + ' title="Envoyer des fichiers ici">' + ico('envoi') + '<span class="btn-texte">Envoyer ici</span></button>' : '<button class="btn btn-s btn-fantome" id="btn-effacer-recherche">' + ico('croix') + '<span class="btn-texte">Effacer la recherche</span></button>') +
      '<div class="bascule" role="group" aria-label="Affichage" data-v="' + etat.vue + '"><span class="curseur" aria-hidden="true"></span>' +
      '<button data-vue="liste" aria-pressed="' + (etat.vue === 'liste') + '" aria-label="Vue liste">' + ico('liste') + '</button>' +
      '<button data-vue="grille" aria-pressed="' + (etat.vue === 'grille') + '" aria-label="Vue grille">' + ico('grille') + '</button></div>' +
      '</div></div>';
    // Fil d'Ariane
    if (!etat.recherche) {
      var parts = etat.chemin.split('/').filter(Boolean), acc = '';
      h += '<nav class="ariane" aria-label="Fil d\'Ariane"><ol><li><button data-aller="/" data-depot="/" ' + (parts.length ? '' : 'aria-current="page"') + '>LaTour</button></li>';
      parts.forEach(function (p, i) {
        acc += '/' + p;
        var lib = i === 0 && RACINES[p] ? RACINES[p].nom : p;
        h += '<li><button data-aller="' + esc(acc) + '" data-depot="' + esc(acc) + '" ' + (i === parts.length - 1 ? 'aria-current="page"' : '') + '>' + esc(lib) + '</button></li>';
      });
      h += '</ol></nav>';
    } else {
      h += '<nav class="ariane" aria-label="Fil d\'Ariane"><ol><li><button data-aller="' + esc(etat.chemin) + '">' + ico('retour', 'ico-s') + ' Revenir à ' + esc(nomAffiche(n)) + '</button></li></ol></nav>';
    }
    h += '<div class="entetes" aria-hidden="true"><span></span><span></span>' + enteteTri('nom', 'Nom') + enteteTri('modifie', 'Modifié') + enteteTri('taille', 'Taille', 'droite') + '<span>Par</span><span></span></div>';
    h += '<div class="zone-liste" id="zone-liste" tabindex="-1">' + htmlListe() + '</div>';
    ex.innerHTML = h;
    ex.classList.toggle('vue-grille', etat.vue === 'grille');
    // l'en-tête de tri reste cliquable à la souris ; le tri est aussi au clavier via la palette
    $$('.entetes button', ex).forEach(function (b) { b.tabIndex = -1; });
    if (opts.repli) { var z = $('#zone-liste'); z.classList.add('repli-vt'); }
    majSelectionVisuelle();
  }

  function htmlListe() {
    var l = etat.elements;
    if (!l.length) return htmlVide();
    var n = R.trouver(etat.chemin);
    var h = '<div class="liste' + (etat.selection.size ? ' avec-selection' : '') + (etat.modeSelection ? ' mode-selection' : '') + '" id="liste" role="listbox" aria-multiselectable="true" data-vue="' + etat.vue + '" aria-label="' + (etat.recherche ? 'Résultats de recherche' : 'Contenu de ' + esc(nomAffiche(n))) + '">';
    var focusIdx = Math.max(0, l.indexOf(etat.focus));
    l.forEach(function (e, i) {
      var auteur = e.auteur ? R.utilisateur(e.auteur) : null;
      var meta = e.type === 'dossier' ? pluriel(e.nbElements, 'élément') : F.taille(e.taille);
      var sous = etat.recherche ? '<span class="nom-sous">' + esc(nomCheminAffiche(parentChemin(e.chemin))) + '</span>' : '';
      h += '<div class="el' + (i < 14 ? ' cascade' : '') + '" role="option" id="el-' + i + '" data-i="' + i + '" tabindex="' + (i === focusIdx ? 0 : -1) + '" aria-selected="false" draggable="true" style="--i:' + i + '" aria-label="' + esc(nomAffiche(e)) + ', ' + (e.type === 'dossier' ? 'dossier, ' : '') + meta + '">' +
        '<span class="case" aria-hidden="true">' + ico('coche') + '</span>' +
        vignette(e) +
        '<span class="nom"><span class="nom-t">' + esc(nomAffiche(e)) + '</span>' + sous + '</span>' +
        '<span class="col-date">' + esc(F.date(e.modifie)) + '</span>' +
        '<span class="col-taille">' + meta + '</span>' +
        '<span class="col-par">' + (auteur ? avatarUtilisateur(auteur, 'avatar-s') : '') + '</span>' +
        '<span class="col-actions" aria-hidden="true">' +
        '<span class="mini" data-act="comptoir" title="Poser sur le comptoir (C)">' + ico('comptoir') + '</span>' +
        '<span class="mini" data-act="lien" title="Créer un lien">' + ico('lien') + '</span>' +
        '<span class="mini" data-act="menu" title="Plus d\'actions">' + ico('points') + '</span></span>' +
        '</div>';
    });
    return h + '</div>';
  }

  function htmlVide() {
    if (etat.recherche) {
      return '<div class="vide"><svg class="vide-illu" viewBox="0 0 180 120" aria-hidden="true"><ellipse class="creux" cx="90" cy="104" rx="64" ry="9"/><g class="flotte"><circle class="trait" cx="82" cy="52" r="26"/><path class="trait" d="M101 71l22 22"/><path class="trait" d="M72 46c3-4 8-6 12-5"/></g></svg>' +
        '<h3>Rien ne correspond à « ' + esc(etat.recherche) + ' »</h3><p>La recherche ignore les accents et les majuscules. Essayez un mot plus court, ou cherchez dans tout LaTour.</p>' +
        '<div class="vide-actions"><button class="btn" id="btn-effacer-recherche-2">' + ico('croix') + 'Effacer la recherche</button></div></div>';
    }
    var ro = lectureSeule(etat.chemin);
    return '<div class="vide"><svg class="vide-illu" viewBox="0 0 180 120" aria-hidden="true"><rect class="chaud" x="20" y="88" width="140" height="14" rx="7"/><g class="flotte"><path class="trait creux" d="M52 40a4 4 0 0 1 4-4h20l7 7h41a4 4 0 0 1 4 4v32a4 4 0 0 1-4 4H56a4 4 0 0 1-4-4z"/><path class="trait" d="M84 62h12M90 56v12"/></g><circle class="accent" cx="146" cy="30" r="4"/><circle class="accent" cx="30" cy="52" r="3" opacity=".5"/></svg>' +
      '<h3>Ce dossier attend ses premiers fichiers</h3><p>' + (ro ? 'Cette racine est en lecture seule : rien ne peut y être ajouté depuis Refile.' : 'Glissez des fichiers depuis votre bureau, ou déposez ici le contenu du comptoir.') + '</p>' +
      (ro ? '' : '<div class="vide-actions"><button class="btn btn-accent" id="btn-vide-envoyer">' + ico('envoi') + 'Envoyer des fichiers</button><button class="btn" id="btn-vide-dossier">' + ico('nouveau-dossier') + 'Nouveau dossier</button>' + (etat.comptoir.some(function (c) { return !c.local; }) ? '<button class="btn" id="btn-vide-comptoir">' + ico('comptoir') + 'Ranger le comptoir ici</button>' : '') + '</div>') + '</div>';
  }

  function elDe(noeud) { var i = etat.elements.indexOf(noeud); return i < 0 ? null : document.getElementById('el-' + i); }
  function majSelectionVisuelle() {
    var liste = $('#liste'); if (!liste) return;
    liste.classList.toggle('avec-selection', etat.selection.size > 0);
    liste.classList.toggle('mode-selection', etat.modeSelection);
    $$('.el', liste).forEach(function (el) {
      var n = etat.elements[+el.dataset.i];
      el.setAttribute('aria-selected', etat.selection.has(n) ? 'true' : 'false');
    });
    majBarreSelection();
  }
  function selectionListe() { return etat.elements.filter(function (n) { return etat.selection.has(n); }); }
  function cibleActions() {
    var s = selectionListe();
    if (s.length) return s;
    return etat.focus && etat.elements.indexOf(etat.focus) >= 0 ? [etat.focus] : [];
  }
  function focaliser(n, defiler) {
    var liste = $('#liste'); if (!liste || !n) return;
    etat.focus = n;
    $$('.el[tabindex="0"]', liste).forEach(function (e) { e.tabIndex = -1; });
    var el = elDe(n); if (!el) return;
    el.tabIndex = 0; el.focus({ preventScroll: !defiler });
    if (defiler) el.scrollIntoView({ block: 'nearest' });
  }

  /* Navigation entre dossiers : View Transitions + repli */
  function aller(chemin, opts) {
    opts = opts || {};
    var n = R.trouver(chemin);
    if (!n || n.type !== 'dossier') return;
    var ancien = etat.chemin;
    var sens = ancien.indexOf(chemin) === 0 && chemin.length < ancien.length ? 'remonte' : 'descend';
    document.documentElement.dataset.sens = sens;
    var changer = function () {
      etat.chemin = chemin; etat.recherche = '';
      var champ = $('#champ-recherche'); if (champ) champ.value = '';
      etat.selection.clear(); etat.modeSelection = false;
      etat.elements = elementsCourants();
      var cible = opts.focus || (sens === 'remonte' ? R.trouver(ancien.split('/').slice(0, chemin.split('/').length + (chemin === '/' ? 0 : 1)).join('/')) : null);
      etat.focus = cible && etat.elements.indexOf(cible) >= 0 ? cible : etat.elements[0] || null;
      if (opts.selection) opts.selection.forEach(function (s) { etat.selection.add(s); });
      if (etat.ecran !== 'explorateur') montrerEcranApp('explorateur');
      rendreExplorateur({ repli: !document.startViewTransition || reduit() ? !reduit() : false });
      rendreLieux();
    };
    if (document.startViewTransition && !reduit() && etat.ecran === 'explorateur') {
      var vt = document.startViewTransition(changer);
      vt.finished.finally(function () { if (opts.focusApres !== false) focaliser(etat.focus, true); });
    } else { changer(); if (opts.focusApres !== false) focaliser(etat.focus, true); }
    fermerTiroir();
  }
  function ouvrir(n) {
    if (!n) return;
    if (n.type === 'dossier') aller(n.chemin);
    else ouvrirApercu(n);
  }
  function remonter() {
    if (etat.recherche) { effacerRecherche(); return; }
    if (etat.chemin !== '/') aller(parentChemin(etat.chemin));
  }

  /* Sélection */
  function cliquerElement(n, e) {
    if (e.shiftKey && etat.ancre && etat.elements.indexOf(etat.ancre) >= 0) {
      var a = etat.elements.indexOf(etat.ancre), b = etat.elements.indexOf(n);
      if (!(e.ctrlKey || e.metaKey)) etat.selection.clear();
      for (var i = Math.min(a, b); i <= Math.max(a, b); i++) etat.selection.add(etat.elements[i]);
    } else if (e.ctrlKey || e.metaKey || etat.modeSelection) {
      if (etat.selection.has(n)) etat.selection.delete(n); else etat.selection.add(n);
      etat.ancre = n;
      if (etat.modeSelection && !etat.selection.size) etat.modeSelection = false;
    } else {
      etat.selection.clear(); etat.selection.add(n); etat.ancre = n;
    }
    focaliser(n);
    majSelectionVisuelle();
  }
  function basculerCase(n) {
    if (etat.selection.has(n)) etat.selection.delete(n); else etat.selection.add(n);
    etat.ancre = n; focaliser(n); majSelectionVisuelle();
  }
  function toutSelectionner() {
    etat.elements.forEach(function (n) { etat.selection.add(n); });
    majSelectionVisuelle();
    annoncer(pluriel(etat.selection.size, 'élément sélectionné', 'éléments sélectionnés'));
  }
  function viderSelection() { etat.selection.clear(); etat.modeSelection = false; majSelectionVisuelle(); }

  /* Barre de sélection (mobile) */
  function majBarreSelection() {
    var b = $('#barre-selection');
    if (!mobile() || !etat.modeSelection || !etat.selection.size) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('div'); b.id = 'barre-selection'; b.className = 'barre-selection'; b.setAttribute('role', 'toolbar'); b.setAttribute('aria-label', 'Actions sur la sélection');
      document.body.appendChild(b);
      b.addEventListener('click', function (e) {
        var t = e.target.closest('button'); if (!t) return;
        var s = selectionListe();
        if (t.dataset.b === 'fermer') viderSelection();
        else if (t.dataset.b === 'comptoir') { poserSurComptoir(s); viderSelection(); }
        else if (t.dataset.b === 'lien') { poserSurComptoir(s, { silencieux: true }); viderSelection(); ouvrirDepliant('lien'); }
        else if (t.dataset.b === 'tout') toutSelectionner();
        else if (t.dataset.b === 'suppr') supprimer(s);
      });
    }
    var n = etat.selection.size;
    b.innerHTML = '<button class="btn-icone" data-b="fermer" aria-label="Quitter la sélection">' + ico('croix') + '</button><b>' + pluriel(n, 'sélectionné') + '</b>' +
      '<button class="btn-icone" data-b="tout" aria-label="Tout sélectionner">' + ico('liste') + '</button>' +
      '<button class="btn-icone" data-b="comptoir" aria-label="Poser sur le comptoir">' + ico('comptoir') + '</button>' +
      '<button class="btn-icone" data-b="lien" aria-label="Créer un lien">' + ico('lien') + '</button>' +
      '<button class="btn-icone" data-b="suppr" aria-label="Mettre à la corbeille">' + ico('corbeille') + '</button>';
  }

  function effacerRecherche() {
    etat.recherche = ''; var c = $('#champ-recherche'); if (c) c.value = '';
    etat.selection.clear(); rendreExplorateur(); rendreLieux();
  }
  var minuterieRecherche = null;
  function rechercher(t) {
    etat.recherche = t.trim();
    etat.selection.clear();
    if (etat.ecran !== 'explorateur') montrerEcranApp('explorateur');
    rendreExplorateur(); rendreLieux();
    if (etat.recherche) annoncer(pluriel(etat.elements.length, 'résultat'));
  }

  /* ---------------------------------------------------------------------------
     Opérations sur les fichiers (toutes annulables quand destructives)
     --------------------------------------------------------------------------- */
  function apresModif() {
    recalculer();
    etat.elements = elementsCourants();
    if (etat.ecran === 'explorateur') rendreExplorateur();
    rendreComptoir(); rendreLieux();
  }
  function verifierEcriture(chemin, verbe) {
    if (lectureSeule(chemin)) { toast('Impossible de ' + verbe + ' : « ' + nomAffiche(R.trouver('/' + chemin.split('/')[1])) + ' » est en lecture seule', { icone: 'cadenas' }); return false; }
    return true;
  }
  function supprimer(noeuds) {
    noeuds = noeuds.filter(Boolean);
    if (!noeuds.length) return;
    if (!verifierEcriture(noeuds[0].chemin, 'supprimer')) return;
    noeuds = noeuds.filter(function (n) { return !noeuds.some(function (m) { return m !== n && dans(n, m); }); });
    var idxFocus = etat.elements.indexOf(noeuds[0]);
    var traces = noeuds.map(function (n) { var t = retirer(n); t.n = n; return t; });
    var comptoirAvant = etat.comptoir.slice();
    etat.comptoir = etat.comptoir.filter(function (it) { return it.local || !noeuds.some(function (n) { return dans(it.noeud, n); }); });
    etat.selection.clear();
    apresModif();
    var l = etat.elements; if (l.length) focaliser(l[Math.min(idxFocus, l.length - 1)]);
    toast(libelleNb(noeuds) + ' ' + (noeuds.length > 1 ? 'mis' : 'mis') + ' à la corbeille', {
      icone: 'corbeille',
      annuler: function () {
        traces.slice().reverse().forEach(function (t) { t.p.enfants.splice(t.i, 0, t.n); reindexer(t.n, cheminDans(t.p, t.n.nom)); });
        etat.comptoir = comptoirAvant;
        apresModif();
      }
    });
  }
  function deplacer(noeuds, dest, opts) {
    opts = opts || {};
    noeuds = noeuds.filter(function (n) { return n && parentDe(n) !== dest && !dans(dest, n); });
    if (!noeuds.length) { if (!opts.silencieux) toast('Déjà à cet endroit', { icone: 'info' }); return false; }
    if (!verifierEcriture(dest.chemin, 'déplacer ici') || !verifierEcriture(noeuds[0].chemin, 'déplacer depuis là')) return false;
    var traces = noeuds.map(function (n) {
      var t = retirer(n); t.n = n; t.ancienNom = n.nom;
      n.nom = nomLibre(dest, n.nom); dest.enfants.push(n); reindexer(n, cheminDans(dest, n.nom));
      return t;
    });
    etat.selection.clear();
    apresModif();
    toast(libelleNb(noeuds) + ' déplacé' + (noeuds.length > 1 ? 's' : '') + ' vers « ' + nomAffiche(dest) + ' »', {
      icone: 'deplacer',
      annuler: function () {
        traces.slice().reverse().forEach(function (t) {
          var i = dest.enfants.indexOf(t.n); if (i >= 0) dest.enfants.splice(i, 1);
          t.n.nom = t.ancienNom; t.p.enfants.splice(t.i, 0, t.n); reindexer(t.n, cheminDans(t.p, t.n.nom));
        });
        apresModif();
      }
    });
    return true;
  }
  function copierVers(noeuds, dest) {
    if (!noeuds.length) return false;
    if (!verifierEcriture(dest.chemin, 'copier ici')) return false;
    var copies = noeuds.map(function (n) { var c = cloner(n); c.nom = nomLibre(dest, n.nom); c.modifie = new Date().toISOString(); dest.enfants.push(c); reindexer(c, cheminDans(dest, c.nom)); return c; });
    apresModif();
    toast(libelleNb(noeuds) + ' copié' + (noeuds.length > 1 ? 's' : '') + ' dans « ' + nomAffiche(dest) + ' »', {
      icone: 'copier',
      annuler: function () { copies.forEach(function (c) { var i = dest.enfants.indexOf(c); if (i >= 0) dest.enfants.splice(i, 1); }); apresModif(); }
    });
    return true;
  }
  function nouveauDossier() {
    if (etat.recherche || etat.chemin === '/') return;
    if (!verifierEcriture(etat.chemin, 'créer un dossier')) return;
    var p = R.trouver(etat.chemin);
    var d = { type: 'dossier', nom: nomLibre(p, 'Nouveau dossier'), enfants: [], taille: 0, nbElements: 0, modifie: new Date().toISOString(), auteur: 'u1' };
    p.enfants.push(d); reindexer(d, cheminDans(p, d.nom));
    apresModif();
    etat.selection.clear(); etat.selection.add(d); majSelectionVisuelle();
    focaliser(d, true);
    var el = elDe(d); if (el) el.classList.add('nouveau');
    renommer(d, true);
  }
  function renommer(n, nouveau) {
    if (!n) return;
    if (!verifierEcriture(n.chemin, 'renommer')) return;
    if (estRacine(n)) { toast('Les racines se renomment depuis l\'administration', { icone: 'info' }); return; }
    var el = elDe(n); if (!el) return;
    var nomEl = el.querySelector('.nom-t');
    var input = document.createElement('input');
    input.type = 'text'; input.value = n.nom; input.setAttribute('aria-label', 'Nouveau nom pour ' + n.nom);
    nomEl.replaceWith(input);
    el.draggable = false;
    input.focus();
    var i = n.nom.lastIndexOf('.'); input.setSelectionRange(0, n.type === 'fichier' && i > 0 ? i : n.nom.length);
    var fini = false;
    function terminer(valider) {
      if (fini) return;
      var v = input.value.trim();
      if (valider && v !== n.nom) {
        var p = parentDe(n);
        var err = !v ? 'Le nom ne peut pas être vide' : /[\/\\]/.test(v) ? 'Le nom ne peut pas contenir / ni \\' : p.enfants.some(function (e) { return e !== n && e.nom.toLowerCase() === v.toLowerCase(); }) ? 'Un élément porte déjà ce nom' : '';
        if (err) {
          input.classList.remove('erreur'); void input.offsetWidth; input.classList.add('erreur');
          toast(err, { icone: 'alerte' }); input.focus(); return;
        }
        fini = true;
        var ancien = n.nom; n.nom = v; reindexer(n, cheminDans(p, v));
        apresModif(); focaliser(n);
        if (!nouveau) toast('Renommé en « ' + esc(v) + ' »', { annuler: function () { n.nom = ancien; reindexer(n, cheminDans(p, ancien)); apresModif(); } });
        return;
      }
      fini = true;
      rendreExplorateur(); focaliser(n);
    }
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); terminer(true); }
      else if (e.key === 'Escape') { e.preventDefault(); terminer(false); }
    });
    input.addEventListener('blur', function () { setTimeout(function () { if (!fini) terminer(true); }, 0); });
    input.addEventListener('click', function (e) { e.stopPropagation(); });
    input.addEventListener('dblclick', function (e) { e.stopPropagation(); });
  }
  function telecharger(noeuds) {
    if (!noeuds.length) return;
    var total = noeuds.reduce(function (s, n) { return s + (n.taille || 0); }, 0);
    var t = toast('Téléchargement de ' + libelleNb(noeuds) + (noeuds.length > 1 || noeuds[0].type === 'dossier' ? ' en .zip' : ''), { icone: 'telecharger', sous: F.taille(total), progres: true, persistant: true });
    var debut = performance.now(), duree = 1800;
    (function pas(now) {
      var p = Math.min(1, (now - debut) / duree);
      t.progres(p);
      if (p < 1) requestAnimationFrame(pas); else setTimeout(t.fermer, 600);
    })(debut);
  }

  /* ===========================================================================
     LE COMPTOIR
     =========================================================================== */
  function itemNom(it) { return it.local ? it.nom : nomAffiche(it.noeud); }
  function itemTaille(it) { return it.local ? it.taille : (it.noeud.taille || 0); }
  function itemVignette(it) { return it.local ? vignetteLocale(it) : vignette(it.noeud); }
  function itemVolant(it) { return it.local ? (vignetteLocale(it) + '<span>' + esc(it.nom) + '</span>') : htmlVolant(it.noeud); }
  function tailleComptoir() { return etat.comptoir.reduce(function (s, it) { return s + itemTaille(it); }, 0); }
  function origineItem(it) { return it.local ? 'Depuis votre appareil' : nomCheminAffiche(parentChemin(it.noeud.chemin)).split(' / ').slice(-1)[0]; }

  function rendreComptoir() {
    var c = $('#comptoir');
    var nb = etat.comptoir.length, vide = !nb;
    var origines = [];
    etat.comptoir.forEach(function (it) { var o = origineItem(it); if (origines.indexOf(o) < 0) origines.push(o); });
    var focusAvant = document.activeElement && c.contains(document.activeElement) ? (document.activeElement.dataset.cle || null) : null;
    var resume = vide ? 'Rien pour l\'instant' : '<strong>' + pluriel(nb, 'élément') + '</strong> · ' + F.taille(tailleComptoir());
    var h = '<button class="feuille-poignee" id="feuille-poignee" aria-expanded="' + c.classList.contains('ouvert') + '" aria-controls="feuille-corps" data-cle="poignee">' +
      '<span class="ico-comptoir">' + ico('comptoir') + '</span>' + (nb ? '<span class="badge-compte">' + nb + '</span>' : '') +
      '<span class="t"><b>Le comptoir</b><small>' + (vide ? 'Posez-y des fichiers pour les refiler' : pluriel(nb, 'élément') + ' · ' + F.taille(tailleComptoir()) + ' · ' + pluriel(origines.length, 'provenance')) + '</small></span>' +
      '<span class="pile-mini">' + etat.comptoir.slice(-3).map(itemVignette).join('') + '</span></button>';
    h += '<div class="feuille-corps" id="feuille-corps">';
    h += '<div class="comptoir-tete"><h2 id="titre-comptoir">' + ico('comptoir') + 'Le comptoir</h2>' +
      '<p class="comptoir-resume" aria-live="polite">' + resume + '</p>' +
      (origines.length ? '<div class="comptoir-origines" aria-label="Provenances">' + origines.slice(0, 3).map(function (o) { return '<span class="origine">' + esc(o) + '</span>'; }).join('') + (origines.length > 3 ? '<span class="origine">+' + (origines.length - 3) + '</span>' : '') + '</div>' : '<p class="comptoir-resume">Glissez des fichiers ici depuis n\'importe quel dossier, la recherche ou le bureau.</p>') +
      '<div class="comptoir-bas"><button class="btn" id="btn-vider" data-cle="vider" ' + (vide ? 'disabled' : '') + '>' + ico('croix', 'ico-s') + 'Vider</button>' +
      '<button class="btn" id="btn-ajouter-local" data-cle="ajout">' + ico('plus', 'ico-s') + 'Du bureau</button></div></div>';
    // Personnes
    h += '<div class="personnes"><span class="personnes-titre" id="t-personnes">Refiler à</span><div class="personnes-liste" role="list" aria-labelledby="t-personnes">';
    PERSONNES.forEach(function (p) {
      var lib = p.type === 'externe' ? 'Transférer par e-mail à ' + p.nom + ' (' + p.email + ', sans compte)' : p.type === 'groupe' ? 'Partager avec le ' + p.nom.toLowerCase() + ' (' + p.membres + ' membres)' : 'Partager avec ' + p.nom;
      h += '<div role="listitem"><button class="personne" data-personne="' + p.id + '" data-cle="p-' + p.id + '" aria-label="' + esc(lib) + '">' + avatarPersonne(p) +
        (p.type === 'externe' ? '<span class="marque-email" aria-hidden="true">' + ico('email') + '</span>' : '') +
        '<span class="bulle" aria-hidden="true">' + esc(p.type === 'externe' ? p.court + ' · par e-mail' : p.court) + '</span></button></div>';
    });
    h += '<div role="listitem"><button class="personne personne-ajout" data-personne="nouveau" data-cle="p-nouveau" aria-label="Refiler à quelqu\'un d\'autre, par e-mail">' + '<span class="avatar" aria-hidden="true">' + ico('plus', 'ico-s') + '</span><span class="bulle" aria-hidden="true">Quelqu\'un d\'autre</span></button></div>';
    h += '</div></div>';
    // Plateau
    h += '<div class="plateau' + (nb > 7 ? ' serre' : '') + '" id="plateau" role="list" aria-label="Fichiers posés sur le comptoir">';
    if (vide) {
      h += '<div class="plateau-vide">' + ico('main') + '<div><strong>Le comptoir est libre</strong>Glissez un fichier ici, ou sélectionnez-le et appuyez sur <kbd>C</kbd>.</div></div>';
    } else {
      etat.comptoir.forEach(function (it, i) {
        var r = ((hash(it.id + 'r') % 70) / 10 - 3.5).toFixed(1);
        h += '<div class="objet' + (it.local ? ' local' : '') + (it.nouveau ? ' pose' : '') + '" role="listitem" tabindex="0" draggable="true" data-item="' + it.id + '" data-cle="o-' + it.id + '" style="--r:' + r + 'deg;--retard:' + (it.retard || 0) + 'ms;z-index:' + (i + 1) + '" aria-label="' + esc(itemNom(it)) + ', ' + F.taille(itemTaille(it)) + ', ' + esc(origineItem(it)) + '">' +
          itemVignette(it) + '<span class="objet-nom">' + esc(itemNom(it)) + '</span><span class="objet-orig">' + ico(it.local ? 'envoi' : 'dossier') + esc(origineItem(it)) + '</span>' +
          '<button class="retirer" data-retirer="' + it.id + '" aria-label="Retirer ' + esc(itemNom(it)) + ' du comptoir">' + ico('croix') + '</button></div>';
        it.nouveau = false;
      });
    }
    h += '</div>';
    // Actions
    var dis = vide ? 'aria-disabled="true"' : '';
    h += '<div class="comptoir-actions" role="group" aria-label="Que faire du comptoir ?">' +
      '<button class="act act-principale" data-action="lien" data-cle="a-lien" ' + dis + '>' + ico('lien') + 'Créer un lien<kbd>L</kbd></button>' +
      '<button class="act" data-action="transfert" data-cle="a-transfert" ' + dis + '>' + ico('envoyer') + 'Transférer</button>' +
      '<button class="act" data-action="zip" data-cle="a-zip" ' + dis + '>' + ico('archive') + 'Zipper</button>' +
      '<button class="act" data-action="telecharger" data-cle="a-dl" ' + dis + '>' + ico('telecharger') + 'Télécharger</button>' +
      '<button class="act" data-action="deplacer" data-cle="a-dep" ' + dis + '>' + ico('deplacer') + 'Déplacer…</button>' +
      '<button class="act" data-action="copier" data-cle="a-cop" ' + dis + '>' + ico('copier') + 'Copier…</button>' +
      '<button class="act" data-action="selectionner" data-cle="a-sel" ' + dis + '>' + ico('oeil') + 'Retrouver</button>' +
      '</div>';
    h += '<div class="histo-mobile" id="histo-mobile"></div>';
    h += '</div>';
    c.innerHTML = h;
    var pl = $('#plateau'); if (pl && nb) pl.scrollLeft = pl.scrollWidth;
    if (mobile()) rendreHistorique($('#histo-mobile'));
    if (focusAvant) { var f = c.querySelector('[data-cle="' + focusAvant + '"]'); if (f) f.focus(); }
  }

  function poserSurComptoir(noeuds, opts) {
    opts = opts || {};
    noeuds = (noeuds || []).filter(Boolean);
    if (!noeuds.length) { toast('Sélectionnez d\'abord un fichier, puis appuyez sur C', { icone: 'info' }); return; }
    var deja = 0, nouveaux = [];
    noeuds.forEach(function (n) {
      if (etat.comptoir.some(function (it) { return it.noeud === n; })) { deja++; return; }
      var it = { id: 'c' + (idSeq++), noeud: n, nouveau: true };
      nouveaux.push(it); etat.comptoir.push(it);
    });
    nouveaux.forEach(function (it, k) { it.retard = opts.sansVol || reduit() ? 0 : Math.min(k, 6) * 55 + 470; });
    rendreComptoir();
    if (!opts.sansVol) {
      nouveaux.slice(0, 7).forEach(function (it, k) {
        var dep = (opts.depuis && opts.depuis[k]) || elDe(it.noeud) || $('#zone-liste');
        var cible = mobile() ? $('#feuille-poignee') : document.querySelector('[data-item="' + it.id + '"]');
        voler(dep && (dep.querySelector('.vg') || dep), cible, htmlVolant(it.noeud), { retard: k * 55, echelle: .8 });
      });
      if (mobile()) { var p = $('#feuille-poignee'); setTimeout(function () { p.classList.remove('rebond'); void p.offsetWidth; p.classList.add('rebond'); }, 560); }
      var pl = $('#plateau'); if (pl && nouveaux.length) setTimeout(function () { pl.classList.remove('secousse'); void pl.offsetWidth; pl.classList.add('secousse'); }, 520);
    }
    if (!opts.silencieux) {
      if (nouveaux.length) annoncer(pluriel(nouveaux.length, 'élément posé', 'éléments posés') + ' sur le comptoir. ' + pluriel(etat.comptoir.length, 'élément') + ' au total.');
      if (deja && !nouveaux.length) toast('Déjà sur le comptoir', { icone: 'info', duree: 2200 });
    }
  }
  function poserLocaux(fichiers) {
    var nouveaux = fichiers.map(function (f) { return { id: 'c' + (idSeq++), local: true, nom: f.name || f.nom, taille: f.size != null ? f.size : f.taille, nouveau: true, retard: 0 }; });
    etat.comptoir = etat.comptoir.concat(nouveaux);
    rendreComptoir();
    toast(pluriel(nouveaux.length, 'fichier') + ' de votre appareil sur le comptoir', { icone: 'comptoir', sous: 'Ils seront envoyés quand vous les refilerez' });
  }
  function retirerDuComptoir(id) {
    var i = etat.comptoir.findIndex(function (it) { return it.id === id; }); if (i < 0) return;
    var it = etat.comptoir[i];
    var el = document.querySelector('[data-item="' + id + '"]');
    var fin = function () {
      etat.comptoir.splice(etat.comptoir.indexOf(it), 1);
      rendreComptoir();
      var suivant = document.querySelectorAll('.objet')[Math.min(i, etat.comptoir.length - 1)];
      if (suivant) suivant.focus(); else { var b = $('#btn-ajouter-local'); if (b && !mobile()) b.focus(); }
    };
    if (el && !reduit()) { el.classList.add('part'); setTimeout(fin, 300); } else fin();
    annoncer(itemNom(it) + ' retiré du comptoir');
  }
  function viderComptoir(sansToast) {
    if (!etat.comptoir.length) return;
    var avant = etat.comptoir.slice();
    $$('.objet').forEach(function (o, k) { o.style.animationDelay = (k * 25) + 'ms'; o.classList.add('part'); });
    setTimeout(function () { etat.comptoir = []; rendreComptoir(); }, reduit() ? 0 : 320);
    if (!sansToast) toast('Comptoir vidé (' + pluriel(avant.length, 'élément') + ')', { icone: 'comptoir', annuler: function () { etat.comptoir = avant; rendreComptoir(); } });
  }

  /* Le contenu à refiler : le comptoir, sinon la sélection de l'explorateur */
  function lotCourant() {
    if (etat.comptoir.length) return etat.comptoir.slice();
    return cibleActions().map(function (n) { return { id: 'c' + (idSeq++), noeud: n }; });
  }
  function libelleLot(items) {
    if (items.length === 1) return itemNom(items[0]);
    return pluriel(items.length, 'élément');
  }
  /* Faire « partir » les objets du comptoir vers une cible, puis vider */
  function envolerComptoir(cible, apres) {
    var objets = $$('.objet');
    if (cible && !mobile()) objets.slice(-6).forEach(function (o, k) {
      var it = etat.comptoir.find(function (x) { return x.id === o.dataset.item; });
      if (it) voler(o, cible, itemVolant(it), { retard: k * 50, echelle: .35, hauteur: 90 });
    });
    var avant = etat.comptoir.slice();
    etat.comptoir = [];
    rendreComptoir();
    if (apres) apres(avant);
    return avant;
  }

  /* Refiler à une personne, un groupe ou un contact sans compte */
  function refilerA(p, items, depuisExplorateur) {
    if (p.id === 'nouveau') { ouvrirDepliant('transfert', { focusEmail: true }); return; }
    items = items || lotCourant();
    if (!items.length) { toast('Posez d\'abord des fichiers sur le comptoir, ou glissez-les sur ' + p.court, { icone: 'info' }); return; }
    var btn = document.querySelector('[data-personne="' + p.id + '"]');
    var comptoirAvant = etat.comptoir.slice();
    if (!depuisExplorateur && etat.comptoir.length) envolerComptoir(btn);
    if (btn) {
      btn.classList.remove('recu'); void btn.offsetWidth; btn.classList.add('recu');
      var co = document.createElement('span'); co.className = 'coche-recu'; co.innerHTML = ico('coche'); btn.appendChild(co);
      setTimeout(function () { co.remove(); btn.classList.remove('recu'); }, 1200);
    }
    var entree = {
      id: 'h' + (idSeq++), quand: Date.now(), items: items,
      type: p.type === 'externe' ? 'transfert' : 'personne', personne: p,
      titre: libelleLot(items),
      lien: p.type === 'externe' ? urlLien(jeton(), 't') : null
    };
    ajouterHistorique(entree);
    rendreHistorique();
    var msg, sous;
    if (p.type === 'externe') { msg = 'Transféré à ' + esc(p.nom) + ' par e-mail'; sous = esc(p.email) + ' · lien valable 7 jours'; }
    else if (p.type === 'groupe') { msg = 'Partagé avec le groupe ' + esc(p.court); sous = p.membres + ' membres le retrouvent dans « Partagés avec moi »'; }
    else { msg = 'Refilé à ' + esc(p.nom); sous = esc(libelleLot(items)) + ' · visible dans ses « Partagés avec moi »'; }
    toast(msg, {
      icone: p.type === 'externe' ? 'email' : 'envoyer', sous: sous,
      annuler: function () {
        etat.historique = etat.historique.filter(function (h) { return h !== entree; });
        if (!depuisExplorateur) etat.comptoir = comptoirAvant;
        rendreHistorique(); rendreComptoir();
      }
    });
  }

  function zipper() {
    var items = lotCourant(); if (!items.length) return;
    var dest = !etat.recherche && etat.chemin !== '/' && !lectureSeule(etat.chemin) ? R.trouver(etat.chemin) : R.trouver('/documents');
    var d = new Date();
    var nom = nomLibre(dest, 'lot-' + d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }).replace('/', '-') + '.zip');
    var total = items.reduce(function (s, it) { return s + itemTaille(it); }, 0);
    var t = toast('Préparation de « ' + esc(nom) + ' »…', { icone: 'archive', progres: true, persistant: true });
    var avant = etat.comptoir.slice();
    var debut = performance.now();
    (function pas(now) {
      var p = Math.min(1, (now - debut) / 1300); t.progres(p);
      if (p < 1) { requestAnimationFrame(pas); return; }
      t.fermer();
      var z = { type: 'fichier', nom: nom, taille: Math.round(total * .93), modifie: new Date().toISOString(), auteur: 'u1' };
      dest.enfants.push(z); reindexer(z, cheminDans(dest, nom));
      etat.comptoir = [{ id: 'c' + (idSeq++), noeud: z, nouveau: true }];
      ajouterHistorique({ id: 'h' + (idSeq++), quand: Date.now(), type: 'range', icone: 'archive', titre: nom, quoi: 'Zippé dans <strong>' + esc(nomAffiche(dest)) + '</strong>', items: [etat.comptoir[0]] });
      apresModif(); rendreHistorique();
      var el = elDe(z); if (el) el.classList.add('nouveau');
      toast('Archive « ' + esc(nom) + ' » créée dans ' + esc(nomAffiche(dest)), {
        icone: 'archive', sous: F.taille(z.taille) + ' · elle remplace le lot sur le comptoir',
        annuler: function () { var i = dest.enfants.indexOf(z); if (i >= 0) dest.enfants.splice(i, 1); etat.comptoir = avant; etat.historique.shift(); apresModif(); rendreHistorique(); }
      });
    })(debut);
  }

  function rangerComptoir(mode, dest) {
    var items = lotCourant(); if (!items.length) return;
    var serveur = items.filter(function (it) { return !it.local; }).map(function (it) { return it.noeud; });
    var locaux = items.filter(function (it) { return it.local; });
    if (!verifierEcriture(dest.chemin, mode === 'copier' ? 'copier ici' : 'déplacer ici')) return;
    var avant = etat.comptoir.slice();
    var cible = elDe(dest) || $('#titre-dossier');
    envolerComptoir(cible);
    var crees = locaux.map(function (it) { var f = { type: 'fichier', nom: nomLibre(dest, it.nom), taille: it.taille, modifie: new Date().toISOString(), auteur: 'u1' }; dest.enfants.push(f); reindexer(f, cheminDans(dest, f.nom)); return f; });
    var ok = true;
    if (serveur.length) ok = mode === 'copier' ? copierVers(serveur, dest) : deplacer(serveur, dest, { silencieux: true });
    if (!serveur.length || !ok) {
      apresModif();
      if (crees.length) toast(pluriel(crees.length, 'fichier envoyé', 'fichiers envoyés') + ' dans « ' + esc(nomAffiche(dest)) + ' »', { icone: 'envoi', annuler: function () { crees.forEach(function (f) { var i = dest.enfants.indexOf(f); if (i >= 0) dest.enfants.splice(i, 1); }); etat.comptoir = avant; apresModif(); } });
    }
    ajouterHistorique({ id: 'h' + (idSeq++), quand: Date.now(), type: 'range', icone: mode === 'copier' ? 'copier' : 'deplacer', titre: libelleLot(items), quoi: (mode === 'copier' ? 'Copié dans ' : 'Rangé dans ') + '<strong>' + esc(nomAffiche(dest)) + '</strong>', items: items });
    rendreHistorique();
  }

  function actionComptoir(a) {
    var items = lotCourant();
    if (a !== 'lien' && a !== 'transfert' && !items.length) { toast('Le comptoir est vide : posez-y des fichiers (glisser, ou touche C)', { icone: 'info' }); return; }
    if (a === 'lien') ouvrirDepliant('lien');
    else if (a === 'transfert') ouvrirDepliant('transfert');
    else if (a === 'zip') zipper();
    else if (a === 'telecharger') telecharger(items.filter(function (it) { return !it.local; }).map(function (it) { return it.noeud; }));
    else if (a === 'deplacer' || a === 'copier') choisirDossier(a === 'copier' ? 'Copier ' + libelleLot(items) + ' vers…' : 'Déplacer ' + libelleLot(items) + ' vers…', a === 'copier' ? 'Copier ici' : 'Déplacer ici', function (d) { rangerComptoir(a, d); });
    else if (a === 'selectionner') {
      var serveur = items.filter(function (it) { return !it.local; });
      if (!serveur.length) return;
      var dossier = parentChemin(serveur[0].noeud.chemin);
      var memes = serveur.filter(function (it) { return parentChemin(it.noeud.chemin) === dossier; }).map(function (it) { return it.noeud; });
      aller(dossier, { focus: memes[0], selection: memes });
    }
  }

  /* ===========================================================================
     HISTORIQUE « Refilé récemment »
     =========================================================================== */
  function historiqueInitial() {
    var l = [];
    R.partages.forEach(function (p) {
      var n = R.trouver(p.cible); var auteur = R.utilisateur(p.auteur);
      l.push({ id: 'h-' + p.id, quand: Date.parse(p.cree), type: 'lien', partage: p, titre: p.cible.split('/').pop(), items: n ? [{ id: 'x' + p.id, noeud: n }] : [], lien: urlLien(p.jeton), auteur: auteur, inactif: !p.actif });
    });
    R.transferts.forEach(function (t) {
      l.push({ id: 'h-' + t.id, quand: Date.parse(t.cree), type: 'transfert', transfert: t, titre: t.titre, items: [], lien: urlLien(t.jeton, 't'), auteur: R.utilisateur(t.auteur), inactif: Date.parse(t.expire) < R.maintenant });
    });
    return l.sort(function (a, b) { return b.quand - a.quand; });
  }
  function rendreHistorique(cible) {
    var zones = cible ? [cible] : [$('#historique'), $('#histo-mobile')].filter(Boolean);
    var groupes = [['Aujourd\'hui', 24 * 3600e3], ['Cette semaine', 7 * 24 * 3600e3], ['Plus tôt', Infinity]];
    var maintenant = Date.now();
    var h = '<div class="histo-tete"><h2 id="titre-historique">Refilé récemment</h2><button class="btn btn-s btn-fantome" data-depliant="lien">Tout voir</button></div>' +
      '<p class="histo-sous">' + pluriel(R.partages.filter(function (p) { return p.actif; }).length, 'lien actif', 'liens actifs') + ' · ' + pluriel(R.transferts.length, 'transfert') + '</p>';
    var gi = -1;
    etat.historique.slice(0, 14).forEach(function (e) {
      var age = maintenant - e.quand, g = groupes.findIndex(function (x) { return age < x[1]; });
      if (g !== gi) { gi = g; h += '<p class="histo-groupe">' + groupes[g][0] + '</p>'; }
      var icone, quoi, meta = [];
      if (e.type === 'lien') {
        var p = e.partage;
        icone = '<span class="histo-ico">' + ico('lien') + '</span>';
        quoi = 'Lien' + (p ? ' par <strong>' + esc(p.auteur === 'u1' ? 'vous' : e.auteur.nom.split(' ')[0]) + '</strong>' : ' créé');
        if (p) {
          meta.push(ico('oeil') + p.vues + ' vues');
          meta.push(ico('telecharger') + p.telechargements + (p.maxTelechargements ? '/' + p.maxTelechargements : ''));
          if (p.motDePasse) meta.push(ico('cadenas') + 'protégé');
          if (!p.actif) meta.push('<span class="expire">' + (p.expire && Date.parse(p.expire) < maintenant ? 'expiré' : 'révoqué') + '</span>');
          else if (p.expire) meta.push(ico('horloge') + 'expire ' + esc(F.date(p.expire)));
        } else if (e.meta) meta.push(e.meta);
      } else if (e.type === 'transfert') {
        var t = e.transfert;
        icone = e.personne ? avatarPersonne(e.personne, 'histo-ico') : '<span class="histo-ico transfert">' + ico('envoyer') + '</span>';
        quoi = 'Transfert' + (e.personne ? ' à <strong>' + esc(e.personne.nom) + '</strong>' : t && t.destinataires.length ? ' à <strong>' + esc(t.destinataires[0].split('@')[0]) + '</strong>' + (t.destinataires.length > 1 ? ' +' + (t.destinataires.length - 1) : '') : ' par lien');
        if (t) { meta.push(F.taille(t.fichiers.reduce(function (s, f) { return s + f.taille; }, 0))); meta.push(ico('telecharger') + t.telechargements); meta.push(Date.parse(t.expire) < maintenant ? '<span class="expire">expiré</span>' : ico('horloge') + 'expire ' + esc(F.date(t.expire))); }
        else meta.push(ico('email') + 'e-mail envoyé');
      } else if (e.type === 'personne') {
        icone = avatarPersonne(e.personne, 'histo-ico');
        quoi = 'Partagé avec <strong>' + esc(e.personne.type === 'groupe' ? e.personne.court : e.personne.nom) + '</strong>';
        meta.push(ico('utilisateur') + (e.personne.type === 'groupe' ? e.personne.membres + ' membres' : 'lecture'));
      } else {
        icone = '<span class="histo-ico range">' + ico(e.icone || 'dossier') + '</span>';
        quoi = e.quoi;
      }
      meta.unshift(esc(F.date(new Date(e.quand).toISOString())));
      var actions = '';
      if (e.lien && !e.inactif) actions += '<button class="btn btn-s" data-copier-lien="' + esc(e.lien) + '">' + ico('copier', 'ico-s') + 'Copier</button>';
      if (e.items && e.items.length && e.items.every(function (it) { return it.local || R.trouver(it.noeud.chemin) === it.noeud; })) actions += '<button class="btn btn-s" data-reposer="' + e.id + '">' + ico('comptoir', 'ico-s') + 'Reposer</button>';
      if (e.transfert && e.transfert.id === 't1') actions += '<button class="btn btn-s" data-voir-public="t1">' + ico('oeil', 'ico-s') + 'Page</button>';
      h += '<article class="histo-el' + (e.inactif ? ' inactif' : '') + (e.arrive ? ' arrive' : '') + '" aria-label="' + esc(e.titre) + '">' + icone +
        '<div style="min-width:0"><p class="histo-quoi">' + quoi + '</p><p class="histo-titre">' + esc(e.titre) + '</p><p class="histo-meta">' + meta.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</p>' +
        (actions ? '<div class="histo-actions">' + actions + '</div>' : '') + '</div></article>';
    });
    zones.forEach(function (z) { z.innerHTML = h; if (z.id === 'histo-mobile') { var t = z.querySelector('h2'); if (t) t.removeAttribute('id'); } });
    etat.historique.forEach(function (e) { e.arrive = false; });
  }
  var _unshift = Array.prototype.unshift;
  function ajouterHistorique(e) { e.arrive = true; _unshift.call(etat.historique, e); }

  /* ===========================================================================
     COMPTOIR DÉPLIÉ : lien de partage, transfert, File-moi
     =========================================================================== */
  var dep = { onglet: 'lien', lot: [], lien: null, opts: null, envoi: null };
  function ouvrirDepliant(onglet, o) {
    o = o || {};
    var dlg = $('#depliant');
    var origine = document.activeElement;
    dep.onglet = onglet || 'lien';
    dep.lot = lotCourant();
    dep.lien = null;
    dep.lotDirect = false;
    dep.opts = { expire: '7j', date: '', mdp: false, motDePasse: '', max: null, apercu: true, note: '' };
    if (!dlg.open) {
      dlg.innerHTML = '<div class="depliant-boite"><div class="depliant-tete"><span class="poignee" aria-hidden="true"></span>' +
        '<h2 id="depliant-titre">' + ico('comptoir') + 'Refiler</h2>' +
        '<div class="onglets" role="tablist" aria-label="Façon de refiler">' +
        '<button role="tab" id="og-lien" data-onglet="lien" aria-controls="depliant-corps">' + ico('lien') + 'Lien</button>' +
        '<button role="tab" id="og-transfert" data-onglet="transfert" aria-controls="depliant-corps">' + ico('envoyer') + 'Transfert</button>' +
        '<button role="tab" id="og-filemoi" data-onglet="filemoi" aria-controls="depliant-corps">' + ico('boite') + 'File-moi</button></div>' +
        '<button class="btn-icone depliant-fermer" data-fermer aria-label="Replier le comptoir (Échap)">' + ico('chevron-b') + '</button></div>' +
        '<div class="depliant-corps" id="depliant-corps" role="tabpanel" tabindex="-1"></div></div>';
      ouvrirDialogue(dlg, origine);
    }
    rendreOngletDepliant(o);
  }
  function rendreOngletDepliant(o) {
    o = o || {};
    $$('#depliant [role="tab"]').forEach(function (t) {
      var s = t.dataset.onglet === dep.onglet;
      t.setAttribute('aria-selected', s); t.tabIndex = s ? 0 : -1;
    });
    var corps = $('#depliant-corps');
    corps.setAttribute('aria-labelledby', 'og-' + dep.onglet);
    if (dep.onglet === 'lien') corps.innerHTML = htmlOngletLien();
    else if (dep.onglet === 'transfert') corps.innerHTML = htmlOngletTransfert();
    else corps.innerHTML = htmlOngletFilemoi();
    if (dep.onglet === 'lien') { if (!dep.lien) genererLien(true); majLien(); setTimeout(function () { var b = $('#btn-copier-lien'); if (b) b.focus(); }, 30); }
    if (dep.onglet === 'transfert') {
      rendreFichiersEnvoi(); demarrerEnvoi();
      setTimeout(function () { var f = o.focusEmail ? $('#tr-email') : $('#tr-titre'); if (f) f.focus(); }, 30);
    }
    if (dep.onglet === 'filemoi') setTimeout(function () { var f = $('#fm-titre'); if (f) f.focus(); }, 30);
  }
  function htmlLot(items, titre) {
    var total = items.reduce(function (s, it) { return s + itemTaille(it); }, 0);
    if (!items.length) return '<p class="panneau-titre">' + titre + '</p><div class="lot-vide">' + ico('comptoir') + '<p>Le comptoir est vide.</p><p>Fermez ce panneau, posez des fichiers (touche <kbd>C</kbd>) puis revenez.</p></div>';
    return '<p class="panneau-titre">' + titre + '<span class="compte">' + pluriel(items.length, 'élément') + '</span></p><div class="lot">' +
      items.map(function (it, i) { return '<div class="lot-el" style="--i:' + i + '">' + itemVignette(it) + '<div class="t"><b>' + esc(itemNom(it)) + '</b><small>' + F.taille(itemTaille(it)) + ' · ' + esc(it.local ? 'depuis votre appareil' : nomCheminAffiche(parentChemin(it.noeud.chemin))) + '</small></div></div>'; }).join('') +
      '</div><p class="lot-total"><span>Total</span><strong>' + F.taille(total) + '</strong></p>';
  }

  /* --- Onglet Lien --- */
  function genererLien(silencieux) {
    dep.lien = jeton();
    if (!silencieux) { majLien(); annoncer('Nouveau lien généré'); }
  }
  function htmlOngletLien() {
    var o = dep.opts, locaux = dep.lot.some(function (it) { return it.local; });
    var presets = [['1j', '1 jour'], ['7j', '7 jours'], ['30j', '30 jours'], ['jamais', 'Jamais'], ['date', 'Date…']];
    var h = '<div class="depliant-grille"><div>' + htmlLot(dep.lot, 'Ce que vous refilez') +
      (locaux ? '<p class="histo-sous" style="margin-top:12px">Les fichiers de votre appareil seront envoyés sur LaTour avant d\'être partagés.</p>' : '<p class="histo-sous" style="margin-top:12px">Aucune copie : le lien pointe vers les fichiers déjà sur LaTour.</p>') + '</div>';
    h += '<div><p class="panneau-titre">Votre lien</p>' +
      '<div class="lien-boite"><code id="lien-texte" aria-live="polite"></code>' +
      '<button class="btn-icone" id="btn-regenerer" aria-label="Générer un autre lien">' + ico('regenerer') + '</button>' +
      '<button class="btn btn-accent btn-copier" id="btn-copier-lien" ' + (dep.lot.length ? '' : 'disabled') + '><span class="etat-copie">' + ico('copier') + 'Copier</span><span class="etat-ok" aria-hidden="true">' + ico('coche') + 'Copié</span></button></div>' +
      '<p class="histo-sous" style="margin:8px 0 22px">Jeton aléatoire de 128 bits, impossible à deviner.</p>' +
      '<div class="champ"><span class="etiquette" id="et-expire">' + ico('horloge', 'ico-s') + 'Expiration</span><div class="puces" role="radiogroup" aria-labelledby="et-expire">' +
      presets.map(function (p) { return '<button class="puce" role="radio" data-expire="' + p[0] + '" aria-checked="' + (o.expire === p[0]) + '" tabindex="' + (o.expire === p[0] ? 0 : -1) + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      (o.expire === 'date' ? '<div class="repli-in"><label class="vh" for="lien-date">Date d\'expiration</label><input class="entree" type="date" id="lien-date" value="' + esc(o.date) + '" min="' + new Date().toISOString().slice(0, 10) + '"></div>' : '') +
      '<span class="aide-champ" id="expire-texte"></span></div>' +
      '<div class="ligne-option"><span class="t"><b id="et-mdp">Mot de passe</b><small>Demandé avant tout téléchargement</small></span><button class="interrupteur" role="switch" id="sw-mdp" aria-labelledby="et-mdp" aria-checked="' + o.mdp + '"></button></div>' +
      (o.mdp ? '<div class="champ repli-in"><label for="lien-mdp" class="vh">Mot de passe du lien</label><input class="entree" id="lien-mdp" type="text" autocomplete="off" placeholder="Choisissez un mot de passe" value="' + esc(o.motDePasse) + '"></div>' : '') +
      '<div class="ligne-option"><span class="t"><b id="et-max">Téléchargements maximum</b><small>' + (o.max ? 'Le lien se ferme après ' + pluriel(o.max, 'téléchargement') : 'Illimité') + '</small></span><span class="compteur" role="group" aria-labelledby="et-max"><button data-max="-1" aria-label="Moins">' + ico('chevron-g', 'ico-s') + '</button><output aria-live="polite">' + (o.max || '∞') + '</output><button data-max="1" aria-label="Plus">' + ico('chevron-d', 'ico-s') + '</button></span></div>' +
      '<div class="ligne-option"><span class="t"><b id="et-apercu">Aperçu dans le navigateur</b><small>Le destinataire voit les photos sans télécharger</small></span><button class="interrupteur" role="switch" id="sw-apercu" aria-labelledby="et-apercu" aria-checked="' + o.apercu + '"></button></div>' +
      '<div class="ligne-option" style="flex-wrap:wrap"><span class="t"><b>Envoyer le lien à</b><small>Un clic sur une personne lui partage le lot</small></span><div class="menu-personnes" style="padding:0">' +
      PERSONNES.slice(0, 7).map(function (p) { return '<button data-personne-lien="' + p.id + '" aria-label="Envoyer à ' + esc(p.nom) + '" title="' + esc(p.nom) + '">' + avatarPersonne(p) + '</button>'; }).join('') + '</div></div>' +
      '<div style="display:flex;gap:8px;margin-top:18px;flex-wrap:wrap;align-items:center"><button class="btn btn-accent btn-l" id="btn-creer-lien" ' + (dep.lot.length ? '' : 'disabled') + '>' + ico('coche') + 'Enregistrer le lien</button><button class="btn btn-l" id="btn-voir-public">' + ico('oeil') + 'Vue destinataire</button><span id="lien-etat"></span></div></div>';
    // QR + liens existants
    h += '<div><p class="panneau-titre">QR code</p><div class="qr-boite" id="qr-boite"></div>' +
      '<p class="panneau-titre" style="margin-top:26px">Liens existants<span class="compte">' + R.partages.filter(function (p) { return p.actif; }).length + ' actifs</span></p><div class="partages-liste" style="margin-top:0">' + htmlPartagesExistants() + '</div></div></div>';
    return h;
  }
  function htmlPartagesExistants() {
    var l = R.partages.slice().sort(function (a, b) { return (b.actif - a.actif) || Date.parse(b.cree) - Date.parse(a.cree); });
    if (!l.length) return '<div class="lot-vide">Aucun lien pour l\'instant. Le premier sera le bon.</div>';
    return l.map(function (p) {
      var n = R.trouver(p.cible) || { type: p.type, nom: p.cible.split('/').pop(), chemin: p.cible };
      var expire = p.expire && Date.parse(p.expire) < R.maintenant;
      return '<div class="partage-el' + (p.actif ? '' : ' revoque') + '" data-partage="' + p.id + '">' + vignette(n) +
        '<div style="min-width:0"><b>' + esc(n.nom) + '</b><small>' + (p.actif ? (p.expire ? 'expire ' + esc(F.date(p.expire)) : 'sans expiration') + ' · ' + p.telechargements + (p.maxTelechargements ? '/' + p.maxTelechargements : '') + ' tél.' + (p.motDePasse ? ' · protégé' : '') : expire ? 'Expiré' : 'Révoqué') + '</small></div>' +
        (p.actif ? '<button class="btn btn-s btn-danger" data-revoquer="' + p.id + '" aria-label="Révoquer le lien vers ' + esc(n.nom) + '">Révoquer</button>' : '<span class="pastille neutre">inactif</span>') + '</div>';
    }).join('');
  }
  function dateExpiration() {
    var o = dep.opts, J = 864e5;
    if (o.expire === 'jamais') return null;
    if (o.expire === 'date') return o.date ? new Date(o.date + 'T23:59:00') : null;
    return new Date(Date.now() + { '1j': 1, '7j': 7, '30j': 30 }[o.expire] * J);
  }
  function majLien() {
    var t = $('#lien-texte'); if (!t) return;
    var url = urlLien(dep.lien);
    t.innerHTML = esc(R.serveur.url.replace('https://', '')) + '/r/<span class="jeton">' + esc(dep.lien) + '</span>';
    t.title = url;
    var qr = $('#qr-boite');
    if (qr) qr.innerHTML = window.QR.svg(url, { marge: 2, classe: 'qr' }) + '<small>Scannez pour ouvrir le lien sur un téléphone</small>';
    var d = dateExpiration(), e = $('#expire-texte');
    if (e) e.textContent = d ? 'Le lien cessera de fonctionner le ' + F.dateLongue(d.toISOString()) + '.' : dep.opts.expire === 'date' ? 'Choisissez une date.' : 'Le lien restera actif jusqu\'à révocation.';
  }
  function creerLien() {
    if (!dep.lot.length) return;
    var o = dep.opts;
    if (o.mdp && !o.motDePasse.trim()) {
      var c = $('#lien-mdp'); if (c) { c.classList.add('erreur'); c.focus(); }
      $('#lien-etat').innerHTML = '<span class="message-erreur" role="alert">' + ico('alerte') + 'Choisissez un mot de passe</span>';
      return;
    }
    var serveur = dep.lot.filter(function (it) { return !it.local; });
    var cible = serveur.length === 1 && dep.lot.length === 1 ? serveur[0].noeud.chemin : (serveur[0] ? parentChemin(serveur[0].noeud.chemin) : '/');
    var d = dateExpiration();
    var p = { id: 'p' + (idSeq++), jeton: dep.lien, cible: cible, type: dep.lot.length === 1 && serveur[0] ? serveur[0].noeud.type : 'dossier', auteur: 'u1', cree: new Date().toISOString(), expire: d ? d.toISOString() : null, motDePasse: o.mdp, maxTelechargements: o.max, telechargements: 0, vues: 0, actif: true, note: '' };
    R.partages.unshift(p);
    var entree = { id: 'h' + (idSeq++), quand: Date.now(), type: 'lien', partage: p, titre: libelleLot(dep.lot), items: dep.lot.slice(), lien: urlLien(dep.lien), auteur: R.moi };
    ajouterHistorique(entree);
    rendreHistorique(); rendreLieux();
    $('#lien-etat').innerHTML = '<span class="enregistre" role="status">' + ico('coche', 'ico-s') + 'Lien enregistré et copié</span>';
    copier(urlLien(dep.lien));
    var liste = $('#depliant .partages-liste'); if (liste) liste.innerHTML = htmlPartagesExistants();
    if (etat.comptoir.length && !dep.lotDirect) { etat.comptoir = []; rendreComptoir(); }
    var lotAvant = dep.lot.slice();
    toast('Lien créé pour ' + esc(libelleLot(lotAvant)), { icone: 'lien', sous: 'Copié dans le presse-papiers.' + (dep.lotDirect ? '' : ' Le comptoir est libéré.'), annuler: function () {
      var i = R.partages.indexOf(p); if (i >= 0) R.partages.splice(i, 1);
      etat.historique = etat.historique.filter(function (h) { return h !== entree; });
      etat.comptoir = lotAvant.filter(function (it) { return it.local || R.trouver(it.noeud.chemin) === it.noeud; });
      rendreComptoir(); rendreHistorique(); rendreLieux();
      var liste2 = $('#depliant .partages-liste'); if (liste2) liste2.innerHTML = htmlPartagesExistants();
    } });
    genererLien(true);
  }
  function revoquer(id) {
    var p = R.partages.find(function (x) { return x.id === id; }); if (!p) return;
    p.actif = false;
    var maj = function () { var l = $('#depliant .partages-liste'); if (l) l.innerHTML = htmlPartagesExistants(); etat.historique.forEach(function (h) { if (h.partage === p) h.inactif = !p.actif; }); rendreHistorique(); rendreLieux(); };
    maj();
    toast('Lien vers « ' + esc(p.cible.split('/').pop()) + ' » révoqué', { icone: 'lien', sous: 'Il ne fonctionne plus, immédiatement', annuler: function () { p.actif = true; maj(); } });
  }

  /* --- Onglet Transfert (upload simulé, façon WeTransfer) --- */
  function preparerEnvoi() {
    if (dep.envoi && dep.envoi.etat !== 'fini') {
      // Ajoute au transfert en cours ce qui vient d'être posé
      return;
    }
    var fichiers = dep.lot.map(function (it) {
      var taille = itemTaille(it);
      var morceau = Math.max(256 * Ko, Math.ceil(taille / 120));
      return { nom: itemNom(it), taille: taille, envoye: it.local ? 0 : taille, serveur: !it.local, morceaux: Math.max(1, Math.ceil(taille / morceau)), pause: false, coupure: false, repris: false, item: it };
    });
    dep.envoi = { fichiers: fichiers, etat: 'envoi', pause: false, debit: 0, dernier: 0, rafId: null, emails: [], titre: '', message: '' };
  }
  function ajouterAuTransfert(fileList) {
    if (!dep.envoi) preparerEnvoi();
    if (dep.envoi.etat === 'fini') { dep.envoi = null; dep.lot = []; preparerEnvoi(); }
    Array.prototype.forEach.call(fileList, function (f) {
      var taille = f.size != null ? f.size : f.taille;
      var morceau = Math.max(256 * Ko, Math.ceil(taille / 120));
      dep.envoi.fichiers.push({ nom: f.name || f.nom, taille: taille, envoye: 0, serveur: false, morceaux: Math.max(1, Math.ceil(taille / morceau)), pause: false });
    });
    dep.envoi.etat = 'envoi';
    if (dep.onglet === 'transfert' && $('#depliant').open) { rendreFichiersEnvoi(); demarrerEnvoi(); }
    annoncer(pluriel(fileList.length, 'fichier ajouté', 'fichiers ajoutés') + ' au transfert');
  }
  function htmlOngletTransfert() {
    preparerEnvoi();
    var e = dep.envoi;
    if (e.etat === 'fini') return htmlFinTransfert();
    var h = '<div class="depliant-grille"><div><p class="panneau-titre">Fichiers<span class="compte" id="tr-compte"></span></p>' +
      '<div class="zone-ajout" id="zone-ajout">' + ico('envoi') + '<strong>Glissez des fichiers ici</strong><span>ou</span><button class="btn btn-s" id="btn-ajouter-fichiers">' + ico('plus', 'ico-s') + 'Ajouter des fichiers</button></div>' +
      '<div class="envoi-liste" id="envoi-liste" aria-live="off"></div></div>';
    h += '<div><p class="panneau-titre">Message</p>' +
      '<div class="champ"><label for="tr-email">Destinataires</label><div class="puces-email" id="puces-email">' + e.emails.map(htmlPuceEmail).join('') + '<input id="tr-email" type="email" placeholder="adresse@exemple.fr, puis Entrée" autocomplete="off" aria-describedby="tr-email-aide"></div><span class="aide-champ" id="tr-email-aide">Chaque destinataire reçoit un e-mail avec le lien. Laissez vide pour obtenir seulement le lien.</span></div>' +
      '<div class="champ"><label for="tr-titre">Titre</label><input class="entree" id="tr-titre" value="' + esc(e.titre) + '" placeholder="Rushs du tournage, photos du week-end…"></div>' +
      '<div class="champ"><label for="tr-message">Petit mot</label><textarea class="entree" id="tr-message" rows="3" placeholder="Salut ! Voici les fichiers…">' + esc(e.message) + '</textarea></div>' +
      '<div class="ligne-option"><span class="t"><b>Expiration</b><small>Le transfert disparaît après 7 jours</small></span><span class="pastille accent">' + ico('horloge') + '7 jours</span></div>' +
      '<div class="ligne-option"><span class="t"><b id="et-tr-mdp">Protéger par mot de passe</b><small>À communiquer séparément</small></span><button class="interrupteur" role="switch" id="sw-tr-mdp" aria-labelledby="et-tr-mdp" aria-checked="false"></button></div>' +
      '<div style="display:flex;gap:8px;margin-top:16px;align-items:center;flex-wrap:wrap"><button class="btn btn-accent btn-l" id="btn-envoyer-transfert">' + ico('envoyer') + '<span id="txt-envoyer">Refiler</span></button><span id="tr-etat" class="aide-champ"></span></div></div>';
    h += '<div><p class="panneau-titre">Progression</p><div class="global" id="global" aria-live="polite"></div>' +
      '<p class="histo-sous" style="margin-top:14px">Envoi par morceaux : si la connexion saute, Refile reprend au dernier morceau reçu, sans tout renvoyer.</p></div></div>';
    return h;
  }
  function htmlPuceEmail(m) {
    var ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m);
    return '<span class="email-puce' + (ok ? '' : ' invalide') + '">' + esc(m) + '<button data-retirer-email="' + esc(m) + '" aria-label="Retirer ' + esc(m) + '">' + ico('croix') + '</button></span>';
  }
  function rendreFichiersEnvoi() {
    var l = $('#envoi-liste'); if (!l) return;
    l.innerHTML = dep.envoi.fichiers.map(function (f, i) {
      return '<div class="envoi-el" data-f="' + i + '">' + vignetteLocale(f) + '<b>' + esc(f.nom) + '</b>' +
        '<span class="gestes">' + (f.serveur ? '' : '<button class="btn-icone" data-pause-f="' + i + '" aria-label="' + (f.pause ? 'Reprendre ' : 'Mettre en pause ') + esc(f.nom) + '">' + ico(f.pause ? 'lecture' : 'pause', f.pause ? 'plein' : '') + '</button>') + '<button class="btn-icone" data-retirer-f="' + i + '" aria-label="Retirer ' + esc(f.nom) + ' du transfert">' + ico('croix') + '</button></span>' +
        '<small></small><span class="barre-p"><i></i></span></div>';
    }).join('');
    majEnvoi();
  }
  function texteFichier(f) {
    if (f.serveur) return { t: F.taille(f.taille) + ' · déjà sur LaTour, aucun envoi', c: 'ok' };
    if (f.envoye >= f.taille) return { t: F.taille(f.taille) + ' · envoyé', c: 'ok' };
    if (f.coupure) return { t: 'Connexion perdue… nouvelle tentative', c: 'alerte' };
    var m = Math.floor(f.envoye / f.taille * f.morceaux);
    if (f.repris && performance.now() - f.repris < 2600) return { t: 'Morceau ' + (m + 1) + '/' + f.morceaux + ' repris', c: 'alerte' };
    if (f.pause) return { t: 'En pause · ' + F.taille(f.envoye) + ' sur ' + F.taille(f.taille), c: '' };
    return { t: F.taille(f.envoye) + ' sur ' + F.taille(f.taille) + ' · morceau ' + (m + 1) + '/' + f.morceaux, c: '' };
  }
  function majEnvoi() {
    var e = dep.envoi; if (!e) return;
    var total = 0, envoye = 0, aEnvoyer = 0, resteEnvoi = 0;
    e.fichiers.forEach(function (f, i) {
      total += f.taille; envoye += Math.min(f.envoye, f.taille);
      if (!f.serveur) { aEnvoyer += f.taille; resteEnvoi += f.taille - f.envoye; }
      var el = document.querySelector('.envoi-el[data-f="' + i + '"]');
      if (el) {
        var tx = texteFichier(f), s = el.querySelector('small');
        s.textContent = tx.t; s.className = tx.c;
        el.querySelector('.barre-p i').style.transform = 'scaleX(' + (f.envoye / Math.max(1, f.taille)).toFixed(4) + ')';
        el.classList.toggle('coupure', !!f.coupure); el.classList.toggle('fini', f.envoye >= f.taille);
      }
    });
    var p = total ? envoye / total : 0;
    var g = $('#global');
    if (g) {
      var circ = 2 * Math.PI * 42;
      var reste = e.debit > 0 ? resteEnvoi / e.debit : 0;
      var fini = resteEnvoi <= 0;
      if (!g.firstChild) g.innerHTML = '<div class="anneau"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="fond-a" cx="50" cy="50" r="42"/><circle class="val-a" cx="50" cy="50" r="42" stroke-dasharray="' + circ.toFixed(1) + '"/></svg><b></b></div><div class="global-stats"></div>';
      // L'anneau tourne via stroke-dashoffset sur un petit élément SVG (pas de mise en page)
      g.querySelector('.val-a').style.strokeDashoffset = (circ * (1 - p)).toFixed(1);
      g.querySelector('b').textContent = Math.floor(p * 100) + ' %';
      g.querySelector('.global-stats').innerHTML = (!e.fichiers.length ? '<strong>Aucun fichier</strong>Ajoutez des fichiers pour commencer.' :
        '<strong>' + (fini ? 'Tout est prêt' : e.pause ? 'En pause' : 'Envoi en cours…') + '</strong>' +
        '<span>' + F.taille(envoye) + ' sur ' + F.taille(total) + '</span>' +
        (!fini ? '<span>' + (e.pause ? 'débit : en attente' : F.taille(e.debit) + '/s') + ' · ' + (e.pause || !e.debit ? 'temps restant inconnu' : 'encore ' + dureeLisible(reste)) + '</span>' : '<span>' + pluriel(e.fichiers.length, 'fichier prêt', 'fichiers prêts') + ' à refiler</span>') +
        '<div class="global-gestes">' + (!fini ? '<button class="btn btn-s" id="btn-pause-tout">' + ico(e.pause ? 'lecture' : 'pause', 'ico-s' + (e.pause ? ' plein' : '')) + (e.pause ? 'Reprendre' : 'Tout mettre en pause') + '</button><button class="btn btn-s" id="btn-coupure">' + ico('alerte', 'ico-s') + 'Simuler une coupure</button>' : '') + '</div>');
      g.setAttribute('aria-label', 'Progression globale ' + Math.floor(p * 100) + ' pour cent');
    }
    var c = $('#tr-compte'); if (c) c.textContent = pluriel(e.fichiers.length, 'fichier') + ' · ' + F.taille(total);
    var b = $('#txt-envoyer'); if (b) b.textContent = resteEnvoi > 0 ? 'Refiler dès que c\'est prêt' : 'Refiler';
  }
  function dureeLisible(s) {
    if (s < 60) return Math.max(1, Math.round(s)) + ' s';
    if (s < 3600) return Math.floor(s / 60) + ' min ' + String(Math.round(s % 60)).padStart(2, '0') + ' s';
    return Math.floor(s / 3600) + ' h ' + Math.round((s % 3600) / 60) + ' min';
  }
  /* Boucle requestAnimationFrame : ne tourne que pendant l'envoi */
  function demarrerEnvoi() {
    var e = dep.envoi; if (!e || e.rafId || e.pause) return;
    if (!e.fichiers.some(function (f) { return f.envoye < f.taille; })) { majEnvoi(); return; }
    e.dernier = performance.now();
    var dernierTexte = 0;
    var pas = function (now) {
      var dt = Math.min(.1, (now - e.dernier) / 1000); e.dernier = now;
      if (!$('#depliant').open || dep.onglet !== 'transfert' || e.pause) { e.rafId = null; e.debit = 0; majEnvoi(); return; }
      // Débit simulé autour de 42 Mo/s, fluctuant
      var debit = (36 + 14 * Math.sin(now / 900) + 6 * Math.sin(now / 237)) * Mo;
      var actif = e.fichiers.find(function (f) { return !f.serveur && !f.pause && f.envoye < f.taille; });
      if (!actif) { e.rafId = null; e.debit = 0; majEnvoi(); if (e.envoiDemande) finaliserTransfert(); return; }
      if (actif.coupure) {
        e.debit = 0;
        if (now - actif.coupure > 1700) {
          actif.coupure = false; actif.repris = now;
          var m = Math.floor(actif.envoye / actif.taille * actif.morceaux);
          annoncer('Connexion rétablie : morceau ' + (m + 1) + ' sur ' + actif.morceaux + ' repris');
        }
      } else {
        e.debit = e.debit ? e.debit * .9 + debit * .1 : debit;
        // Le premier gros fichier subit une coupure simulée vers le morceau 37
        var mo = actif.taille / actif.morceaux;
        if (!e.coupureFaite && actif.morceaux >= 60 && actif.envoye >= 36 * mo) { e.coupureFaite = true; actif.coupure = now; annoncer('Connexion perdue, reprise automatique'); }
        else actif.envoye = Math.min(actif.taille, actif.envoye + debit * dt * (actif.taille > Go ? 6 : 1.4));
      }
      if (now - dernierTexte > 120) { dernierTexte = now; majEnvoi(); }
      e.rafId = requestAnimationFrame(pas);
    };
    e.rafId = requestAnimationFrame(pas);
  }
  function finaliserTransfert() {
    var e = dep.envoi;
    if (!e.fichiers.length) { $('#tr-etat').textContent = 'Ajoutez au moins un fichier.'; return; }
    var invalides = e.emails.filter(function (m) { return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m); });
    if (invalides.length) { $('#tr-etat').innerHTML = '<span class="message-erreur" role="alert">' + ico('alerte') + 'Adresse invalide : ' + esc(invalides[0]) + '</span>'; return; }
    if (e.fichiers.some(function (f) { return f.envoye < f.taille; })) {
      e.envoiDemande = true;
      $('#tr-etat').textContent = 'C\'est noté : le transfert partira dès la fin de l\'envoi.';
      return;
    }
    e.etat = 'fini'; e.jeton = jeton();
    var t = { id: 't' + (idSeq++), jeton: e.jeton, titre: e.titre || (e.fichiers.length === 1 ? e.fichiers[0].nom : pluriel(e.fichiers.length, 'fichier')), message: e.message, auteur: 'u1', destinataires: e.emails.slice(), cree: new Date().toISOString(), expire: new Date(Date.now() + 7 * 864e5).toISOString(), motDePasse: false, maxTelechargements: null, telechargements: 0, fichiers: e.fichiers.map(function (f) { return { nom: f.nom, taille: f.taille }; }) };
    R.transferts.unshift(t); e.transfert = t;
    ajouterHistorique({ id: 'h' + (idSeq++), quand: Date.now(), type: 'transfert', transfert: t, titre: t.titre, items: [], lien: urlLien(t.jeton, 't') });
    if (etat.comptoir.length && !dep.lotDirect) { etat.comptoir = []; rendreComptoir(); }
    rendreHistorique(); rendreLieux();
    $('#depliant-corps').innerHTML = htmlFinTransfert();
    var c = $('#btn-copier-tr'); if (c) c.focus();
    annoncer('Transfert prêt. ' + (t.destinataires.length ? 'E-mail envoyé à ' + pluriel(t.destinataires.length, 'destinataire') : 'Lien prêt à copier'));
  }
  function htmlFinTransfert() {
    var e = dep.envoi, t = e.transfert, url = urlLien(e.jeton, 't');
    return '<div class="depliant-grille"><div>' + '<p class="panneau-titre">Transféré</p><div class="lot">' + t.fichiers.map(function (f, i) { return '<div class="lot-el" style="--i:' + i + '">' + vignetteLocale(f) + '<div class="t"><b>' + esc(f.nom) + '</b><small>' + F.taille(f.taille) + '</small></div></div>'; }).join('') + '</div></div>' +
      '<div class="fin-transfert"><span class="fin-badge">' + ico('coche') + '</span><h3>C\'est refilé !</h3>' +
      '<p class="histo-sous">' + (t.destinataires.length ? 'Un e-mail est parti vers ' + t.destinataires.map(esc).join(', ') + '.' : 'Copiez le lien et envoyez-le où vous voulez.') + ' Il expire ' + esc(F.date(t.expire)) + '.</p>' +
      '<div class="lien-boite" style="width:100%;max-width:520px"><code>' + esc(url.replace('https://', '')) + '</code><button class="btn btn-accent btn-copier" id="btn-copier-tr" data-url="' + esc(url) + '"><span class="etat-copie">' + ico('copier') + 'Copier</span><span class="etat-ok" aria-hidden="true">' + ico('coche') + 'Copié</span></button></div>' +
      (t.message ? '<blockquote class="pub-mot" style="rotate:0deg;margin:0">' + esc(t.message) + '</blockquote>' : '') +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button class="btn" id="btn-nouveau-transfert">' + ico('plus') + 'Nouveau transfert</button><button class="btn" data-voir-public="dernier">' + ico('oeil') + 'Voir la page du destinataire</button></div></div>' +
      '<div><p class="panneau-titre">QR code</p><div class="qr-boite">' + window.QR.svg(url, { marge: 2, classe: 'qr' }) + '<small>Pour ouvrir le transfert sur un téléphone</small></div></div></div>';
  }

  /* --- Onglet File-moi (demandes de fichiers) --- */
  function htmlOngletFilemoi() {
    var h = '<div class="depliant-grille"><div><p class="panneau-titre">Nouvelle demande</p>' +
      '<p class="histo-sous" style="margin-bottom:16px">Un lien public où n\'importe qui peut déposer des fichiers, sans compte, directement dans un dossier de LaTour.</p>' +
      '<div class="champ"><label for="fm-titre">Que demandez-vous ?</label><input class="entree" id="fm-titre" placeholder="Vos photos de la soirée"></div>' +
      '<div class="champ"><span class="etiquette">Dossier de destination</span><button class="btn" id="fm-dossier" data-chemin="' + esc(etat.chemin === '/' || lectureSeule(etat.chemin) ? '/photos/2026' : etat.chemin) + '" style="justify-content:flex-start">' + ico('dossier') + '<span>' + esc(nomCheminAffiche(etat.chemin === '/' || lectureSeule(etat.chemin) ? '/photos/2026' : etat.chemin)) + '</span></button></div>' +
      '<button class="btn btn-accent btn-l" id="btn-creer-demande">' + ico('boite') + 'Créer la demande</button></div>';
    h += '<div><p class="panneau-titre">Demandes ouvertes<span class="compte">' + R.demandes.length + '</span></p>' +
      R.demandes.map(function (d) {
        return '<div class="demande-el"><div class="haut">' + '<span class="histo-ico">' + ico('boite') + '</span><b>' + esc(d.titre) + '</b><span class="pastille ' + (d.actif ? 'ok' : 'neutre') + '">' + (d.actif ? 'ouverte' : 'close') + '</span></div>' +
          '<small>Vers ' + esc(nomCheminAffiche(d.destination)) + ' · ' + pluriel(d.recus, 'fichier reçu', 'fichiers reçus') + ' de ' + pluriel(d.deposants, 'personne') + ' · jusqu\'à ' + F.taille(d.tailleMax) + ' · expire ' + esc(F.date(d.expire)) + '</small>' +
          '<div class="histo-actions"><button class="btn btn-s" data-copier-lien="' + esc(urlLien(d.jeton, 'f')) + '">' + ico('copier', 'ico-s') + 'Copier le lien</button><button class="btn btn-s" data-voir-depot="' + d.id + '">' + ico('oeil', 'ico-s') + 'Voir la page</button></div></div>';
      }).join('') + '</div>';
    h += '<div><p class="panneau-titre">QR de « ' + esc(R.demandes[0].titre) + ' »</p><div class="qr-boite">' + window.QR.svg(urlLien(R.demandes[0].jeton, 'f'), { marge: 2, classe: 'qr' }) + '<small>À afficher à l\'entrée de la fête : chacun scanne et dépose ses photos</small></div></div></div>';
    return h;
  }

  /* ===========================================================================
     CHOIX D'UN DOSSIER (arbre accessible)
     =========================================================================== */
  function choisirDossier(titre, verbe, fait) {
    var dlg = $('#choix-dossier');
    var choisi = null, ouverts = new Set(['/', '/' + etat.chemin.split('/')[1]]);
    etat.chemin.split('/').reduce(function (acc, p) { if (p) { acc += '/' + p; ouverts.add(acc); } return acc; }, '');
    function noeudHTML(n, niveau) {
      var dossiers = n.enfants.filter(function (e) { return e.type === 'dossier'; });
      var ro = n !== R.arbre && lectureSeule(n.chemin);
      var ouvert = ouverts.has(n.chemin);
      var h = '<li role="treeitem" data-chemin="' + esc(n.chemin) + '" aria-level="' + niveau + '" ' + (dossiers.length ? 'aria-expanded="' + ouvert + '"' : '') + ' aria-selected="' + (choisi === n) + '" ' + (ro || n === R.arbre ? 'aria-disabled="true"' : '') + ' tabindex="-1">' +
        '<div class="noeud"><span class="fleche' + (dossiers.length ? '' : ' rien') + '">' + ico('chevron-d', 'ico-s') + '</span>' + ico(ro ? 'cadenas' : 'dossier', 'd') + '<span>' + esc(nomAffiche(n)) + (ro ? ' <small>(lecture seule)</small>' : '') + '</span></div>';
      if (dossiers.length && ouvert) h += '<ul role="group">' + dossiers.map(function (d) { return noeudHTML(d, niveau + 1); }).join('') + '</ul>';
      return h + '</li>';
    }
    function rendre(focusChemin) {
      dlg.innerHTML = '<div class="carte-dlg"><div class="dlg-tete"><h2 id="choix-titre">' + esc(titre) + '</h2><button class="btn-icone" data-fermer aria-label="Fermer">' + ico('croix') + '</button></div>' +
        '<p class="choix-info">Flèches pour parcourir, Droite pour déplier, Entrée pour valider.</p>' +
        '<ul class="arbre" role="tree" aria-labelledby="choix-titre">' + noeudHTML(R.arbre, 1) + '</ul>' +
        '<div class="dlg-pied"><button class="btn" data-fermer>Annuler</button><button class="btn btn-accent" id="choix-ok" ' + (choisi ? '' : 'disabled') + '>' + ico('coche') + esc(verbe) + (choisi ? ' : ' + esc(nomAffiche(choisi)) : '') + '</button></div></div>';
      var items = $$('[role="treeitem"]', dlg);
      var f = items.find(function (i) { return i.dataset.chemin === focusChemin; }) || items.find(function (i) { return i.dataset.chemin === (choisi ? choisi.chemin : etat.chemin); }) || items[0];
      f.tabIndex = 0; f.focus();
    }
    dlg.onclick = function (e) {
      if (e.target.closest('[data-fermer]')) { fermerDialogue(dlg); return; }
      if (e.target.closest('#choix-ok')) { var c = choisi; fermerDialogue(dlg); setTimeout(function () { fait(c); }, 50); return; }
      var li = e.target.closest('[role="treeitem"]'); if (!li) return;
      var ch = li.dataset.chemin;
      if (e.target.closest('.fleche')) { if (ouverts.has(ch)) ouverts.delete(ch); else ouverts.add(ch); rendre(ch); return; }
      if (li.getAttribute('aria-disabled') === 'true') { if (li.hasAttribute('aria-expanded')) { ouverts.add(ch); rendre(ch); } return; }
      choisi = R.trouver(ch); ouverts.add(ch); rendre(ch);
    };
    dlg.ondblclick = function (e) { var li = e.target.closest('[role="treeitem"]'); if (li && choisi && li.dataset.chemin === choisi.chemin) { $('#choix-ok').click(); } };
    dlg.onkeydown = function (e) {
      var li = e.target.closest('[role="treeitem"]'); if (!li) return;
      var items = $$('[role="treeitem"]', dlg), i = items.indexOf(li), ch = li.dataset.chemin;
      var bouger = function (j) { if (j < 0 || j >= items.length) return; items.forEach(function (x) { x.tabIndex = -1; }); items[j].tabIndex = 0; items[j].focus(); };
      if (e.key === 'ArrowDown') { e.preventDefault(); bouger(i + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); bouger(i - 1); }
      else if (e.key === 'Home') { e.preventDefault(); bouger(0); }
      else if (e.key === 'End') { e.preventDefault(); bouger(items.length - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); if (li.getAttribute('aria-expanded') === 'false') { ouverts.add(ch); rendre(ch); } else bouger(i + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); if (li.getAttribute('aria-expanded') === 'true') { ouverts.delete(ch); rendre(ch); } else { var p = li.parentElement.closest('[role="treeitem"]'); if (p) bouger(items.indexOf(p)); } }
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (li.getAttribute('aria-disabled') === 'true') return;
        var n = R.trouver(ch);
        if (choisi === n && e.key === 'Enter') { $('#choix-ok').click(); return; }
        choisi = n; rendre(ch);
      }
    };
    ouvrirDialogue(dlg);
    rendre();
  }

  /* ===========================================================================
     APERÇU
     =========================================================================== */
  var lecture = { raf: null, joue: false, t: 0, duree: 0, dernier: 0, el: null };
  function arreterLecture() { if (lecture.raf) cancelAnimationFrame(lecture.raf); lecture.raf = null; lecture.joue = false; }
  function ouvrirApercu(n, fichiers) {
    var dlg = $('#apercu');
    fichiers = fichiers || etat.elements.filter(function (e) { return e.type === 'fichier'; });
    var i = fichiers.indexOf(n);
    arreterLecture();
    var c = R.categorie(n.nom);
    var auteur = n.auteur ? R.utilisateur(n.auteur) : null;
    var h = '<div class="apercu-boite"><div class="apercu-tete">' + vignette(n) + '<div class="t"><h2 id="apercu-titre">' + esc(n.nom) + '</h2><p class="meta">' + F.taille(n.taille) + ' · modifié ' + esc(F.date(n.modifie)) + (auteur ? ' par ' + esc(auteur.nom) : '') + (fichiers.length > 1 && i >= 0 ? ' · ' + (i + 1) + ' sur ' + fichiers.length : '') + '</p></div>' +
      '<button class="btn btn-s" data-ap="comptoir">' + ico('comptoir', 'ico-s') + '<span class="cache-mobile">Sur le comptoir</span></button>' +
      '<button class="btn btn-s btn-accent" data-ap="lien">' + ico('lien', 'ico-s') + '<span class="cache-mobile">Créer un lien</span></button>' +
      '<button class="btn-icone" data-ap="dl" aria-label="Télécharger">' + ico('telecharger') + '</button>' +
      '<button class="btn-icone" data-ap="fermer" aria-label="Fermer l\'aperçu (Échap)">' + ico('croix') + '</button></div><div class="apercu-corps">';
    if (i > 0) h += '<button class="apercu-nav g" data-ap="prec" aria-label="Fichier précédent">' + ico('chevron-g') + '</button>';
    if (i >= 0 && i < fichiers.length - 1) h += '<button class="apercu-nav d" data-ap="suiv" aria-label="Fichier suivant">' + ico('chevron-d') + '</button>';
    h += corpsApercu(n, c) + '</div></div>';
    dlg.innerHTML = h;
    dlg._fichiers = fichiers; dlg._noeud = n;
    ouvrirDialogue(dlg, dlg.open ? dlg._origine : document.activeElement);
    dlg._surFermeture = arreterLecture;
    var f = dlg.querySelector('[data-ap="fermer"]'); f.focus();
    if (c === 'video' || c === 'audio') demarrerLecteur(n, c);
  }
  function corpsApercu(n, c) {
    if (c === 'image') {
      var ratio = n.ratio || 1.5;
      return '<div class="apercu-photo vg-photo" role="img" aria-label="Photo ' + esc(n.nom) + '" style="' + stylePhoto(n) + ';aspect-ratio:' + ratio + ';width:min(' + (ratio >= 1 ? '860px' : '520px') + ', calc(100% - 140px))"></div>';
    }
    if (c === 'video') {
      var h = teinteDe(n);
      return '<div class="lecteur" id="lecteur"><div class="lecteur-scene" aria-hidden="true">' +
        '<i style="left:10%;top:20%;width:60%;height:70%;background:hsl(' + h + ' 70% 45%)"></i><i style="left:45%;top:5%;width:55%;height:60%;background:hsl(' + ((h + 60) % 360) + ' 65% 55%)"></i><i style="left:25%;top:55%;width:50%;height:50%;background:hsl(' + ((h + 200) % 360) + ' 50% 30%)"></i></div>' +
        '<span class="lecteur-titre">' + esc(n.nom.replace(/\.[^.]+$/, '')) + '</span>' +
        '<button class="lecteur-centre" data-ap="joue" aria-label="Lecture">' + ico('lecture', 'plein') + '</button>' +
        '<div class="lecteur-barre"><button data-ap="joue" aria-label="Lecture / pause">' + ico('lecture', 'plein') + '</button><span class="temps">0:00</span><span class="lecteur-piste" role="progressbar" aria-label="Position de lecture" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></span><span>' + F.duree(n.duree || 120) + '</span></div></div>';
    }
    if (c === 'audio') {
      var onde = ondeSVG(n.nom + 'x', 96);
      return '<div class="audio"><div class="audio-haut"><span class="audio-pochette vg vg-video" style="--h:' + teinteDe(n) + ';width:76px;height:76px">' + ico('audio') + '</span><div><h3>' + esc(n.nom.replace(/^\d+ - /, '').replace(/\.[^.]+$/, '')) + '</h3><p>' + esc(nomCheminAffiche(parentChemin(n.chemin)).split(' / ').pop()) + ' · ' + F.duree(n.duree || 200) + ' · ' + R.extension(n.nom).toUpperCase() + '</p></div></div>' +
        '<div class="onde" id="onde" style="--p:0"><div class="base">' + onde + '</div><div class="fenetre"><div class="fenetre-in joue">' + onde + '</div></div></div>' +
        '<div class="audio-bas"><button class="btn-joue" data-ap="joue" aria-label="Lecture">' + ico('lecture', 'plein') + '</button><span class="temps">0:00</span><span style="margin-left:auto">' + F.duree(n.duree || 200) + '</span></div></div>';
    }
    if (c === 'pdf') {
      var pages = Math.min(n.pages || 2, 4), h2 = '<div class="pages">';
      var titre = n.nom.replace(/\.pdf$/, '').replace(/-/g, ' ');
      for (var p = 0; p < pages; p++) {
        h2 += '<div class="page-pdf" role="img" aria-label="Page ' + (p + 1) + ' sur ' + (n.pages || 2) + '">' +
          (p === 0 ? '<div class="entete-pdf"><div><h4>' + esc(titre.charAt(0).toUpperCase() + titre.slice(1)) + '</h4><div class="l c" style="margin-top:8px"></div></div><span class="logo-pdf vg" style="--h:' + (hash(n.nom) % 360) + '">' + ico('pdf') + '</span></div>' : '') +
          '<div class="l t"></div><div class="l"></div><div class="l m"></div><div class="l"></div><div class="l c"></div>' +
          (p % 2 === 0 ? '<div class="tab"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>' : '') +
          '<div class="l t"></div><div class="l"></div><div class="l m"></div><div class="l"></div><div class="l"></div><div class="l c"></div>' +
          '<span class="no-page">' + (p + 1) + ' / ' + (n.pages || 2) + '</span></div>';
      }
      if ((n.pages || 2) > 4) h2 += '<p class="histo-sous">' + ((n.pages || 2) - 4) + ' pages de plus dans le document</p>';
      return h2 + '</div>';
    }
    if (n.contenu != null) {
      var ext = R.extension(n.nom);
      if (c === 'markdown') return '<article class="apercu-texte md">' + markdown(n.contenu) + '</article>';
      if (ext === 'csv') return '<div class="apercu-texte">' + tableCSV(n.contenu) + '</div>';
      if (c === 'code') return '<div class="apercu-texte"><pre class="code code-lignes">' + n.contenu.split('\n').map(function (l, k) { return '<span class="no">' + (k + 1) + '</span><span>' + colorer(l, ext) + '</span>'; }).join('\n') + '</pre></div>';
      return '<div class="apercu-texte"><pre>' + esc(n.contenu) + '</pre></div>';
    }
    return '<div class="autre-apercu">' + vignette(n) + '<p><b>Pas d\'aperçu pour ce type de fichier</b></p><p>' + esc(R.extension(n.nom).toUpperCase()) + ' · ' + F.taille(n.taille) + '</p><button class="btn btn-accent" data-ap="dl">' + ico('telecharger') + 'Télécharger</button></div>';
  }
  function demarrerLecteur(n, c) {
    lecture.duree = n.duree || 120; lecture.t = 0;
    var dlg = $('#apercu');
    lecture.el = dlg;
  }
  function basculerLecture() {
    var dlg = $('#apercu'), n = dlg._noeud, c = R.categorie(n.nom);
    lecture.joue = !lecture.joue;
    var lect = $('#lecteur'); if (lect) lect.classList.toggle('joue', lecture.joue);
    $$('[data-ap="joue"]', dlg).forEach(function (b) { b.innerHTML = ico(lecture.joue ? 'pause' : 'lecture', lecture.joue ? '' : 'plein'); b.setAttribute('aria-label', lecture.joue ? 'Pause' : 'Lecture'); });
    if (lecture.joue) {
      lecture.dernier = performance.now();
      var pas = function (now) {
        if (!lecture.joue || !dlg.open) { lecture.raf = null; return; }
        lecture.t = (lecture.t + (now - lecture.dernier) / 1000 * (c === 'video' ? 8 : 4)) % lecture.duree; lecture.dernier = now;
        var p = lecture.t / lecture.duree;
        var piste = dlg.querySelector('.lecteur-piste i'); if (piste) { piste.style.transform = 'scaleX(' + p.toFixed(4) + ')'; piste.parentElement.setAttribute('aria-valuenow', Math.round(p * 100)); }
        var onde = $('#onde'); if (onde) onde.style.setProperty('--p', p.toFixed(4));
        var t = dlg.querySelector('.temps'); if (t) t.textContent = F.duree(lecture.t);
        lecture.raf = requestAnimationFrame(pas);
      };
      lecture.raf = requestAnimationFrame(pas);
    } else arreterLecture();
  }
  function markdown(src) {
    var lignes = src.split('\n'), h = '', liste = null;
    var inline = function (t) { return esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>'); };
    var fermer = function () { if (liste) { h += '</' + liste + '>'; liste = null; } };
    lignes.forEach(function (l) {
      var m;
      if ((m = l.match(/^(#{1,3}) (.*)/))) { fermer(); h += '<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'; }
      else if ((m = l.match(/^- (.*)/))) { if (liste !== 'ul') { fermer(); h += '<ul>'; liste = 'ul'; } h += '<li>' + inline(m[1]) + '</li>'; }
      else if ((m = l.match(/^\d+\. (.*)/))) { if (liste !== 'ol') { fermer(); h += '<ol>'; liste = 'ol'; } h += '<li>' + inline(m[1]) + '</li>'; }
      else if ((m = l.match(/^> (.*)/))) { fermer(); h += '<blockquote>' + inline(m[1]) + '</blockquote>'; }
      else if (l.trim()) { fermer(); h += '<p>' + inline(l) + '</p>'; }
      else fermer();
    });
    fermer(); return h;
  }
  function tableCSV(src) {
    var l = src.split('\n').map(function (x) { return x.split(';'); });
    return '<table class="tableau-csv"><thead><tr>' + l[0].map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      l.slice(1).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
  }
  function colorer(ligne, ext) {
    var jetons = [], re;
    if (ext === 'css') re = /(\/\*.*?\*\/)|('[^']*'|"[^"]*")|(--[\w-]+|#[0-9a-fA-F]{3,6}\b|\b\d+(?:\.\d+)?(?:px|%|em|rem)?\b)|([\w-]+)(?=\s*:)/g;
    else re = /(\/\/.*$)|('[^']*'|"[^"]*"|`[^`]*`)|(\b\d+(?:\.\d+)?\b)|\b(import|from|const|let|var|function|return|if|else|new|true|false|null|await|async|export)\b|([A-Za-z_]\w*)(?=\()/g;
    var dernier = 0, h = '', m;
    while ((m = re.exec(ligne))) {
      h += esc(ligne.slice(dernier, m.index));
      var cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : ext === 'css' ? 'k' : m[4] ? 'k' : 'f';
      h += '<span class="' + cls + '">' + esc(m[0]) + '</span>';
      dernier = re.lastIndex;
    }
    return h + esc(ligne.slice(dernier));
  }

  /* ===========================================================================
     PALETTE DE COMMANDES (Ctrl+K)
     =========================================================================== */
  var pal = { resultats: [], actif: 0 };
  function commandes() {
    var l = [
      { t: 'Créer un lien pour le comptoir', s: 'Partager…', i: 'lien', k: 'L', f: function () { ouvrirDepliant('lien'); } },
      { t: 'Envoyer des fichiers (transfert)', s: 'Façon WeTransfer', i: 'envoyer', k: 'T', f: function () { ouvrirDepliant('transfert'); } },
      { t: 'Demander des fichiers (File-moi)', s: 'Un lien de dépôt public', i: 'boite', f: function () { ouvrirDepliant('filemoi'); } },
      { t: 'Nouveau dossier', s: 'Dans le dossier courant', i: 'nouveau-dossier', k: 'N', f: function () { nouveauDossier(); } },
      { t: 'Poser la sélection sur le comptoir', s: 'Rassembler pour refiler', i: 'comptoir', k: 'C', f: function () { poserSurComptoir(cibleActions()); } },
      { t: 'Vider le comptoir', i: 'croix', f: function () { viderComptoir(); } },
      { t: etat.theme === 'clair' ? 'Thème sombre' : 'Thème clair', i: etat.theme === 'clair' ? 'lune' : 'soleil', f: basculerTheme },
      { t: etat.vue === 'liste' ? 'Afficher en grille' : 'Afficher en liste', i: etat.vue === 'liste' ? 'grille' : 'liste', k: 'G', f: function () { changerVue(etat.vue === 'liste' ? 'grille' : 'liste'); } },
      { t: 'Trier par nom', i: 'tri', f: function () { trier('nom'); } },
      { t: 'Trier par date de modification', i: 'tri', f: function () { trier('modifie'); } },
      { t: 'Trier par taille', i: 'tri', f: function () { trier('taille'); } },
      { t: 'Administration', s: 'Utilisateurs, groupes, droits, journal', i: 'bouclier', f: function () { montrerEcranApp('admin'); } },
      { t: 'Raccourcis clavier', i: 'clavier', k: '?', f: ouvrirAide },
      { t: 'Se déconnecter', i: 'sortie', f: function () { montrerEcran('connexion'); } }
    ];
    return l;
  }
  function sansAccents(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function surligner(t, q) {
    if (!q) return esc(t);
    var i = sansAccents(t).indexOf(sansAccents(q).split(/\s+/)[0]);
    if (i < 0) return esc(t);
    var len = sansAccents(q).split(/\s+/)[0].length;
    return esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + len)) + '</mark>' + esc(t.slice(i + len));
  }
  function ouvrirPalette() {
    var dlg = $('#palette');
    if (dlg.open) { $('#pal-champ').focus(); return; }
    dlg.innerHTML = '<div class="palette-boite"><div class="palette-champ">' + ico('etincelle') +
      '<input id="pal-champ" role="combobox" aria-expanded="true" aria-controls="pal-liste" aria-autocomplete="list" aria-label="Chercher un fichier, un dossier ou une action" placeholder="Chercher un fichier, un dossier, une action…" autocomplete="off" spellcheck="false"><kbd>Échap</kbd></div>' +
      '<div class="palette-liste" id="pal-liste" role="listbox" aria-label="Résultats"></div>' +
      '<div class="palette-pied"><span><kbd>↑</kbd> <kbd>↓</kbd> naviguer</span><span><kbd>Entrée</kbd> ouvrir</span><span><kbd>Maj</kbd>+<kbd>Entrée</kbd> poser sur le comptoir</span></div></div>';
    ouvrirDialogue(dlg);
    var champ = $('#pal-champ');
    champ.addEventListener('input', function () { majPalette(champ.value); });
    champ.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pal.actif = (pal.actif + (e.key === 'ArrowDown' ? 1 : -1) + pal.resultats.length) % Math.max(1, pal.resultats.length); majActifPalette(); }
      else if (e.key === 'Enter') { e.preventDefault(); executerPalette(pal.actif, e.shiftKey); }
    });
    $('#pal-liste').addEventListener('click', function (e) { var el = e.target.closest('[data-pi]'); if (el) executerPalette(+el.dataset.pi, e.shiftKey); });
    $('#pal-liste').addEventListener('mousemove', function (e) { var el = e.target.closest('[data-pi]'); if (el && +el.dataset.pi !== pal.actif) { pal.actif = +el.dataset.pi; majActifPalette(true); } });
    majPalette('');
    champ.focus();
  }
  function majPalette(q) {
    q = q.trim();
    var cmds = commandes().filter(function (c) { return !q || sansAccents(c.t + ' ' + (c.s || '')).indexOf(sansAccents(q)) >= 0; });
    var trouves = q ? R.chercher(q, 30) : R.recents(6);
    var dossiers = trouves.filter(function (n) { return n.type === 'dossier'; }).slice(0, 6);
    var fichiers = trouves.filter(function (n) { return n.type === 'fichier'; }).slice(0, 8);
    pal.resultats = [];
    var h = '';
    var groupe = function (titre, l, rendu) {
      if (!l.length) return;
      h += '<div class="palette-groupe" role="presentation">' + titre + '</div>';
      l.forEach(function (x) { var i = pal.resultats.length; pal.resultats.push(x); h += '<div class="palette-el" role="option" id="pi-' + i + '" data-pi="' + i + '" aria-selected="false">' + rendu(x) + '</div>'; });
    };
    groupe('Actions', q ? cmds.slice(0, 6) : cmds.slice(0, 5), function (c) { return '<span class="palette-ico">' + ico(c.i) + '</span><span class="t"><b>' + surligner(c.t, q) + '</b>' + (c.s ? '<small>' + esc(c.s) + '</small>' : '') + '</span>' + (c.k ? '<kbd>' + c.k + '</kbd>' : ''); });
    groupe('Dossiers', dossiers.map(function (n) { return { noeud: n }; }), function (x) { return vignette(x.noeud) + '<span class="t"><b>' + surligner(nomAffiche(x.noeud), q) + '</b><small>' + esc(nomCheminAffiche(parentChemin(x.noeud.chemin))) + '</small></span>'; });
    groupe(q ? 'Fichiers' : 'Modifiés récemment', fichiers.map(function (n) { return { noeud: n }; }), function (x) { return vignette(x.noeud) + '<span class="t"><b>' + surligner(x.noeud.nom, q) + '</b><small>' + esc(nomCheminAffiche(parentChemin(x.noeud.chemin))) + ' · ' + F.taille(x.noeud.taille) + '</small></span>'; });
    if (!pal.resultats.length) h = '<div class="palette-vide">Rien trouvé pour « ' + esc(q) + ' ». La recherche ignore les accents.</div>';
    $('#pal-liste').innerHTML = h;
    pal.actif = 0; majActifPalette();
  }
  function majActifPalette(sansDefiler) {
    $$('#pal-liste [role="option"]').forEach(function (el) { el.setAttribute('aria-selected', +el.dataset.pi === pal.actif ? 'true' : 'false'); });
    var a = $('#pi-' + pal.actif), c = $('#pal-champ');
    if (a) { c.setAttribute('aria-activedescendant', a.id); if (!sansDefiler) a.scrollIntoView({ block: 'nearest' }); } else c.removeAttribute('aria-activedescendant');
  }
  function executerPalette(i, poser) {
    var r = pal.resultats[i]; if (!r) return;
    var dlg = $('#palette');
    dlg._origine = null;
    fermerDialogue(dlg);
    setTimeout(function () {
      if (r.f) { r.f(); return; }
      var n = r.noeud;
      if (poser) { poserSurComptoir([n]); return; }
      if (n.type === 'dossier') aller(n.chemin);
      else aller(parentChemin(n.chemin), { focus: n, selection: [n] });
    }, 60);
  }

  /* ===========================================================================
     AIDE DES RACCOURCIS
     =========================================================================== */
  function ouvrirAide() {
    var dlg = $('#aide');
    var ligne = function (t, k) { return '<div class="aide-ligne"><span>' + t + '</span><span>' + k.map(function (x) { return '<kbd>' + x + '</kbd>'; }).join('') + '</span></div>'; };
    dlg.innerHTML = '<div class="carte-dlg"><div class="dlg-tete"><h2 id="aide-titre">Raccourcis clavier</h2><button class="btn-icone" data-fermer aria-label="Fermer">' + ico('croix') + '</button></div><div class="aide-grille">' +
      '<div><h3>Partout</h3>' + ligne('Palette de commandes', ['Ctrl', 'K']) + ligne('Rechercher', ['/']) + ligne('Cette aide', ['?']) + ligne('Fermer, désélectionner', ['Échap']) + ligne('Thème clair / sombre', ['Maj', 'D']) +
      '<h3>Le comptoir</h3>' + ligne('Poser la sélection', ['C']) + ligne('Créer un lien', ['L']) + ligne('Transférer', ['T']) + ligne('Vider le comptoir', ['Maj', 'C']) + '</div>' +
      '<div><h3>Explorateur</h3>' + ligne('Se déplacer', ['↑', '↓', '←', '→']) + ligne('Ouvrir', ['Entrée']) + ligne('Aperçu', ['Espace']) + ligne('Dossier parent', ['Retour']) + ligne('Dossier parent', ['Alt', '↑']) + ligne('Tout sélectionner', ['Ctrl', 'A']) + ligne('Étendre la sélection', ['Maj', '↓']) + ligne('Renommer', ['F2']) + ligne('Corbeille', ['Suppr']) + ligne('Nouveau dossier', ['N']) + ligne('Liste / grille', ['G']) + ligne('Menu contextuel', ['Maj', 'F10']) + '</div>' +
      '</div><div class="dlg-pied"><button class="btn btn-accent" data-fermer>Compris</button></div></div>';
    ouvrirDialogue(dlg);
    dlg.querySelector('.dlg-pied .btn').focus();
    dlg.onclick = function (e) { if (e.target.closest('[data-fermer]')) fermerDialogue(dlg); };
  }

  /* ===========================================================================
     MENUS (contextuel, compte)
     =========================================================================== */
  var menuOrigine = null;
  function ouvrirMenu(x, y, entrees, origine, titre) {
    var m = $('#menu-ctx');
    menuOrigine = origine || document.activeElement;
    var h = titre ? '<div class="menu-titre" role="presentation">' + esc(titre) + '</div>' : '';
    entrees.forEach(function (e, i) {
      if (e === '-') { h += '<div role="separator"></div>'; return; }
      if (e.personnes) {
        h += '<div class="menu-titre" role="presentation">Refiler à</div><div class="menu-personnes" role="group" aria-label="Refiler à">' +
          PERSONNES.slice(0, 7).map(function (p) { return '<button role="menuitem" tabindex="-1" data-mp="' + p.id + '" aria-label="Refiler à ' + esc(p.nom) + '" title="' + esc(p.nom) + '">' + avatarPersonne(p) + '</button>'; }).join('') + '</div>';
        return;
      }
      h += '<button role="menuitem" tabindex="-1" data-mi="' + i + '" class="' + (e.danger ? 'danger' : '') + '" ' + (e.desactive ? 'aria-disabled="true"' : '') + '>' + ico(e.i) + '<span>' + e.t + '</span>' + (e.k ? '<kbd>' + e.k + '</kbd>' : '') + '</button>';
    });
    m.innerHTML = h; m.hidden = false;
    m.setAttribute('aria-label', titre || 'Actions');
    m._entrees = entrees;
    var w = m.offsetWidth, hh = m.offsetHeight;
    var px = Math.min(x, innerWidth - w - 8), py = y + hh > innerHeight - 8 ? Math.max(8, y - hh) : y;
    m.style.left = Math.max(8, px) + 'px'; m.style.top = py + 'px';
    m.style.setProperty('--ox', (x - px) + 'px'); m.style.setProperty('--oy', (y > py ? hh : 0) + 'px');
    var premier = m.querySelector('[role="menuitem"]:not([aria-disabled="true"])'); if (premier) premier.focus();
  }
  function fermerMenu(rendreFocus) {
    var m = $('#menu-ctx'); if (m.hidden) return;
    m.hidden = true;
    if (rendreFocus !== false && menuOrigine && document.contains(menuOrigine)) menuOrigine.focus();
    menuOrigine = null;
  }
  $('#menu-ctx').addEventListener('keydown', function (e) {
    var items = $$('[role="menuitem"]', this), i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && document.activeElement.dataset.mp)) { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && document.activeElement.dataset.mp)) { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermerMenu(); }
    else if (e.key === 'Tab') { fermerMenu(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); document.activeElement.click(); }
  });
  $('#menu-ctx').addEventListener('click', function (e) {
    var b = e.target.closest('[role="menuitem"]'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
    var entrees = this._entrees, origine = menuOrigine;
    fermerMenu(true);
    if (b.dataset.mp) { var p = personne(b.dataset.mp); var cible = this._cible || []; refilerA(p, cible.map(function (n) { return { id: 'c' + (idSeq++), noeud: n }; }), true); return; }
    var en = entrees[+b.dataset.mi]; if (en && en.f) en.f(origine);
  });
  document.addEventListener('pointerdown', function (e) { var m = $('#menu-ctx'); if (!m.hidden && !m.contains(e.target)) fermerMenu(false); });

  function menuElement(noeuds, x, y, origine) {
    var un = noeuds.length === 1 ? noeuds[0] : null;
    var ro = lectureSeule(noeuds[0].chemin);
    $('#menu-ctx')._cible = noeuds;
    ouvrirMenu(x, y, [
      { t: un ? (un.type === 'dossier' ? 'Ouvrir' : 'Aperçu') : 'Aperçu du premier', i: un && un.type === 'dossier' ? 'dossier' : 'oeil', k: un && un.type === 'dossier' ? 'Entrée' : 'Espace', f: function () { ouvrir(noeuds[0]); } },
      { t: 'Poser sur le comptoir', i: 'comptoir', k: 'C', f: function () { poserSurComptoir(noeuds); } },
      { t: 'Créer un lien…', i: 'lien', k: 'L', f: function () { partagerDirect(noeuds); } },
      { personnes: true },
      '-',
      { t: 'Renommer', i: 'texte', k: 'F2', desactive: !un || ro, f: function () { renommer(un); } },
      { t: 'Copier vers…', i: 'copier', f: function () { choisirDossier('Copier ' + libelleNb(noeuds) + ' vers…', 'Copier ici', function (d) { copierVers(noeuds, d); }); } },
      { t: 'Déplacer vers…', i: 'deplacer', desactive: ro, f: function () { choisirDossier('Déplacer ' + libelleNb(noeuds) + ' vers…', 'Déplacer ici', function (d) { deplacer(noeuds, d); }); } },
      { t: 'Télécharger', i: 'telecharger', f: function () { telecharger(noeuds); } },
      '-',
      { t: 'Mettre à la corbeille', i: 'corbeille', k: 'Suppr', danger: true, desactive: ro, f: function () { supprimer(noeuds); } }
    ], origine, un ? nomAffiche(un) : pluriel(noeuds.length, 'élément sélectionné', 'éléments sélectionnés'));
  }
  /* Partager directement (1 clic depuis la ligne) : passe par le comptoir */
  function partagerDirect(noeuds) {
    var avant = etat.comptoir;
    etat.comptoir = noeuds.map(function (n) { return { id: 'c' + (idSeq++), noeud: n }; });
    ouvrirDepliant('lien');
    etat.comptoir = avant;
    // Le lot du panneau est indépendant du comptoir ; on ne le vide pas à la création
    dep.lotDirect = true;
  }
  function menuCompte(origine) {
    var r = origine.getBoundingClientRect();
    $('#menu-ctx')._cible = [];
    ouvrirMenu(r.right - 240, r.bottom + 6, [
      { t: 'Administration', i: 'bouclier', f: function () { montrerEcranApp('admin'); } },
      { t: etat.theme === 'clair' ? 'Thème sombre' : 'Thème clair', i: etat.theme === 'clair' ? 'lune' : 'soleil', k: 'Maj D', f: basculerTheme },
      { t: 'Raccourcis clavier', i: 'clavier', k: '?', f: ouvrirAide },
      '-',
      { t: 'Se déconnecter', i: 'sortie', f: function () { montrerEcran('connexion'); } }
    ], origine, R.moi.nom + ' · administratrice');
  }

  /* ===========================================================================
     CONNEXION
     =========================================================================== */
  var cx = { echecs: 0, bloqueJusqua: 0, etape: 'identifiants', identifiant: 'camille', minuteur: null };
  function marqueHTML() {
    return '<span class="marque" style="width:auto"><svg class="marque-signe" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" class="ms-fond"/><rect x="10.5" y="6.5" width="11" height="13" rx="2" transform="rotate(-10 16 13)" class="ms-feuille"/><path d="M13.5 11.2l5.8-1M14 14.3l4-0.7" class="ms-lignes" transform="rotate(-10 16 13)"/><rect x="6" y="22" width="20" height="3.2" rx="1.6" class="ms-comptoir"/></svg><span class="marque-mot">Re<span class="marque-deux">:</span>File</span></span>';
  }
  function rendreConnexion() {
    var e = $('#ecran-connexion');
    var photo = { type: 'fichier', nom: 'IMG_4188.jpg', teinte: 200, ratio: 1.5 };
    var photo2 = { type: 'fichier', nom: 'DSC_1207.jpg', teinte: 330 };
    e.innerHTML = '<div class="cx-scene" aria-hidden="true">' + marqueHTML() +
      '<div class="cx-accroche"><h1>Posez. Rassemblez. <em>Refilez.</em></h1><p>Les fichiers de LaTour, à portée de main : on les pose sur le comptoir, d\'où qu\'ils viennent, et on les refile en un geste.</p></div>' +
      '<div class="cx-illu"><svg class="arc" viewBox="0 0 260 110"><path d="M10 100C60 0 200 0 250 70"/></svg>' +
      '<div class="gens">' + PERSONNES.slice(0, 4).map(function (p, i) { return avatarPersonne(p).replace('style="', 'style="animation-delay:' + (300 + i * 90) + 'ms;'); }).join('') + '</div>' +
      '<div class="plan"></div>' +
      '<div class="carte-f" style="left:48px;--r:-6deg;rotate:-6deg">' + vignette(photo) + '<i></i></div>' +
      '<div class="carte-f" style="left:150px;--r:4deg;rotate:4deg;animation-delay:.12s">' + vignette({ type: 'fichier', nom: 'devis.pdf' }) + '<i></i></div>' +
      '<div class="carte-f" style="left:252px;--r:-2deg;rotate:-2deg;animation-delay:.24s">' + vignette(photo2) + '<i></i></div></div></div>' +
      '<main class="cx-panneau" id="cx-panneau"></main>';
    rendreEtapeConnexion();
  }
  function rendreEtapeConnexion(erreur) {
    var p = $('#cx-panneau');
    var bloque = cx.bloqueJusqua > Date.now();
    var h = '<form class="cx-form etape" id="cx-form" novalidate>';
    if (cx.etape === 'identifiants') {
      h += '<h2>Bonjour !</h2><p class="sous">Connectez-vous à <b>' + esc(R.serveur.nom) + '</b> pour retrouver votre comptoir.</p>';
      if (bloque) h += '<div class="alerte-boite bloque" role="alert">' + ico('cadenas') + '<div><b>Trop de tentatives</b>Par sécurité, réessayez dans <span id="cx-decompte">' + Math.ceil((cx.bloqueJusqua - Date.now()) / 1000) + '</span> s.</div></div>';
      else if (erreur) h += '<div class="alerte-boite" role="alert">' + ico('alerte') + '<div><b>' + erreur + '</b>' + (3 - cx.echecs) + ' essai' + (3 - cx.echecs > 1 ? 's' : '') + ' avant un blocage temporaire.</div></div>';
      h += '<div class="champ"><label for="cx-id">Identifiant</label><input class="entree" id="cx-id" name="identifiant" autocomplete="username" value="' + esc(cx.identifiant) + '" ' + (bloque ? 'disabled' : '') + ' required></div>' +
        '<div class="champ"><label for="cx-mdp">Mot de passe</label><div class="mdp"><input class="entree" id="cx-mdp" type="password" autocomplete="current-password" ' + (bloque ? 'disabled' : '') + ' required><button type="button" id="cx-voir" aria-label="Afficher le mot de passe" aria-pressed="false">' + ico('oeil') + '</button></div></div>' +
        '<div class="cx-ligne"><label><input type="checkbox" checked> Rester connecté 30 jours</label><a href="#" id="cx-oubli">Mot de passe oublié ?</a></div>' +
        '<button class="btn btn-accent btn-l" type="submit" ' + (bloque ? 'disabled' : '') + '>Se connecter</button>';
    } else {
      h += '<button type="button" class="cx-retour" id="cx-retour">' + ico('retour', 'ico-s') + 'Changer de compte</button>' +
        '<h2>Validation en deux étapes</h2><p class="sous">Saisissez le code à 6 chiffres affiché par votre application d\'authentification.</p>';
      if (erreur) h += '<div class="alerte-boite" role="alert">' + ico('alerte') + '<div><b>' + erreur + '</b>Le code change toutes les 30 secondes.</div></div>';
      h += '<fieldset style="border:0;padding:0;margin:0"><legend class="vh">Code de validation à 6 chiffres</legend><div class="totp' + (erreur ? ' erreur' : '') + '" id="totp">';
      for (var i = 0; i < 6; i++) h += '<input inputmode="numeric" maxlength="1" pattern="[0-9]" autocomplete="' + (i ? 'off' : 'one-time-code') + '" aria-label="Chiffre ' + (i + 1) + ' sur 6">';
      h += '</div></fieldset><button class="btn btn-accent btn-l" type="submit">Valider</button>';
    }
    h += '<p class="cx-pied">' + ico('bouclier') + 'Connexion chiffrée vers ' + esc(R.serveur.url.replace('https://', '')) + '</p></form>';
    p.innerHTML = h;
    var f = $('#cx-form');
    f.addEventListener('submit', soumettreConnexion);
    if (cx.etape === 'identifiants') {
      if (!bloque) (erreur ? $('#cx-mdp') : $('#cx-mdp')).focus();
      $('#cx-voir').addEventListener('click', function () { var m = $('#cx-mdp'), v = m.type === 'password'; m.type = v ? 'text' : 'password'; this.setAttribute('aria-pressed', v); this.setAttribute('aria-label', v ? 'Masquer le mot de passe' : 'Afficher le mot de passe'); });
      $('#cx-oubli').addEventListener('click', function (e) { e.preventDefault(); toast('Un lien de réinitialisation a été envoyé à l\'adresse du compte', { icone: 'email' }); });
      if (bloque) decompteBlocage();
    } else {
      var cases = $$('#totp input');
      cases[0].focus();
      cases.forEach(function (c, i) {
        c.addEventListener('input', function () {
          c.value = c.value.replace(/\D/g, '').slice(-1);
          c.classList.toggle('rempli', !!c.value);
          if (c.value && i < 5) cases[i + 1].focus();
          if (cases.every(function (x) { return x.value; })) soumettreConnexion();
        });
        c.addEventListener('keydown', function (e) {
          if (e.key === 'Backspace' && !c.value && i > 0) { cases[i - 1].focus(); cases[i - 1].value = ''; cases[i - 1].classList.remove('rempli'); }
          if (e.key === 'ArrowLeft' && i > 0) cases[i - 1].focus();
          if (e.key === 'ArrowRight' && i < 5) cases[i + 1].focus();
        });
        c.addEventListener('paste', function (e) {
          var t = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
          if (!t) return; e.preventDefault();
          t.split('').forEach(function (ch, k) { cases[k].value = ch; cases[k].classList.add('rempli'); });
          if (t.length === 6) soumettreConnexion(); else cases[t.length].focus();
        });
      });
      $('#cx-retour').addEventListener('click', function () { cx.etape = 'identifiants'; rendreEtapeConnexion(); });
    }
  }
  function decompteBlocage() {
    clearTimeout(cx.minuteur);
    var d = $('#cx-decompte');
    var reste = Math.ceil((cx.bloqueJusqua - Date.now()) / 1000);
    if (reste <= 0) { cx.echecs = 0; rendreEtapeConnexion(); return; }
    if (d) d.textContent = reste;
    cx.minuteur = setTimeout(decompteBlocage, 1000);
  }
  function echecConnexion(msg) {
    cx.echecs++;
    if (cx.echecs >= 3) { cx.bloqueJusqua = Date.now() + 30000; cx.etape = 'identifiants'; rendreEtapeConnexion(); return; }
    rendreEtapeConnexion(msg);
  }
  function soumettreConnexion(e) {
    if (e) e.preventDefault();
    if (cx.etape === 'identifiants') {
      var id = $('#cx-id').value.trim(), mdp = $('#cx-mdp').value;
      cx.identifiant = id;
      if (!id) { echecConnexion('Indiquez votre identifiant'); return; }
      if (!mdp) { echecConnexion('Identifiant ou mot de passe incorrect'); return; }
      var u = R.utilisateurs.find(function (x) { return x.identifiant === id.toLowerCase(); });
      if (u && !u.totp) { entrerDansApp(); return; }
      cx.etape = 'totp'; rendreEtapeConnexion();
    } else {
      var code = $$('#totp input').map(function (c) { return c.value; }).join('');
      if (code.length < 6) { $$('#totp input').find(function (c) { return !c.value; }).focus(); return; }
      if (code === '000000') { echecConnexion('Code incorrect'); return; }
      entrerDansApp();
    }
  }
  function entrerDansApp() {
    cx.echecs = 0; cx.etape = 'identifiants';
    montrerEcran('explorateur');
    toast('Bon retour, ' + R.moi.nom.split(' ')[0] + ' ! Votre comptoir vous attendait.', { icone: 'comptoir', sous: pluriel(etat.comptoir.length, 'élément') + ' posés lors de votre dernière visite' });
  }

  /* ===========================================================================
     PAGES PUBLIQUES (destinataire sans compte)
     =========================================================================== */
  function rendrePublic(quoi) {
    var e = $('#ecran-public');
    quoi = quoi || 'telechargement';
    var tete = '<header class="pub-tete">' + marqueHTML() + '<span class="serveur">' + ico('bouclier') + 'Transmis depuis ' + esc(R.serveur.nom) + ', un serveur personnel</span>' +
      '<span class="droite"><button class="btn-icone btn-theme" data-theme-btn aria-label="Thème sombre" aria-pressed="false"><svg class="ico ico-soleil" aria-hidden="true"><use href="#i-soleil"/></svg><svg class="ico ico-lune" aria-hidden="true"><use href="#i-lune"/></svg></button></span></header>';
    var pied = '<footer class="pub-pied"><span class="marque-mot">Re<span class="marque-deux">:</span>File</span> · partage auto-hébergé, sans publicité ni pisteur</footer>';
    var h;
    if (quoi === 'depot') h = htmlDepot();
    else {
      var t = quoi === 'protege' ? R.transferts[1] : (quoi === 'dernier' && R.transferts[0] ? R.transferts[0] : R.transferts.find(function (x) { return x.id === 't1'; }));
      if (t.motDePasse && !e._deverrouille) h = htmlVerrou(t);
      else h = htmlTelechargement(t);
      e._transfert = t;
    }
    e.innerHTML = '<div class="pub">' + tete + '<main id="pub-main" style="display:contents">' + h + '</main>' + pied + '</div>' +
      (etat.depuisApp ? '<button class="btn btn-accent btn-retour-app" id="btn-retour-app">' + ico('retour') + 'Retour à Refile</button>' : '');
    appliquerTheme(etat.theme);
  }
  function htmlVerrou(t) {
    var a = R.utilisateur(t.auteur);
    return '<section class="pub-verrou" id="pub-verrou"><span class="cadenas">' + ico('cadenas') + '</span><h1>Un transfert protégé</h1><p>' + esc(a.nom) + ' vous a refilé « ' + esc(t.titre) + ' ». Saisissez le mot de passe qu\'il ou elle vous a communiqué.</p>' +
      '<form id="pub-mdp-form" novalidate><label for="pub-mdp" class="vh">Mot de passe</label><input class="entree" id="pub-mdp" type="password" placeholder="Mot de passe" autocomplete="off"><span id="pub-mdp-erreur"></span><button class="btn btn-accent btn-l" type="submit">' + ico('cle') + 'Déverrouiller</button></form>' +
      '<p class="histo-sous">' + ico('horloge', 'ico-s') + ' Expire ' + esc(F.date(t.expire)) + '</p></section>';
  }
  function htmlTelechargement(t) {
    var a = R.utilisateur(t.auteur);
    var total = t.fichiers.reduce(function (s, f) { return s + f.taille; }, 0);
    var cartes = t.fichiers.slice(0, 4).map(function (f, i) {
      var pos = [[4, -5], [26, 4], [48, -2], [14, 7]][i];
      return '<div class="pub-carte-f" style="left:' + pos[0] + '%;top:' + (i === 3 ? 40 : 10 + i * 8) + '%;--r:' + pos[1] + 'deg;--d:' + (150 + i * 120) + 'ms;z-index:' + (i + 1) + '" aria-hidden="true">' + vignetteLocale(f) + '<b>' + esc(f.nom) + '</b><small>' + F.taille(f.taille) + '</small></div>';
    }).join('');
    var expire = Date.parse(t.expire) < Date.now();
    var h = '<section class="pub-scene" aria-labelledby="pub-titre"><div class="pub-intro">' +
      '<div class="pub-de">' + avatarUtilisateur(a) + '<div><b>' + esc(a.nom) + '</b>vous refile ' + pluriel(t.fichiers.length, 'fichier') + '</div></div>' +
      '<h1 id="pub-titre">' + esc(t.titre) + '<span class="doux">.</span></h1>' +
      (t.message ? '<blockquote class="pub-mot">' + esc(t.message) + '<cite>' + esc(a.nom.split(' ')[0]) + ', ' + esc(F.date(t.cree)) + '</cite></blockquote>' : '') +
      '<div class="pub-faits"><span>' + ico('archive') + '<strong>' + F.taille(total) + '</strong></span><span>' + ico('horloge') + (expire ? '<strong>Expiré</strong>' : 'Disponible jusqu\'au <strong>' + esc(new Date(t.expire).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })) + '</strong>') + '</span><span>' + ico('telecharger') + pluriel(t.telechargements, 'téléchargement') + '</span></div>' +
      '<div class="pub-cta"><button class="btn btn-accent btn-l btn-dl" id="pub-tout" ' + (expire ? 'disabled' : '') + '><span class="remplissage"></span>' + ico('telecharger') + '<span class="lib">Tout télécharger (.zip)</span></button>' +
      (t.fichiers.length > 1 ? '<button class="btn btn-l" id="pub-voir-liste">' + ico('liste') + '<span>Voir les fichiers</span></button>' : '') + '</div></div>' +
      '<div class="pub-comptoir"><div class="plan"></div><div class="pub-pile">' + cartes + '</div></div></section>';
    h += '<section class="pub-fichiers" id="pub-fichiers" aria-labelledby="pub-liste-titre"><div class="pub-fichiers-in"><div><h2 id="pub-liste-titre">Les fichiers <small>' + pluriel(t.fichiers.length, 'fichier') + ' · ' + F.taille(total) + '</small></h2><ul class="pub-liste">' +
      t.fichiers.map(function (f, i) {
        var c = R.categorie(f.nom);
        return '<li class="pub-el" style="--i:' + i + '">' + vignetteLocale(f) + '<div style="min-width:0"><b>' + esc(f.nom) + '</b><small>' + F.taille(f.taille) + ' · ' + esc(R.extension(f.nom).toUpperCase()) + '</small></div>' +
          '<div class="gestes">' + (c === 'video' || c === 'audio' || c === 'image' || c === 'pdf' ? '<button class="btn btn-fantome" data-pub-apercu="' + i + '" aria-label="Aperçu de ' + esc(f.nom) + '">' + ico('oeil') + '<span class="btn-texte">Aperçu</span></button>' : '') +
          '<button class="btn btn-dl" data-pub-dl="' + i + '" aria-label="Télécharger ' + esc(f.nom) + '"><span class="remplissage"></span>' + ico('telecharger') + '<span class="btn-texte lib">Télécharger</span></button></div></li>';
      }).join('') + '</ul></div>' +
      '<aside class="pub-cote"><div class="pub-encart"><h3>' + ico('bouclier') + 'En toute confiance</h3><p>Ces fichiers viennent directement de chez ' + esc(a.nom.split(' ')[0]) + ', sans passer par un service tiers. Le lien est privé et expire automatiquement.</p></div>' +
      '<div class="pub-encart"><h3>' + ico('envoi') + 'Lui répondre avec des fichiers ?</h3><p>Demandez-lui un lien « File-moi » : vous pourrez déposer vos fichiers sans créer de compte.</p></div></aside></div></section>';
    return h;
  }
  function htmlDepot() {
    var d = R.demandes[0], a = R.utilisateur(d.auteur);
    var e = $('#ecran-public');
    var dp = e._depot || (e._depot = { fichiers: [], fini: false, nom: '' });
    if (dp.fini) return '<section class="pub-scene" style="grid-template-columns:1fr"><div class="depot-merci"><span class="fin-badge">' + ico('coche') + '</span><h2>Merci, c\'est déposé !</h2><p class="histo-sous">' + pluriel(dp.fichiers.length, 'fichier') + ' rangé' + (dp.fichiers.length > 1 ? 's' : '') + ' chez ' + esc(a.nom.split(' ')[0]) + '. Vous pouvez fermer cette page.</p><button class="btn" id="depot-encore">' + ico('plus') + 'Déposer d\'autres fichiers</button></div></section>';
    return '<section class="pub-scene" aria-labelledby="pub-titre"><div class="pub-intro">' +
      '<div class="pub-de">' + avatarUtilisateur(a) + '<div><b>' + esc(a.nom) + '</b>vous demande des fichiers</div></div>' +
      '<h1 id="pub-titre">' + esc(d.titre) + '<span class="doux">.</span></h1>' +
      '<blockquote class="pub-mot">Déposez ici toutes vos photos du mariage, en pleine qualité. Merci d\'avance !<cite>' + esc(a.nom.split(' ')[0]) + '</cite></blockquote>' +
      '<div class="pub-faits"><span>' + ico('archive') + 'Jusqu\'à <strong>' + F.taille(d.tailleMax) + '</strong></span><span>' + ico('horloge') + 'Ouvert jusqu\'au <strong>' + esc(new Date(d.expire).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })) + '</strong></span><span>' + ico('cadenas') + 'Vous ne voyez pas les dépôts des autres</span></div></div>' +
      '<div><div class="depot-grande" id="depot-grande">' + ico('envoi') + '<strong>Glissez vos fichiers ici</strong><span>photos, vidéos, tout ce que vous voulez</span><button class="btn btn-accent" id="depot-choisir">' + ico('plus') + 'Choisir des fichiers</button></div>' +
      '<div class="envoi-liste" id="depot-liste"></div>' +
      '<div class="champ" style="margin-top:16px"><label for="depot-nom">Votre prénom <span class="aide-champ">(pour qu\'on sache qui remercier)</span></label><input class="entree" id="depot-nom" autocomplete="given-name" value="' + esc(dp.nom) + '"></div>' +
      '<button class="btn btn-accent btn-l" id="depot-envoyer" style="width:100%" ' + (dp.fichiers.length ? '' : 'disabled') + '>' + ico('coche') + 'Déposer</button><p style="height:28px"></p></div></section>';
  }
  function rendreListeDepot() {
    var e = $('#ecran-public'), dp = e._depot, l = $('#depot-liste'); if (!l) return;
    l.innerHTML = dp.fichiers.map(function (f, i) { return '<div class="envoi-el" data-df="' + i + '">' + vignetteLocale(f) + '<b>' + esc(f.nom) + '</b><span class="gestes"></span><small></small><span class="barre-p"><i></i></span></div>'; }).join('');
    $('#depot-envoyer').disabled = !dp.fichiers.length;
    majDepot();
  }
  function majDepot() {
    var dp = $('#ecran-public')._depot; if (!dp) return;
    dp.fichiers.forEach(function (f, i) {
      var el = document.querySelector('[data-df="' + i + '"]'); if (!el) return;
      el.querySelector('i').style.transform = 'scaleX(' + (f.envoye / f.taille).toFixed(4) + ')';
      var s = el.querySelector('small'); s.textContent = f.envoye >= f.taille ? F.taille(f.taille) + ' · reçu' : F.taille(f.envoye) + ' sur ' + F.taille(f.taille); s.className = f.envoye >= f.taille ? 'ok' : '';
      el.classList.toggle('fini', f.envoye >= f.taille);
    });
  }
  function ajouterDepot(fl) {
    var dp = $('#ecran-public')._depot;
    Array.prototype.forEach.call(fl, function (f) { dp.fichiers.push({ nom: f.name, taille: f.size || 1, envoye: 0 }); });
    rendreListeDepot();
    if (dp.raf) return;
    var dernier = performance.now();
    var pas = function (now) {
      var dt = Math.min(.1, (now - dernier) / 1000); dernier = now;
      var f = dp.fichiers.find(function (x) { return x.envoye < x.taille; });
      if (!f || !document.contains($('#depot-liste'))) { dp.raf = null; majDepot(); return; }
      f.envoye = Math.min(f.taille, f.envoye + Math.max(f.taille / 1.2, 24 * Mo) * dt);
      majDepot();
      dp.raf = requestAnimationFrame(pas);
    };
    dp.raf = requestAnimationFrame(pas);
  }
  function telechargementPublic(btn, duree) {
    if (btn.dataset.fini) return;
    var r = btn.querySelector('.remplissage'), lib = btn.querySelector('.lib');
    var debut = performance.now();
    if (lib) lib.textContent = btn.id === 'pub-tout' ? 'Préparation du zip…' : 'En cours…';
    btn.setAttribute('aria-busy', 'true');
    (function pas(now) {
      var p = Math.min(1, (now - debut) / duree);
      r.style.transform = 'scaleX(' + p + ')';
      if (p < 1) { requestAnimationFrame(pas); return; }
      btn.dataset.fini = '1'; btn.removeAttribute('aria-busy');
      btn.querySelector('.ico').outerHTML = ico('coche');
      if (lib) lib.textContent = 'Téléchargé';
      annoncer('Téléchargement terminé');
    })(debut);
  }

  /* ===========================================================================
     ADMINISTRATION
     =========================================================================== */
  var adm = { onglet: 'utilisateurs', cheminDroits: '/photos/2026/Noël en famille', filtre: 'tout', qui: '', texte: '' };
  function rendreAdmin() {
    var a = $('#admin');
    var onglets = [['utilisateurs', 'Utilisateurs', 'utilisateur'], ['groupes', 'Groupes', 'groupe'], ['droits', 'Droits', 'cle'], ['racines', 'Racines', 'disque'], ['journal', 'Journal', 'journal']];
    a.innerHTML = '<div class="admin-tete"><div><h1>Administration</h1><p>' + esc(R.serveur.nom) + ' · ' + pluriel(R.utilisateurs.length, 'compte') + ' · ' + F.taille(R.serveur.espaceUtilise) + ' utilisés sur ' + F.taille(R.serveur.espaceTotal) + '</p></div></div>' +
      '<div class="admin-onglets" role="tablist" aria-label="Sections d\'administration">' + onglets.map(function (o) { return '<button role="tab" id="adm-' + o[0] + '" data-adm="' + o[0] + '" aria-selected="' + (adm.onglet === o[0]) + '" tabindex="' + (adm.onglet === o[0] ? 0 : -1) + '" aria-controls="adm-panneau">' + ico(o[2]) + o[1] + '</button>'; }).join('') + '</div>' +
      '<div class="admin-panneau" id="adm-panneau" role="tabpanel" aria-labelledby="adm-' + adm.onglet + '">' + panneauAdmin() + '</div>';
  }
  function panneauAdmin() {
    if (adm.onglet === 'utilisateurs') {
      return '<table class="tableau"><caption class="vh">Utilisateurs</caption><thead><tr><th scope="col">Personne</th><th scope="col">Rôle</th><th scope="col">Quota</th><th scope="col">2FA</th><th scope="col">Dernière connexion</th><th scope="col">Actif</th></tr></thead><tbody>' +
        R.utilisateurs.map(function (u) {
          var p = u.quota ? u.utilise / u.quota : 0;
          return '<tr class="' + (u.actif ? '' : 'desactive') + '"><td><div class="qui">' + avatarUtilisateur(u) + '<div><b>' + esc(u.nom) + '</b><small>' + esc(u.identifiant) + ' · ' + esc(u.email) + '</small></div></div></td>' +
            '<td><label class="vh" for="role-' + u.id + '">Rôle de ' + esc(u.nom) + '</label><select class="select" id="role-' + u.id + '" data-role="' + u.id + '">' + [['admin', 'Administrateur'], ['utilisateur', 'Utilisateur'], ['invite', 'Invité']].map(function (r) { return '<option value="' + r[0] + '"' + (u.role === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select></td>' +
            '<td><div class="quota">' + (u.quota ? '<div class="jauge' + (p > .8 ? ' alerte' : '') + '" role="meter" aria-label="Quota de ' + esc(u.nom) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(p * 100) + '"><i style="--p:' + p.toFixed(3) + '"></i></div><small><span>' + F.taille(u.utilise) + '</span><span>' + F.taille(u.quota) + '</span></small>' : '<small><span>' + F.taille(u.utilise) + ' · illimité</span></small>') + '</div></td>' +
            '<td>' + (u.totp ? '<span class="pastille ok">' + ico('bouclier') + 'Activée</span>' : '<span class="pastille neutre">Non</span>') + '</td>' +
            '<td style="color:var(--encre-2)">' + esc(F.date(u.derniereConnexion)) + '</td>' +
            '<td><button class="interrupteur" role="switch" data-actif="' + u.id + '" aria-checked="' + u.actif + '" aria-label="Compte de ' + esc(u.nom) + ' actif" ' + (u.id === 'u1' ? 'disabled title="Vous ne pouvez pas désactiver votre propre compte"' : '') + '></button></td></tr>';
        }).join('') + '</tbody></table>';
    }
    if (adm.onglet === 'groupes') {
      return '<div class="groupes-grille">' + R.groupes.map(function (g) {
        return '<section class="groupe-carte" aria-labelledby="g-' + g.id + '"><div class="haut"><span class="avatar avatar-l groupe" style="--h:' + g.couleur + '">' + ico('groupe') + '</span><div><h3 id="g-' + g.id + '">' + esc(g.nom) + '</h3><p>' + esc(g.description) + '</p></div></div>' +
          '<ul class="membres">' + g.membres.map(function (id) { var u = R.utilisateur(id); return '<li class="membre">' + avatarUtilisateur(u, 'avatar-s') + '<span>' + esc(u.nom) + '</span><button class="btn-icone" data-retirer-membre="' + g.id + ':' + id + '" aria-label="Retirer ' + esc(u.nom) + ' du groupe ' + esc(g.nom) + '">' + ico('croix', 'ico-s') + '</button></li>'; }).join('') + '</ul>' +
          '<label class="vh" for="ajout-' + g.id + '">Ajouter un membre à ' + esc(g.nom) + '</label><select class="select" id="ajout-' + g.id + '" data-ajout-membre="' + g.id + '"><option value="">+ Ajouter un membre</option>' + R.utilisateurs.filter(function (u) { return g.membres.indexOf(u.id) < 0; }).map(function (u) { return '<option value="' + u.id + '">' + esc(u.nom) + '</option>'; }).join('') + '</select></section>';
      }).join('') + '</div>';
    }
    if (adm.onglet === 'droits') return htmlDroits();
    if (adm.onglet === 'racines') {
      return '<div class="racines-grille">' + R.racines.map(function (r) {
        var p = r.utilise / r.capacite;
        return '<section class="racine-carte" aria-labelledby="r-' + r.id + '"><div class="haut"><span class="vg vg-dossier" style="--h:' + teinteDe(R.trouver('/' + r.id)) + '">' + ico('dossier') + '</span><h3 id="r-' + r.id + '">' + esc(r.nom) + '</h3>' +
          '<div class="segmente" role="radiogroup" aria-label="Mode de ' + esc(r.nom) + '"><button role="radio" data-mode="' + r.id + ':ro" aria-checked="' + (r.mode === 'ro') + '">Lecture seule</button><button role="radio" data-mode="' + r.id + ':rw" aria-checked="' + (r.mode === 'rw') + '">Lecture-écriture</button></div></div>' +
          '<div><code>' + esc(r.source) + '</code> → <code>' + esc(r.chemin) + '</code></div><div class="jauge"><i style="--p:' + p.toFixed(3) + '"></i></div><small style="color:var(--encre-2)">' + F.taille(r.utilise) + ' utilisés sur ' + F.taille(r.capacite) + ' (' + Math.round(p * 100) + ' %)</small></section>';
      }).join('') + '</div>';
    }
    return htmlJournal();
  }
  function htmlDroits() {
    var ch = adm.cheminDroits;
    function arbre(n, niveau) {
      var ds = n.enfants.filter(function (e) { return e.type === 'dossier'; });
      var ouvert = ch === n.chemin || ch.indexOf(n.chemin === '/' ? '/' : n.chemin + '/') === 0;
      return '<li role="treeitem" data-dchemin="' + esc(n.chemin) + '" aria-level="' + niveau + '" aria-selected="' + (ch === n.chemin) + '" ' + (ds.length ? 'aria-expanded="' + ouvert + '"' : '') + ' tabindex="' + (ch === n.chemin ? 0 : -1) + '"><div class="noeud"><span class="fleche' + (ds.length ? '' : ' rien') + '">' + ico('chevron-d', 'ico-s') + '</span>' + ico('dossier', 'd') + '<span>' + esc(nomAffiche(n)) + '</span>' + (R.droits.some(function (d) { return d.chemin === n.chemin; }) ? ' <span class="pastille accent" style="height:18px;font-size:10.5px">règle</span>' : '') + '</div>' +
        (ds.length && ouvert ? '<ul role="group">' + ds.map(function (d) { return arbre(d, niveau + 1); }).join('') + '</ul>' : '') + '</li>';
    }
    // Sujets : règles directes + héritées (la plus proche par sujet)
    var lignes = [];
    var cles = {};
    R.droits.slice().sort(function (a, b) { return b.chemin.length - a.chemin.length; }).forEach(function (d) {
      var k = d.sujet.type + d.sujet.id;
      if (cles[k]) return;
      if (ch === d.chemin || ch.indexOf(d.chemin + '/') === 0) { cles[k] = 1; lignes.push({ d: d, herite: d.chemin !== ch }); }
    });
    var h = '<div class="droits-mise"><div class="droits-arbre"><ul class="arbre" role="tree" aria-label="Dossiers">' + R.arbre.enfants.map(function (r) { return arbre(r, 1); }).join('') + '</ul></div><div>' +
      '<h2 style="font-size:22px;margin-bottom:4px">' + esc(nomCheminAffiche(ch)) + '</h2><p class="histo-sous">Les règles s\'appliquent aussi aux sous-dossiers. La règle la plus proche l\'emporte.' + (lectureSeule(ch) ? ' Cette racine est en lecture seule : écrire et supprimer sont impossibles pour tous.' : '') + '</p>' +
      '<table class="tableau matrice"><caption class="vh">Droits sur ' + esc(nomCheminAffiche(ch)) + '</caption><thead><tr><th scope="col">Qui</th><th scope="col" class="c">Lire</th><th scope="col" class="c">Écrire</th><th scope="col" class="c">Supprimer</th><th scope="col" class="c">Partager</th><th scope="col">Origine</th></tr></thead><tbody>';
    h += '<tr><td><div class="qui">' + avatarUtilisateur(R.moi, 'avatar-s') + '<div><b>Administrateurs</b><small>rôle</small></div></div></td>' + ['', '', '', ''].map(function () { return '<td class="c"><span class="coche-droit" role="img" aria-label="Autorisé" aria-checked="true" style="opacity:.6">' + ico('coche') + '</span></td>'; }).join('') + '<td><span class="source">' + ico('bouclier') + 'toujours tout</span></td></tr>';
    lignes.forEach(function (l) {
      var d = l.d, s = d.sujet.type === 'groupe' ? R.groupe(d.sujet.id) : R.utilisateur(d.sujet.id);
      var nom = s.nom;
      h += '<tr class="' + (l.herite ? 'herite' : '') + '"><td><div class="qui">' + (d.sujet.type === 'groupe' ? '<span class="avatar avatar-s groupe" style="--h:' + s.couleur + '">' + ico('groupe', 'ico-s') + '</span>' : avatarUtilisateur(s, 'avatar-s')) + '<div><b>' + esc(nom) + '</b><small>' + (d.sujet.type === 'groupe' ? pluriel(s.membres.length, 'membre') : 'personne') + '</small></div></div></td>' +
        ['lire', 'ecrire', 'supprimer', 'partager'].map(function (k) { return '<td class="c"><button class="coche-droit" role="checkbox" data-droit="' + d.id + ':' + k + '" aria-checked="' + d[k] + '" aria-label="' + esc(nom) + ' : ' + { lire: 'lire', ecrire: 'écrire', supprimer: 'supprimer', partager: 'partager' }[k] + (l.herite ? ' (hérité, cliquer crée une règle ici)' : '') + '">' + ico('coche') + '</button></td>'; }).join('') +
        '<td>' + (l.herite ? '<span class="source">' + ico('fleche-haut') + 'hérité de ' + esc(d.chemin) + '</span>' : '<span class="pastille accent">règle directe</span>') + '</td></tr>';
    });
    h += '</tbody></table><p class="histo-sous" style="margin-top:12px">Exemple : Jean Laurent (invité) a ici « ' + Object.keys(R.droitsEffectifs('u6', ch)).filter(function (k) { return R.droitsEffectifs('u6', ch)[k] === true; }).join(', ') + ' » (' + esc(R.droitsEffectifs('u6', ch).source) + ').</p></div></div>';
    return h;
  }
  var ACTIONS_JOURNAL = { telechargement: ['Téléchargement', 'telecharger'], partage: ['Partage', 'lien'], upload: ['Envoi', 'envoi'], modification: ['Modification', 'texte'], transfert: ['Transfert', 'envoyer'], creation: ['Création', 'plus'], consultation: ['Consultation', 'oeil'], suppression: ['Suppression', 'corbeille'], connexion: ['Connexion', 'utilisateur'], droits: ['Droits', 'cle'], depot: ['Dépôt File-moi', 'boite'], 'echec-connexion': ['Échec de connexion', 'alerte'] };
  function htmlJournal() {
    var filtres = [['tout', 'Tout'], ['partage', 'Partages'], ['fichiers', 'Fichiers'], ['securite', 'Sécurité']];
    var groupesF = { partage: ['partage', 'transfert', 'telechargement', 'consultation', 'depot'], fichiers: ['upload', 'modification', 'creation', 'suppression'], securite: ['connexion', 'echec-connexion', 'droits'] };
    var l = R.activite.filter(function (a) {
      if (adm.filtre !== 'tout' && groupesF[adm.filtre].indexOf(a.action) < 0) return false;
      if (adm.qui && a.qui !== adm.qui) return false;
      if (adm.texte && sansAccents(a.cible + ' ' + (a.detail || '')).indexOf(sansAccents(adm.texte)) < 0) return false;
      return true;
    });
    var h = '<div class="filtres"><div class="puces" role="radiogroup" aria-label="Type d\'activité">' + filtres.map(function (f) { return '<button class="puce" role="radio" data-filtre="' + f[0] + '" aria-checked="' + (adm.filtre === f[0]) + '" tabindex="' + (adm.filtre === f[0] ? 0 : -1) + '">' + f[1] + '</button>'; }).join('') + '</div>' +
      '<label class="vh" for="j-qui">Personne</label><select class="select" id="j-qui"><option value="">Tout le monde</option>' + R.utilisateurs.map(function (u) { return '<option value="' + u.id + '"' + (adm.qui === u.id ? ' selected' : '') + '>' + esc(u.nom) + '</option>'; }).join('') + '<option value="externe"' + (adm.qui === 'externe' ? ' selected' : '') + '>Visiteurs sans compte</option></select>' +
      '<label class="vh" for="j-texte">Filtrer par fichier</label><input class="entree" id="j-texte" type="search" placeholder="Filtrer par fichier ou dossier" value="' + esc(adm.texte) + '"><span class="pastille neutre" aria-live="polite">' + pluriel(l.length, 'événement') + '</span></div>';
    if (!l.length) return h + '<div class="vide"><h3>Aucun événement</h3><p>Aucune activité ne correspond à ces filtres.</p></div>';
    h += '<table class="tableau"><caption class="vh">Journal d\'activité</caption><thead><tr><th scope="col">Quand</th><th scope="col">Qui</th><th scope="col">Action</th><th scope="col">Sur</th></tr></thead><tbody>' +
      l.map(function (a) {
        var u = R.utilisateur(a.qui), act = ACTIONS_JOURNAL[a.action] || [a.action, 'info'];
        return '<tr><td style="white-space:nowrap;color:var(--encre-2)">' + esc(F.date(a.quand)) + '<br><small>' + esc(F.heure(a.quand)) + '</small></td>' +
          '<td>' + (u ? '<div class="qui">' + avatarUtilisateur(u, 'avatar-s') + '<b>' + esc(u.nom) + '</b></div>' : '<div><b>' + (a.qui === 'externe' ? 'Visiteur' : 'Inconnu') + '</b><br><span class="ip">' + esc(a.ip || '') + '</span></div>') + '</td>' +
          '<td><span class="journal-action' + (a.action === 'echec-connexion' || a.action === 'suppression' ? ' danger' : '') + '">' + ico(act[1]) + act[0] + '</span></td>' +
          '<td style="max-width:420px;word-break:break-word">' + esc(a.cible || '') + (a.nombre ? ' <span class="pastille neutre">' + a.nombre + ' fichiers</span>' : '') + (a.detail ? '<br><small style="color:var(--encre-2)">' + esc(a.detail) + '</small>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>';
    return h;
  }

  /* ===========================================================================
     ÉCRANS
     =========================================================================== */
  function montrerEcran(nom) {
    var app = $('#ecran-app'), cxE = $('#ecran-connexion'), pub = $('#ecran-public');
    $$('dialog').forEach(function (d) { if (d.open) { d._origine = null; d.close(); } });
    fermerMenu(false);
    cxE.hidden = nom !== 'connexion';
    pub.hidden = nom !== 'public' && nom !== 'depot' && nom !== 'protege';
    app.hidden = !cxE.hidden || !pub.hidden;
    document.body.style.overflow = '';
    if (nom === 'connexion') { rendreConnexion(); document.title = 'Connexion · Re:File'; return; }
    if (!pub.hidden) {
      pub._deverrouille = false; pub._depot = null;
      rendrePublic(nom === 'public' ? 'telechargement' : nom === 'depot' ? 'depot' : nom === 'protege' ? 'protege' : nom);
      document.title = (nom === 'depot' ? 'Déposer des fichiers' : 'Fichiers refilés') + ' · Re:File';
      var h = pub.querySelector('h1'); if (h && etat.depuisApp) { h.tabIndex = -1; h.focus(); }
      return;
    }
    document.title = 'Re:File · Le Comptoir';
    montrerEcranApp(nom === 'admin' ? 'admin' : 'explorateur');
    if (nom === 'partage') ouvrirDepliant('lien');
    if (nom === 'transfert') ouvrirDepliant('transfert');
  }
  function montrerEcranApp(nom) {
    etat.ecran = nom;
    $('#ecran-app').classList.toggle('mode-admin', nom === 'admin');
    $('#explorateur').hidden = nom === 'admin';
    $('#admin').hidden = nom !== 'admin';
    if (nom === 'admin') rendreAdmin(); else rendreExplorateur();
    rendreLieux(); rendreComptoir(); rendreHistorique();
    fermerTiroir();
  }
  function voirPublic(quoi) {
    etat.depuisApp = true;
    montrerEcran(quoi === 'depot' ? 'depot' : 'public');
    if (quoi === 'dernier') { rendrePublic('dernier'); }
  }

  /* Tiroir des lieux (tablette, mobile) */
  function ouvrirTiroir() { $('#lieux').classList.add('ouvert'); $('#voile-tiroir').hidden = false; $('#btn-tiroir').setAttribute('aria-expanded', 'true'); var b = $('#lieux button'); if (b) b.focus(); }
  function fermerTiroir() { var l = $('#lieux'); if (!l.classList.contains('ouvert')) return; l.classList.remove('ouvert'); $('#voile-tiroir').hidden = true; $('#btn-tiroir').setAttribute('aria-expanded', 'false'); }

  /* Sélecteur de fichiers caché, réutilisable */
  var choixFichiers = document.createElement('input');
  choixFichiers.type = 'file'; choixFichiers.multiple = true; choixFichiers.hidden = true; choixFichiers.setAttribute('aria-hidden', 'true');
  document.body.appendChild(choixFichiers);
  var apresChoix = null;
  function demanderFichiers(f) { apresChoix = f; choixFichiers.value = ''; choixFichiers.click(); }
  choixFichiers.addEventListener('change', function () { if (apresChoix && choixFichiers.files.length) apresChoix(Array.prototype.slice.call(choixFichiers.files)); });

  function envoyerDansDossier(fichiers, chemin) {
    var dest = R.trouver(chemin);
    if (!dest || !verifierEcriture(chemin, 'envoyer des fichiers ici')) return;
    var total = fichiers.reduce(function (s, f) { return s + (f.size || 0); }, 0);
    var t = toast('Envoi de ' + pluriel(fichiers.length, 'fichier') + ' dans « ' + esc(nomAffiche(dest)) + ' »', { icone: 'envoi', sous: F.taille(total), progres: true, persistant: true });
    var debut = performance.now(), duree = Math.min(4000, 900 + total / (60 * Mo) * 1000);
    (function pas(now) {
      var p = Math.min(1, (now - debut) / duree); t.progres(p);
      if (p < 1) { requestAnimationFrame(pas); return; }
      t.fermer();
      var crees = fichiers.map(function (f) { var n = { type: 'fichier', nom: nomLibre(dest, f.name), taille: f.size || 0, modifie: new Date().toISOString(), auteur: 'u1' }; dest.enfants.push(n); reindexer(n, cheminDans(dest, n.nom)); return n; });
      apresModif();
      crees.forEach(function (n) { var el = elDe(n); if (el) el.classList.add('nouveau'); });
      toast(pluriel(crees.length, 'fichier envoyé', 'fichiers envoyés') + ' dans « ' + esc(nomAffiche(dest)) + ' »', { icone: 'envoi', annuler: function () { crees.forEach(function (n) { var i = dest.enfants.indexOf(n); if (i >= 0) dest.enfants.splice(i, 1); }); apresModif(); } });
    })(debut);
  }

  /* ===========================================================================
     ÉVÉNEMENTS : clics délégués
     =========================================================================== */
  function changerVue(v) {
    etat.vue = v;
    var go = function () { rendreExplorateur(); };
    if (document.startViewTransition && !reduit()) document.startViewTransition(go); else go();
    setTimeout(function () { if (etat.focus) focaliser(etat.focus); }, 0);
  }
  function trier(cle) {
    if (etat.tri.cle === cle) etat.tri.sens *= -1; else { etat.tri.cle = cle; etat.tri.sens = cle === 'nom' ? 1 : -1; }
    rendreExplorateur();
    annoncer('Tri par ' + { nom: 'nom', modifie: 'date', taille: 'taille' }[cle] + (etat.tri.sens > 0 ? ' croissant' : ' décroissant'));
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var b;
    if ((b = t.closest('#maquette-btn'))) { var l = $('#maquette-liste'); l.hidden = !l.hidden; b.setAttribute('aria-expanded', String(!l.hidden)); return; }
    if ((b = t.closest('[data-aller]')) && !t.closest('#lieux') || (b = t.closest('#lieux [data-aller]'))) { e.preventDefault(); if (etat.ecran !== 'explorateur') { montrerEcranApp('explorateur'); } aller(b.dataset.aller); return; }
    if ((b = t.closest('[data-depliant]'))) { fermerTiroir(); ouvrirDepliant(b.dataset.depliant); return; }
    if ((b = t.closest('[data-ecran]'))) { montrerEcranApp(b.dataset.ecran); $('#centre').focus(); return; }
    if ((b = t.closest('[data-tri]'))) { trier(b.dataset.tri); return; }
    if ((b = t.closest('.bascule [data-vue]'))) { if (etat.vue !== b.dataset.vue) changerVue(b.dataset.vue); return; }
    if (t.closest('#btn-nouveau-dossier') || t.closest('#btn-vide-dossier')) { nouveauDossier(); return; }
    if (t.closest('#btn-envoyer-ici') || t.closest('#btn-vide-envoyer')) { var ch = etat.chemin; demanderFichiers(function (fl) { envoyerDansDossier(fl, ch); }); return; }
    if (t.closest('#btn-vide-comptoir')) { rangerComptoir('deplacer', R.trouver(etat.chemin)); return; }
    if (t.closest('#btn-effacer-recherche') || t.closest('#btn-effacer-recherche-2')) { effacerRecherche(); $('#champ-recherche').focus(); return; }
    if (t.closest('#lien-accueil')) { e.preventDefault(); montrerEcranApp('explorateur'); aller('/'); return; }
    if (t.closest('#btn-palette')) { ouvrirPalette(); return; }
    if (t.closest('#btn-aide')) { ouvrirAide(); return; }
    if (t.closest('.btn-theme')) { basculerTheme(); return; }
    if ((b = t.closest('#btn-moi'))) { menuCompte(b); return; }
    if (t.closest('#btn-tiroir')) { ouvrirTiroir(); return; }
    if (t.closest('#voile-tiroir')) { fermerTiroir(); return; }
    if (t.closest('#btn-recherche-mobile')) { var r = $('.recherche'); r.classList.add('ouverte'); $('#champ-recherche').focus(); return; }
    // Comptoir
    if ((b = t.closest('[data-retirer]'))) { e.stopPropagation(); retirerDuComptoir(b.dataset.retirer); return; }
    if ((b = t.closest('[data-personne]'))) { refilerA(personne(b.dataset.personne) || { id: 'nouveau' }); return; }
    if ((b = t.closest('[data-action]'))) { if (b.getAttribute('aria-disabled') === 'true' && b.dataset.action !== 'lien' && b.dataset.action !== 'transfert') { toast('Le comptoir est vide : posez-y des fichiers (glisser, ou touche C)', { icone: 'info' }); return; } actionComptoir(b.dataset.action); return; }
    if (t.closest('#btn-vider')) { viderComptoir(); return; }
    if (t.closest('#btn-ajouter-local')) { demanderFichiers(poserLocaux); return; }
    if (t.closest('#feuille-poignee')) { if (!feuille.aGlisse) basculerFeuille(); feuille.aGlisse = false; return; }
    // Historique
    if ((b = t.closest('[data-copier-lien]'))) { copier(b.dataset.copierLien); b.innerHTML = ico('coche', 'ico-s') + 'Copié'; toast('Lien copié', { duree: 2200, sous: esc(b.dataset.copierLien.replace('https://', '')) }); return; }
    if ((b = t.closest('[data-reposer]'))) {
      var en = etat.historique.find(function (h) { return h.id === b.dataset.reposer; });
      if (en) { var noeuds = en.items.filter(function (it) { return !it.local; }).map(function (it) { return it.noeud; }); poserSurComptoir(noeuds, { depuis: noeuds.map(function () { return b; }) }); }
      return;
    }
    if ((b = t.closest('[data-voir-public]'))) { voirPublic(b.dataset.voirPublic); return; }
    if ((b = t.closest('[data-voir-depot]'))) { voirPublic('depot'); return; }
    if (t.closest('#btn-retour-app')) { etat.depuisApp = false; montrerEcran('explorateur'); return; }
  });

  /* Explorateur : clics, double-clics, menu contextuel */
  var explo = $('#explorateur');
  var supprimerClic = false;
  explo.addEventListener('click', function (e) {
    var el = e.target.closest('.el'); if (!el) return;
    if (supprimerClic) { supprimerClic = false; return; }
    var n = etat.elements[+el.dataset.i];
    var mini = e.target.closest('.mini');
    if (mini) {
      e.stopPropagation();
      var cible = etat.selection.has(n) ? selectionListe() : [n];
      if (mini.dataset.act === 'comptoir') poserSurComptoir(cible, { depuis: cible.map(function (x) { return elDe(x); }) });
      else if (mini.dataset.act === 'lien') partagerDirect(cible);
      else { var r = mini.getBoundingClientRect(); menuElement(cible, r.left, r.bottom + 4, el); }
      return;
    }
    if (e.target.closest('.case')) { basculerCase(n); return; }
    if (mobile() && !etat.modeSelection && pointeur === 'touch') { ouvrir(n); return; }
    cliquerElement(n, e);
  });
  explo.addEventListener('dblclick', function (e) {
    var el = e.target.closest('.el'); if (!el || e.target.closest('.mini, .case, input')) return;
    ouvrir(etat.elements[+el.dataset.i]);
  });
  explo.addEventListener('contextmenu', function (e) {
    var el = e.target.closest('.el'); if (!el) return;
    e.preventDefault();
    var n = etat.elements[+el.dataset.i];
    if (!etat.selection.has(n)) { etat.selection.clear(); etat.selection.add(n); etat.ancre = n; majSelectionVisuelle(); }
    focaliser(n);
    menuElement(selectionListe(), e.clientX, e.clientY, el);
  });

  /* Appui long (tactile) = mode sélection */
  var pointeur = 'mouse', appui = null;
  document.addEventListener('pointerdown', function (e) { pointeur = e.pointerType; }, true);
  explo.addEventListener('pointerdown', function (e) {
    var el = e.target.closest('.el');
    if (!el || e.pointerType === 'mouse') return;
    var x = e.clientX, y = e.clientY;
    el.classList.add('appui');
    appui = { el: el, x: x, y: y, t: setTimeout(function () {
      var n = etat.elements[+el.dataset.i];
      etat.modeSelection = true; etat.selection.add(n); etat.ancre = n;
      if (navigator.vibrate) navigator.vibrate(12);
      supprimerClic = true; el.classList.remove('appui');
      majSelectionVisuelle(); annoncer('Mode sélection. ' + pluriel(etat.selection.size, 'élément sélectionné', 'éléments sélectionnés'));
    }, 480) };
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { explo.addEventListener(ev, function () { if (appui) { clearTimeout(appui.t); appui.el.classList.remove('appui'); appui = null; } }); });
  explo.addEventListener('pointermove', function (e) { if (appui && Math.hypot(e.clientX - appui.x, e.clientY - appui.y) > 10) { clearTimeout(appui.t); appui.el.classList.remove('appui'); appui = null; } });
  explo.addEventListener('contextmenu', function (e) { if (pointeur === 'touch') e.preventDefault(); }, true);

  /* Lasso (rectangle de sélection) à la souris */
  var lasso = null;
  explo.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    var zone = e.target.closest('#zone-liste'); if (!zone || e.target.closest('.el, button, input')) return;
    var r = zone.getBoundingClientRect();
    lasso = { zone: zone, x0: e.clientX - r.left, y0: e.clientY - r.top + zone.scrollTop, div: null, base: (e.ctrlKey || e.metaKey) ? new Set(etat.selection) : new Set(), raf: null, ex: e.clientX, ey: e.clientY };
    if (!e.ctrlKey && !e.metaKey) { etat.selection.clear(); majSelectionVisuelle(); }
    zone.setPointerCapture(e.pointerId);
  });
  explo.addEventListener('pointermove', function (e) {
    if (!lasso) return;
    lasso.ex = e.clientX; lasso.ey = e.clientY;
    if (lasso.raf) return;
    lasso.raf = requestAnimationFrame(function () {
      lasso.raf = null; if (!lasso) return;
      var z = lasso.zone, r = z.getBoundingClientRect();
      var x1 = lasso.ex - r.left, y1 = lasso.ey - r.top + z.scrollTop;
      if (!lasso.div) { if (Math.hypot(x1 - lasso.x0, y1 - lasso.y0) < 6) return; lasso.div = document.createElement('div'); lasso.div.className = 'lasso'; z.appendChild(lasso.div); }
      var gx = Math.min(lasso.x0, x1), gy = Math.min(lasso.y0, y1), w = Math.abs(x1 - lasso.x0), h = Math.abs(y1 - lasso.y0);
      lasso.div.style.cssText = 'left:' + gx + 'px;top:' + gy + 'px;width:' + w + 'px;height:' + h + 'px';
      var sel = new Set(lasso.base);
      $$('.el', z).forEach(function (el) {
        var er = el.getBoundingClientRect(), ex = er.left - r.left, ey = er.top - r.top + z.scrollTop;
        if (ex < gx + w && ex + er.width > gx && ey < gy + h && ey + er.height > gy) sel.add(etat.elements[+el.dataset.i]);
      });
      etat.selection = sel; majSelectionVisuelle();
    });
  });
  explo.addEventListener('pointerup', function () {
    if (!lasso) return;
    if (lasso.div) { lasso.div.remove(); var s = selectionListe(); if (s.length) { etat.ancre = s[0]; focaliser(s[s.length - 1]); } annoncer(pluriel(s.length, 'élément sélectionné', 'éléments sélectionnés')); }
    lasso = null;
  });

  /* ===========================================================================
     CLAVIER
     =========================================================================== */
  function colonnesGrille() {
    var els = $$('#liste .el'); if (els.length < 2 || etat.vue !== 'grille') return 1;
    var top = els[0].offsetTop, n = 0;
    for (var i = 0; i < els.length && els[i].offsetTop === top; i++) n++;
    return Math.max(1, n);
  }
  document.addEventListener('keydown', function (e) {
    var k = e.key, mod = e.ctrlKey || e.metaKey;
    if (mod && (k === 'k' || k === 'K')) { e.preventDefault(); if ($('#ecran-app').hidden) return; ouvrirPalette(); return; }
    if (!$('#menu-ctx').hidden) return;
    if (dialogueOuvert()) {
      var ap = $('#apercu');
      if (ap.open && !dansChamp(e)) {
        if (k === 'ArrowRight') { var s = ap.querySelector('[data-ap="suiv"]'); if (s) { e.preventDefault(); s.click(); } }
        else if (k === 'ArrowLeft') { var p = ap.querySelector('[data-ap="prec"]'); if (p) { e.preventDefault(); p.click(); } }
        else if (k === ' ' && !e.target.closest('button')) { e.preventDefault(); fermerDialogue(ap); }
      }
      return;
    }
    if ($('#ecran-app').hidden) return;
    if (dansChamp(e)) {
      if (k === 'Escape' && e.target.id === 'champ-recherche') { e.preventDefault(); if (e.target.value) { e.target.value = ''; effacerRecherche(); } else { e.target.blur(); $('.recherche').classList.remove('ouverte'); var f = etat.focus; if (f) focaliser(f); } }
      if (k === 'ArrowDown' && e.target.id === 'champ-recherche' && etat.elements.length) { e.preventDefault(); focaliser(etat.elements[0], true); }
      if (k === 'Enter' && e.target.id === 'champ-recherche' && etat.elements.length) { e.preventDefault(); focaliser(etat.elements[0], true); }
      return;
    }
    if (k === '/' ) { e.preventDefault(); var c = $('#champ-recherche'); $('.recherche').classList.add('ouverte'); c.focus(); c.select(); return; }
    if (k === '?') { e.preventDefault(); ouvrirAide(); return; }
    if (e.shiftKey && (k === 'D' || k === 'd') && !mod) { e.preventDefault(); basculerTheme(); return; }
    if (etat.ecran !== 'explorateur') { if (k === 'Escape') fermerTiroir(); return; }
    var dansListe = e.target.closest && (e.target.closest('#liste') || e.target === document.body || e.target.closest('#zone-liste') || e.target.id === 'centre');
    var dansComptoir = e.target.closest && e.target.closest('#comptoir');
    if (dansComptoir) {
      var o = e.target.closest('.objet');
      if (o && (k === 'Delete' || k === 'Backspace')) { e.preventDefault(); retirerDuComptoir(o.dataset.item); return; }
      if (o && (k === 'ArrowRight' || k === 'ArrowLeft')) { e.preventDefault(); var os = $$('.objet'), i = os.indexOf(o); var n2 = os[i + (k === 'ArrowRight' ? 1 : -1)]; if (n2) n2.focus(); return; }
      if (o && (k === 'Enter' || k === ' ')) { e.preventDefault(); var it = etat.comptoir.find(function (x) { return x.id === o.dataset.item; }); if (it && !it.local) ouvrirApercu(it.noeud, etat.comptoir.filter(function (x) { return !x.local && x.noeud.type === 'fichier'; }).map(function (x) { return x.noeud; })); return; }
    }
    // Raccourcis du comptoir, valables partout dans l'app
    if (!mod && !e.altKey) {
      if ((k === 'c' || k === 'C') && e.shiftKey) { e.preventDefault(); viderComptoir(); return; }
      if (k === 'c' || k === 'C') { if (!dansComptoir) { e.preventDefault(); poserSurComptoir(cibleActions()); } return; }
      if (k === 'l' || k === 'L') { e.preventDefault(); ouvrirDepliant('lien'); return; }
      if (k === 't' || k === 'T') { e.preventDefault(); ouvrirDepliant('transfert'); return; }
      if (k === 'n' || k === 'N') { e.preventDefault(); nouveauDossier(); return; }
      if (k === 'g' || k === 'G') { e.preventDefault(); changerVue(etat.vue === 'liste' ? 'grille' : 'liste'); return; }
    }
    if (!dansListe) { if (k === 'Escape') fermerTiroir(); return; }
    var l = etat.elements, idx = l.indexOf(etat.focus);
    if (idx < 0) idx = 0;
    var cols = colonnesGrille();
    var deplacerFocus = function (j) {
      j = Math.max(0, Math.min(l.length - 1, j));
      var n = l[j]; if (!n) return;
      if (e.shiftKey) {
        if (!etat.ancre) etat.ancre = l[idx];
        var a = l.indexOf(etat.ancre); etat.selection.clear();
        for (var q = Math.min(a, j); q <= Math.max(a, j); q++) etat.selection.add(l[q]);
        majSelectionVisuelle();
      } else if (!mod) { etat.ancre = n; }
      focaliser(n, true);
    };
    if (k === 'ArrowDown') { e.preventDefault(); if (e.altKey) ouvrir(l[idx]); else deplacerFocus(idx + cols); }
    else if (k === 'ArrowUp') { e.preventDefault(); if (e.altKey) remonter(); else deplacerFocus(idx - cols); }
    else if (k === 'ArrowRight' && etat.vue === 'grille') { e.preventDefault(); deplacerFocus(idx + 1); }
    else if (k === 'ArrowLeft' && etat.vue === 'grille') { e.preventDefault(); deplacerFocus(idx - 1); }
    else if (k === 'Home') { e.preventDefault(); deplacerFocus(0); }
    else if (k === 'End') { e.preventDefault(); deplacerFocus(l.length - 1); }
    else if (k === 'Enter') { e.preventDefault(); ouvrir(l[idx]); }
    else if (k === ' ') {
      e.preventDefault();
      if (mod) { basculerCase(l[idx]); return; }
      var n = l[idx]; if (n && n.type === 'fichier') ouvrirApercu(n); else if (n) basculerCase(n);
    }
    else if (k === 'Backspace') { e.preventDefault(); remonter(); }
    else if (k === 'F2') { e.preventDefault(); renommer(l[idx]); }
    else if (k === 'Delete') { e.preventDefault(); supprimer(cibleActions()); }
    else if (mod && (k === 'a' || k === 'A')) { e.preventDefault(); toutSelectionner(); }
    else if (k === 'Escape') { if (etat.selection.size) { e.preventDefault(); viderSelection(); annoncer('Sélection vidée'); } else if (etat.recherche) effacerRecherche(); }
    else if (k === 'ContextMenu' || (k === 'F10' && e.shiftKey)) {
      e.preventDefault();
      var cible = cibleActions(); if (!cible.length) return;
      var el = elDe(etat.focus) || elDe(cible[0]); var r = el.getBoundingClientRect();
      menuElement(cible, r.left + 60, r.top + r.height / 2, el);
    }
  });

  /* Recherche instantanée */
  $('#champ-recherche').addEventListener('input', function (e) {
    clearTimeout(minuterieRecherche);
    var v = e.target.value;
    minuterieRecherche = setTimeout(function () { rechercher(v); }, 60);
  });
  $('#champ-recherche').addEventListener('blur', function () { if (!this.value) $('.recherche').classList.remove('ouverte'); });

  /* ===========================================================================
     GLISSER-DÉPOSER
     =========================================================================== */
  var glisse = null;
  function fantome(items) {
    var f = $('#fantome');
    f.innerHTML = '<div class="pile">' + items.slice(0, 3).reverse().map(function (it) { return '<div class="feuille">' + (it.local ? vignetteLocale(it) : vignette(it.noeud || it)) + '<span>' + esc(it.local ? it.nom : nomAffiche(it.noeud || it)) + '</span></div>'; }).join('') + (items.length > 1 ? '<span class="compte">' + items.length + '</span>' : '') + '</div>';
    return f;
  }
  document.addEventListener('dragstart', function (e) {
    var el = e.target.closest && e.target.closest('.el, .objet');
    if (!el) return;
    if (el.classList.contains('el')) {
      var n = etat.elements[+el.dataset.i];
      if (!etat.selection.has(n)) { etat.selection.clear(); etat.selection.add(n); etat.ancre = n; majSelectionVisuelle(); }
      var noeuds = selectionListe();
      glisse = { source: 'explorateur', noeuds: noeuds };
      noeuds.forEach(function (x) { var d = elDe(x); if (d) d.classList.add('coupe'); });
      e.dataTransfer.setDragImage(fantome(noeuds.map(function (x) { return { noeud: x }; })), 28, 28);
    } else {
      var it = etat.comptoir.find(function (x) { return x.id === el.dataset.item; });
      if (!it) return;
      glisse = { source: 'comptoir', items: [it], noeuds: it.local ? [] : [it.noeud] };
      e.dataTransfer.setDragImage(fantome([it]), 28, 28);
    }
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('application/x-refile', glisse.source);
    e.dataTransfer.setData('text/plain', (glisse.noeuds.length ? glisse.noeuds.map(function (x) { return x.chemin; }) : glisse.items.map(itemNom)).join('\n'));
    annoncer('Glisser : déposez sur un dossier pour déplacer, sur le comptoir pour poser, sur une personne pour lui refiler');
  });
  function nettoyerCibles() { $$('.cible-depot, .personne.cible, .zone-ajout.survol').forEach(function (c) { c.classList.remove('cible-depot', 'cible', 'survol'); }); var co = $('#comptoir'); if (co) co.classList.remove('survol-depot'); }
  document.addEventListener('dragend', function () { glisse = null; nettoyerCibles(); $$('.el.coupe').forEach(function (d) { d.classList.remove('coupe'); }); });

  function cibleDepot(t) {
    if (!t.closest) return null;
    var p = t.closest('.personne'); if (p && p.dataset.personne !== 'nouveau') return { type: 'personne', el: p };
    var d = t.closest('[data-depot]'); if (d) return { type: 'dossier', el: d, chemin: d.dataset.depot };
    var el = t.closest('.el'); if (el) { var n = etat.elements[+el.dataset.i]; if (n && n.type === 'dossier') return { type: 'dossier', el: el, chemin: n.chemin }; }
    var c = t.closest('#comptoir'); if (c) return { type: 'comptoir', el: c };
    return null;
  }
  var fichiersBureau = function (e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; };
  var compteurDepot = 0;
  document.addEventListener('dragenter', function (e) {
    if (glisse || !fichiersBureau(e)) return;
    if ($('#ecran-app').hidden || dialogueOuvert()) return;
    compteurDepot++;
    var g = $('#depot-global');
    if (g.hidden) {
      var ro = etat.recherche || etat.chemin === '/' || lectureSeule(etat.chemin);
      $('#depot-nom-dossier').textContent = ro ? 'ce dossier' : nomAffiche(R.trouver(etat.chemin));
      $('#depot-sous').textContent = ro ? 'Impossible ici : choisissez un dossier modifiable' : 'les fichiers seront rangés directement ici';
      $('[data-zone="dossier"]').classList.toggle('interdit', !!ro);
      g.hidden = false;
    }
  });
  document.addEventListener('dragleave', function (e) {
    if (glisse || !fichiersBureau(e)) return;
    compteurDepot = Math.max(0, compteurDepot - 1);
    if (!compteurDepot) $('#depot-global').hidden = true;
  });
  document.addEventListener('dragover', function (e) {
    // Fichiers du bureau
    if (!glisse) {
      if (!fichiersBureau(e)) return;
      e.preventDefault();
      var zp = e.target.closest && e.target.closest('.zone-ajout, .depot-grande');
      $$('.zone-ajout, .depot-grande').forEach(function (z) { z.classList.toggle('survol', z === zp); });
      if (zp) { e.dataTransfer.dropEffect = 'copy'; return; }
      var z = e.target.closest && e.target.closest('.depot-zone');
      $$('.depot-zone').forEach(function (x) { x.classList.toggle('actif', x === z && !x.classList.contains('interdit')); });
      e.dataTransfer.dropEffect = z && !z.classList.contains('interdit') ? 'copy' : 'none';
      return;
    }
    var c = cibleDepot(e.target);
    nettoyerCibles();
    if (!c) { e.dataTransfer.dropEffect = 'none'; return; }
    if (c.type === 'comptoir' && glisse.source === 'comptoir') return;
    if (c.type === 'dossier') {
      var dest = R.trouver(c.chemin);
      if (!dest || c.chemin === '/' || lectureSeule(c.chemin) || glisse.noeuds.some(function (n) { return dans(dest, n); })) { e.dataTransfer.dropEffect = 'none'; return; }
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = c.type === 'dossier' && !(e.ctrlKey || e.altKey) ? 'move' : 'copy';
    if (c.type === 'personne') c.el.classList.add('cible');
    else if (c.type === 'comptoir') c.el.classList.add('survol-depot');
    else c.el.classList.add('cible-depot');
  });
  document.addEventListener('drop', function (e) {
    if (!glisse) {
      if (!fichiersBureau(e)) return;
      e.preventDefault();
      compteurDepot = 0;
      var fl = Array.prototype.slice.call(e.dataTransfer.files);
      var zp = e.target.closest && e.target.closest('.zone-ajout, .depot-grande');
      $$('.zone-ajout, .depot-grande').forEach(function (z) { z.classList.remove('survol'); });
      if (zp && zp.classList.contains('zone-ajout')) { ajouterAuTransfert(fl); return; }
      if (zp) { ajouterDepot(fl); return; }
      var g = $('#depot-global'); g.hidden = true;
      var z = e.target.closest && e.target.closest('.depot-zone');
      $$('.depot-zone').forEach(function (x) { x.classList.remove('actif'); });
      if (!z || !fl.length) return;
      if (z.dataset.zone === 'comptoir') poserLocaux(fl);
      else if (!z.classList.contains('interdit')) envoyerDansDossier(fl, etat.chemin);
      return;
    }
    var c = cibleDepot(e.target);
    var g2 = glisse; glisse = null;
    nettoyerCibles();
    if (!c) return;
    e.preventDefault();
    if (c.type === 'comptoir') { if (g2.source === 'explorateur') poserSurComptoir(g2.noeuds, { sansVol: true }); return; }
    if (c.type === 'personne') {
      var p = personne(c.el.dataset.personne);
      if (g2.source === 'explorateur') refilerA(p, g2.noeuds.map(function (n) { return { id: 'c' + (idSeq++), noeud: n }; }), true);
      else { var avant = etat.comptoir.slice(); etat.comptoir = etat.comptoir.filter(function (x) { return x !== g2.items[0]; }); rendreComptoir(); refilerA(p, g2.items, true); }
      return;
    }
    var dest = R.trouver(c.chemin);
    if (g2.source === 'explorateur') { if (e.ctrlKey || e.altKey) copierVers(g2.noeuds, dest); else deplacer(g2.noeuds, dest); }
    else {
      var it = g2.items[0];
      if (it.local) { envoyerDansDossier([{ name: it.nom, size: it.taille }], dest.chemin); etat.comptoir = etat.comptoir.filter(function (x) { return x !== it; }); rendreComptoir(); }
      else deplacer([it.noeud], dest);
    }
  });
  window.addEventListener('dragover', function (e) { if (fichiersBureau(e)) e.preventDefault(); });

  /* ===========================================================================
     FEUILLE DU COMPTOIR (mobile) : on la remonte du bas
     =========================================================================== */
  var feuille = { y0: 0, dy: 0, actif: false, aGlisse: false };
  function basculerFeuille(ouvrirF) {
    var c = $('#comptoir');
    var o = ouvrirF == null ? !c.classList.contains('ouvert') : ouvrirF;
    c.classList.toggle('ouvert', o);
    var p = $('#feuille-poignee'); if (p) p.setAttribute('aria-expanded', String(o));
    if (o && mobile()) rendreHistorique($('#histo-mobile'));
  }
  $('#comptoir').addEventListener('pointerdown', function (e) {
    if (!mobile() || !e.target.closest('#feuille-poignee')) return;
    feuille.actif = true; feuille.y0 = e.clientY; feuille.dy = 0; feuille.aGlisse = false;
    this.classList.add('glisse');
  });
  window.addEventListener('pointermove', function (e) {
    if (!feuille.actif) return;
    var c = $('#comptoir');
    feuille.dy = e.clientY - feuille.y0;
    if (Math.abs(feuille.dy) > 6) feuille.aGlisse = true;
    var ouvert = c.classList.contains('ouvert');
    var h = c.offsetHeight, base = ouvert ? 0 : h - 82;
    var y = Math.max(0, Math.min(h - 82, base + feuille.dy));
    c.style.transform = 'translateY(' + y + 'px)';
  });
  window.addEventListener('pointerup', function () {
    if (!feuille.actif) return;
    feuille.actif = false;
    var c = $('#comptoir'); c.classList.remove('glisse'); c.style.transform = '';
    if (feuille.aGlisse) basculerFeuille(feuille.dy < -40 ? true : feuille.dy > 40 ? false : c.classList.contains('ouvert'));
  });

  /* ===========================================================================
     COMPTOIR DÉPLIÉ : événements
     =========================================================================== */
  var dlgDep = $('#depliant');
  dlgDep.addEventListener('click', function (e) {
    var t = e.target, b;
    if (t.closest('[data-fermer]')) { fermerDialogue(dlgDep); return; }
    if ((b = t.closest('[role="tab"]'))) { dep.onglet = b.dataset.onglet; rendreOngletDepliant(); b.focus(); return; }
    if ((b = t.closest('[data-expire]'))) { dep.opts.expire = b.dataset.expire; var corps = $('#depliant-corps'), sc = corps.scrollTop; corps.innerHTML = htmlOngletLien(); corps.scrollTop = sc; majLien(); var f = corps.querySelector('[data-expire="' + dep.opts.expire + '"]'); f.focus(); if (dep.opts.expire === 'date') $('#lien-date').focus(); return; }
    if (t.closest('#sw-mdp')) { dep.opts.mdp = !dep.opts.mdp; var c2 = $('#depliant-corps'), s2 = c2.scrollTop; c2.innerHTML = htmlOngletLien(); c2.scrollTop = s2; majLien(); $('#sw-mdp').focus(); if (dep.opts.mdp) $('#lien-mdp').focus(); return; }
    if ((b = t.closest('#sw-apercu, #sw-tr-mdp'))) { var v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', v); if (b.id === 'sw-apercu') dep.opts.apercu = v; return; }
    if ((b = t.closest('[data-max]'))) { var m = (dep.opts.max || 0) + (+b.dataset.max); dep.opts.max = m <= 0 ? null : Math.min(m, 99); var ligne = b.closest('.ligne-option'); ligne.querySelector('output').textContent = dep.opts.max || '∞'; ligne.querySelector('small').textContent = dep.opts.max ? 'Le lien se ferme après ' + pluriel(dep.opts.max, 'téléchargement') : 'Illimité'; return; }
    if (t.closest('#btn-regenerer')) { genererLien(); var bc = $('#btn-copier-lien'); bc.classList.remove('copie'); return; }
    if ((b = t.closest('#btn-copier-lien, #btn-copier-tr'))) {
      copier(b.dataset.url || urlLien(dep.lien));
      b.classList.add('copie'); annoncer('Lien copié dans le presse-papiers');
      clearTimeout(b._m); b._m = setTimeout(function () { b.classList.remove('copie'); }, 2000);
      return;
    }
    if (t.closest('#btn-creer-lien')) { creerLien(); return; }
    if (t.closest('#btn-voir-public')) { fermerDialogue(dlgDep); setTimeout(function () { voirPublic('t1'); }, 200); return; }
    if ((b = t.closest('[data-personne-lien]'))) { var p = personne(b.dataset.personneLien); refilerA(p, dep.lot, true); if (!dep.lotDirect && etat.comptoir.length) { etat.comptoir = []; rendreComptoir(); } return; }
    if ((b = t.closest('[data-revoquer]'))) { revoquer(b.dataset.revoquer); return; }
    // Transfert
    if (t.closest('#btn-ajouter-fichiers')) { demanderFichiers(ajouterAuTransfert); return; }
    if ((b = t.closest('[data-pause-f]'))) { var f2 = dep.envoi.fichiers[+b.dataset.pauseF]; f2.pause = !f2.pause; rendreFichiersEnvoi(); demarrerEnvoi(); var nb = document.querySelector('[data-pause-f="' + b.dataset.pauseF + '"]'); if (nb) nb.focus(); return; }
    if ((b = t.closest('[data-retirer-f]'))) { dep.envoi.fichiers.splice(+b.dataset.retirerF, 1); rendreFichiersEnvoi(); return; }
    if (t.closest('#btn-pause-tout')) { dep.envoi.pause = !dep.envoi.pause; majEnvoi(); demarrerEnvoi(); var pb = $('#btn-pause-tout'); if (pb) pb.focus(); annoncer(dep.envoi.pause ? 'Envoi en pause' : 'Envoi repris'); return; }
    if (t.closest('#btn-coupure')) { var a = dep.envoi.fichiers.find(function (f) { return !f.serveur && f.envoye < f.taille; }); if (a) { a.coupure = performance.now(); annoncer('Connexion perdue, reprise automatique'); } return; }
    if ((b = t.closest('[data-retirer-email]'))) { dep.envoi.emails = dep.envoi.emails.filter(function (m) { return m !== b.dataset.retirerEmail; }); majPucesEmail(); $('#tr-email').focus(); return; }
    if (t.closest('#puces-email') && !t.closest('button')) { $('#tr-email').focus(); return; }
    if (t.closest('#btn-envoyer-transfert')) { ajouterEmail(); finaliserTransfert(); return; }
    if (t.closest('#btn-nouveau-transfert')) { dep.envoi = null; dep.lot = []; rendreOngletDepliant(); return; }
    // File-moi
    if (t.closest('#fm-dossier')) { choisirDossier('Où ranger les dépôts ?', 'Choisir', function (d) { var bt = $('#fm-dossier'); if (bt) { bt.dataset.chemin = d.chemin; bt.querySelector('span').textContent = nomCheminAffiche(d.chemin); bt.focus(); } }); return; }
    if (t.closest('#btn-creer-demande')) {
      var ti = $('#fm-titre');
      if (!ti.value.trim()) { ti.classList.add('erreur'); ti.focus(); toast('Donnez un titre à la demande', { icone: 'alerte' }); return; }
      var d = { id: 'r' + (idSeq++), jeton: jeton(), titre: ti.value.trim(), destination: $('#fm-dossier').dataset.chemin, auteur: 'u1', cree: new Date().toISOString(), expire: new Date(Date.now() + 14 * 864e5).toISOString(), tailleMax: 5 * Go, recus: 0, deposants: 0, actif: true };
      R.demandes.unshift(d);
      rendreOngletDepliant(); rendreLieux();
      copier(urlLien(d.jeton, 'f'));
      toast('Demande « ' + esc(d.titre) + ' » créée', { icone: 'boite', sous: 'Lien de dépôt copié', annuler: function () { R.demandes.splice(R.demandes.indexOf(d), 1); if (dlgDep.open && dep.onglet === 'filemoi') rendreOngletDepliant(); rendreLieux(); } });
      return;
    }
  });
  dlgDep.addEventListener('keydown', function (e) {
    var t = e.target;
    if (t.getAttribute('role') === 'tab' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      var tabs = $$('#depliant [role="tab"]'), i = tabs.indexOf(t), n = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      dep.onglet = n.dataset.onglet; rendreOngletDepliant(); n.focus();
    }
    if (t.getAttribute('role') === 'radio' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      var rs = $$('[role="radio"]', t.parentElement), j = rs.indexOf(t), r = rs[(j + (e.key === 'ArrowRight' ? 1 : -1) + rs.length) % rs.length];
      r.click();
    }
    if (t.id === 'tr-email' && (e.key === 'Enter' || e.key === ',' || e.key === ' ' || e.key === ';')) { if (t.value.trim()) { e.preventDefault(); ajouterEmail(); } else if (e.key === 'Enter') e.preventDefault(); }
    if (t.id === 'tr-email' && e.key === 'Backspace' && !t.value && dep.envoi.emails.length) { dep.envoi.emails.pop(); majPucesEmail(); }
  });
  dlgDep.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'lien-mdp') { dep.opts.motDePasse = t.value; t.classList.remove('erreur'); }
    if (t.id === 'lien-date') { dep.opts.date = t.value; majLien(); }
    if (t.id === 'tr-titre') dep.envoi.titre = t.value;
    if (t.id === 'tr-message') dep.envoi.message = t.value;
    if (t.id === 'fm-titre') t.classList.remove('erreur');
  });
  dlgDep.addEventListener('focusout', function (e) { if (e.target.id === 'tr-email') ajouterEmail(); });
  function ajouterEmail() {
    var c = $('#tr-email'); if (!c || !dep.envoi) return;
    c.value.split(/[\s,;]+/).filter(Boolean).forEach(function (m) { if (dep.envoi.emails.indexOf(m) < 0) dep.envoi.emails.push(m); });
    c.value = ''; majPucesEmail();
  }
  function majPucesEmail() {
    var p = $('#puces-email'); if (!p) return;
    $$('.email-puce', p).forEach(function (x) { x.remove(); });
    p.insertAdjacentHTML('afterbegin', dep.envoi.emails.map(htmlPuceEmail).join(''));
  }
  dlgDep.addEventListener('close', function () { if (dep.envoi && dep.envoi.rafId) { cancelAnimationFrame(dep.envoi.rafId); dep.envoi.rafId = null; } });

  /* Aperçu : boutons */
  $('#apercu').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ap]'); if (!b) return;
    var dlg = $('#apercu'), n = dlg._noeud, l = dlg._fichiers || [], i = l.indexOf(n);
    var a = b.dataset.ap;
    if (a === 'fermer') fermerDialogue(dlg);
    else if (a === 'suiv' || a === 'prec') { var m = l[i + (a === 'suiv' ? 1 : -1)]; if (m) { ouvrirApercu(m, l); var nb = dlg.querySelector('[data-ap="' + a + '"]'); if (nb) nb.focus(); if (etat.elements.indexOf(m) >= 0) { etat.focus = m; } } }
    else if (a === 'comptoir') { poserSurComptoir([n], { depuis: [dlg.querySelector('.apercu-tete .vg')] }); }
    else if (a === 'lien') { fermerDialogue(dlg); setTimeout(function () { partagerDirect([n]); }, 220); }
    else if (a === 'dl') telecharger([n]);
    else if (a === 'joue') basculerLecture();
  });
  $('#choix-dossier').addEventListener('keydown', function () {});

  /* ===========================================================================
     ADMINISTRATION : événements
     =========================================================================== */
  var admEl = $('#admin');
  admEl.addEventListener('click', function (e) {
    var b;
    if ((b = e.target.closest('[data-adm]'))) { adm.onglet = b.dataset.adm; rendreAdmin(); $('#adm-' + adm.onglet).focus(); return; }
    if ((b = e.target.closest('[data-actif]'))) {
      var u = R.utilisateur(b.dataset.actif); u.actif = !u.actif; rendreAdmin(); var nb = document.querySelector('[data-actif="' + u.id + '"]'); if (nb) nb.focus();
      toast('Compte de ' + esc(u.nom) + (u.actif ? ' réactivé' : ' désactivé'), { icone: 'utilisateur', annuler: function () { u.actif = !u.actif; if (etat.ecran === 'admin') rendreAdmin(); } });
      return;
    }
    if ((b = e.target.closest('[data-retirer-membre]'))) {
      var pr = b.dataset.retirerMembre.split(':'), g = R.groupe(pr[0]), i = g.membres.indexOf(pr[1]);
      g.membres.splice(i, 1); rendreAdmin();
      toast(esc(R.utilisateur(pr[1]).nom) + ' retiré du groupe ' + esc(g.nom), { icone: 'groupe', annuler: function () { g.membres.splice(i, 0, pr[1]); if (etat.ecran === 'admin') rendreAdmin(); } });
      return;
    }
    if ((b = e.target.closest('[data-mode]'))) {
      var pm = b.dataset.mode.split(':'), r = RACINES[pm[0]];
      if (r.mode !== pm[1]) { r.mode = pm[1]; rendreAdmin(); rendreLieux(); var nm = document.querySelector('[data-mode="' + b.dataset.mode + '"]'); if (nm) nm.focus(); toast('« ' + esc(r.nom) + ' » passe en ' + (r.mode === 'ro' ? 'lecture seule' : 'lecture-écriture'), { icone: r.mode === 'ro' ? 'cadenas' : 'coche' }); }
      return;
    }
    if ((b = e.target.closest('[data-droit]'))) {
      var pd = b.dataset.droit.split(':'), d = R.droits.find(function (x) { return x.id === pd[0]; });
      if (d.chemin !== adm.cheminDroits) {
        // Cliquer sur un droit hérité crée une règle directe ici
        var nd = { id: 'd' + (idSeq++), chemin: adm.cheminDroits, sujet: d.sujet, lire: d.lire, ecrire: d.ecrire, supprimer: d.supprimer, partager: d.partager };
        nd[pd[1]] = !nd[pd[1]]; R.droits.push(nd);
        toast('Règle créée sur ce dossier (elle remplace l\'héritage)', { icone: 'cle', annuler: function () { R.droits.splice(R.droits.indexOf(nd), 1); if (etat.ecran === 'admin') rendreAdmin(); } });
      } else { d[pd[1]] = !d[pd[1]]; annoncer('Droit ' + (d[pd[1]] ? 'accordé' : 'retiré')); }
      rendreAdmin(); var nd2 = document.querySelector('[data-droit^="' + (d.chemin !== adm.cheminDroits ? R.droits[R.droits.length - 1].id : d.id) + ':' + pd[1] + '"]'); if (nd2) nd2.focus();
      return;
    }
    if ((b = e.target.closest('[data-dchemin]'))) {
      var ch = b.dataset.dchemin;
      if (e.target.closest('.fleche') && adm.cheminDroits.indexOf(ch + '/') === 0) adm.cheminDroits = ch;
      else adm.cheminDroits = ch;
      rendreAdmin(); var nt = document.querySelector('[data-dchemin="' + CSS.escape(ch) + '"]'); if (nt) nt.focus();
      return;
    }
    if ((b = e.target.closest('[data-filtre]'))) { adm.filtre = b.dataset.filtre; rendreAdmin(); var nf = document.querySelector('[data-filtre="' + adm.filtre + '"]'); if (nf) nf.focus(); return; }
  });
  admEl.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.role) { var u = R.utilisateur(t.dataset.role); var avant = u.role; u.role = t.value; toast('Rôle de ' + esc(u.nom) + ' : ' + t.options[t.selectedIndex].text, { icone: 'bouclier', annuler: function () { u.role = avant; if (etat.ecran === 'admin') rendreAdmin(); } }); }
    if (t.dataset.ajoutMembre && t.value) { var g = R.groupe(t.dataset.ajoutMembre); g.membres.push(t.value); toast(esc(R.utilisateur(t.value).nom) + ' ajouté au groupe ' + esc(g.nom), { icone: 'groupe' }); rendreAdmin(); }
    if (t.id === 'j-qui') { adm.qui = t.value; rendreAdmin(); $('#j-qui').focus(); }
  });
  admEl.addEventListener('input', function (e) {
    if (e.target.id === 'j-texte') { adm.texte = e.target.value; var pos = e.target.selectionStart; rendreAdmin(); var c = $('#j-texte'); c.focus(); c.setSelectionRange(pos, pos); }
  });
  admEl.addEventListener('keydown', function (e) {
    var t = e.target;
    if (t.getAttribute('role') === 'tab' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault(); var tabs = $$('[role="tab"]', admEl), i = tabs.indexOf(t), n = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      n.click();
    }
    if (t.getAttribute('role') === 'radio' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); var rs = $$('[role="radio"]', t.parentElement), j = rs.indexOf(t); rs[(j + (e.key === 'ArrowRight' ? 1 : -1) + rs.length) % rs.length].click(); }
    if (t.getAttribute('role') === 'treeitem') {
      var items = $$('[role="treeitem"]', admEl), k = items.indexOf(t);
      if (e.key === 'ArrowDown' && items[k + 1]) { e.preventDefault(); items.forEach(function (x) { x.tabIndex = -1; }); items[k + 1].tabIndex = 0; items[k + 1].focus(); }
      if (e.key === 'ArrowUp' && items[k - 1]) { e.preventDefault(); items.forEach(function (x) { x.tabIndex = -1; }); items[k - 1].tabIndex = 0; items[k - 1].focus(); }
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); t.click(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); var p = t.parentElement.closest('[role="treeitem"]'); if (p) p.click(); }
    }
  });

  /* ===========================================================================
     PAGES PUBLIQUES : événements
     =========================================================================== */
  var pubEl = $('#ecran-public');
  pubEl.addEventListener('click', function (e) {
    var b;
    if (e.target.closest('[data-theme-btn]')) return; // géré globalement par .btn-theme
    if ((b = e.target.closest('#pub-tout'))) { telechargementPublic(b, 2600); return; }
    if ((b = e.target.closest('[data-pub-dl]'))) { telechargementPublic(b, 1400); return; }
    if (e.target.closest('#pub-voir-liste')) { var f = $('#pub-fichiers'); f.scrollIntoView({ behavior: reduit() ? 'auto' : 'smooth' }); var h = $('#pub-liste-titre'); h.tabIndex = -1; h.focus({ preventScroll: true }); return; }
    if ((b = e.target.closest('[data-pub-apercu]'))) {
      var t = pubEl._transfert, fi = t.fichiers[+b.dataset.pubApercu];
      var c = R.categorie(fi.nom);
      ouvrirApercu({ type: 'fichier', nom: fi.nom, taille: fi.taille, modifie: t.cree, chemin: '/' + fi.nom, duree: c === 'video' ? 754 : c === 'audio' ? 212 : null, teinte: hash(fi.nom) % 360, pages: 3, ratio: 1.5 }, []);
      return;
    }
    if (e.target.closest('#depot-choisir')) { demanderFichiers(ajouterDepot); return; }
    if (e.target.closest('#depot-envoyer')) {
      var dp = pubEl._depot; dp.nom = ($('#depot-nom') || {}).value || '';
      if (dp.fichiers.some(function (x) { return x.envoye < x.taille; })) { toast('Encore un instant, l\'envoi se termine…', { icone: 'horloge' }); return; }
      dp.fini = true; $('#pub-main').innerHTML = htmlDepot(); var hh = pubEl.querySelector('h2'); if (hh) { hh.tabIndex = -1; hh.focus(); }
      return;
    }
    if (e.target.closest('#depot-encore')) { pubEl._depot = null; $('#pub-main').innerHTML = htmlDepot(); return; }
  });
  pubEl.addEventListener('submit', function (e) {
    if (e.target.id !== 'pub-mdp-form') return;
    e.preventDefault();
    var c = $('#pub-mdp');
    if (!c.value) { c.classList.add('erreur'); $('#pub-mdp-erreur').innerHTML = '<span class="message-erreur" role="alert">' + ico('alerte') + 'Mot de passe incorrect</span>'; c.focus(); return; }
    pubEl._deverrouille = true;
    $('#pub-verrou').classList.add('ouvre');
    setTimeout(function () { $('#pub-main').innerHTML = htmlTelechargement(pubEl._transfert); var h = $('#pub-titre'); h.tabIndex = -1; h.focus(); }, reduit() ? 0 : 380);
  });

  /* Sélecteur d'écrans : conserve le thème courant */
  $('#maquette-liste').addEventListener('click', function (e) {
    var a = e.target.closest('a'); if (!a) return;
    e.preventDefault();
    var u = new URL(a.getAttribute('href'), location.href);
    u.searchParams.set('theme', etat.theme);
    location.href = u.toString();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#maquette-liste').hidden) { $('#maquette-liste').hidden = true; $('#maquette-btn').setAttribute('aria-expanded', 'false'); } });

  /* Passage desktop / mobile */
  mqMobile.addEventListener('change', function () { if (!$('#ecran-app').hidden) { rendreComptoir(); rendreExplorateur(); } });

  /* ===========================================================================
     DÉMARRAGE
     =========================================================================== */
  function init() {
    appliquerTheme(themeInitial());
    etat.historique = historiqueInitial();
    // Le comptoir garde ce qu'on y a posé lors de la dernière visite : trois provenances
    ['/atelier/Brasserie Lumen/livrables/Lumen-livrables-final.zip', '/atelier/Brasserie Lumen/01-brief/moodboard.png', '/photos/2026/portrait-papi-jean.jpg', '/documents/Cuisine/far-breton-de-mamie.md'].forEach(function (c) {
      var n = R.trouver(c); if (n) etat.comptoir.push({ id: 'c' + (idSeq++), noeud: n });
    });
    var ecran = params.get('ecran');
    if (ecran) {
      // Pas d'animation d'entrée ; au premier geste, on fige ce qui est déjà affiché puis on rend la main aux animations
      document.documentElement.classList.add('direct');
      var liberer = function () {
        document.removeEventListener('pointerdown', liberer, true); document.removeEventListener('keydown', liberer, true);
        $$('dialog[open], .el, .objet, .pub-carte-f, .pub-el, .carte-f, .etape, .lot-el, .vide, .histo-el, .cx-illu .avatar, .admin-panneau, .envoi-el, .repli-vt, .qr').forEach(function (x) { x.style.animation = 'none'; });
        document.documentElement.classList.remove('direct');
      };
      document.addEventListener('pointerdown', liberer, true); document.addEventListener('keydown', liberer, true);
    }
    var valides = ['connexion', 'explorateur', 'partage', 'transfert', 'public', 'admin', 'depot'];
    if (ecran === 'public' && params.get('lien') === 'protege') ecran = 'protege';
    if (ecran === 'transfert') {
      // Transfert de démonstration : deux fichiers du comptoir + trois vidéos « du bureau »
      etat.comptoir = etat.comptoir.slice(0, 1).concat([
        { id: 'c' + (idSeq++), local: true, nom: 'rushs-samedi-cam-A.mov', taille: 2.4 * Go },
        { id: 'c' + (idSeq++), local: true, nom: 'son-ambiance-bar.wav', taille: 386 * Mo },
        { id: 'c' + (idSeq++), local: true, nom: 'plan-de-tournage.pdf', taille: 640 * Ko }
      ]);
    }
    if (!ecran || (valides.indexOf(ecran) < 0 && ecran !== 'protege')) ecran = 'connexion';
    etat.elements = elementsCourants();
    etat.focus = etat.elements[0];
    if (ecran === 'explorateur') { etat.selection.add(R.trouver('/atelier/Brasserie Lumen/LISEZMOI.md')); etat.focus = R.trouver('/atelier/Brasserie Lumen/LISEZMOI.md'); }
    montrerEcran(ecran);
    if (ecran === 'transfert') {
      var e = dep.envoi;
      e.titre = 'Rushs tournage Lumen'; e.message = 'Salut ! Voici les rushs de samedi et le son d\'ambiance. Le lien expire dans 7 jours.';
      e.emails = ['regie@brasserie-lumen.fr'];
      e.fichiers[1].envoye = e.fichiers[1].taille * .58; e.fichiers[1].coupure = false;
      rendreOngletDepliant();
    }
  }
  init();
})();
