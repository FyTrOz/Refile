/* =============================================================================
   Re:File, maquette « Éditorial » : logique de l'interface.
   Vanilla JS, aucune dépendance. Données : window.REFILE (donnees.js),
   QR codes : window.QR (qr.js).
   ============================================================================= */
(function () {
  'use strict';

  var R = window.REFILE;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduit = matchMedia('(prefers-reduced-motion: reduce)');
  var MIN = 60000, H = 60 * MIN, J = 24 * H, Mo = 1024 * 1024, Go = Mo * 1024;

  /* --- Outils ------------------------------------------------------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sansAccents(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function ic(id, cls) { return '<svg class="ic ' + (cls || '') + '" aria-hidden="true" focusable="false"><use href="#i-' + id + '"/></svg>'; }
  function taille(o) { return R.fmt.taille(o); }
  function date(iso) { return iso ? R.fmt.date(new Date(Date.parse(iso) - (Date.now() - R.maintenant)).toISOString()) : ''; }
  function deux(n) { return String(n).padStart(2, '0'); }
  function pluriel(n, un, plusieurs) { return n + ' ' + (n > 1 ? (plusieurs || un + 's') : un); }
  var ROMAINS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  function parentChemin(c) { var i = c.lastIndexOf('/'); return i <= 0 ? '/' : c.slice(0, i); }
  function joindre(p, nom) { return (p === '/' ? '' : p) + '/' + nom; }
  function racineDe(chemin) { var id = String(chemin).split('/')[1]; return R.racines.find(function (r) { return r.id === id; }) || null; }
  function estRO(chemin) { var r = racineDe(chemin); return !!(r && r.mode === 'ro'); }
  function peutEcrire(chemin) { return chemin !== '/' && !estRO(chemin); }
  function nomAff(n) {
    if (!n || n === R.arbre || n.chemin === '/') return 'LaTour';
    if (n.chemin.split('/').length === 2) { var r = racineDe(n.chemin); if (r) return r.nom; }
    return n.nom;
  }
  function nomChemin(c) {
    var parts = c.split('/').filter(Boolean);
    return parts.map(function (p, i) { if (i === 0) { var r = racineDe('/' + p); return r ? r.nom : p; } return p; }).join(' / ');
  }
  var NATURE = { image: 'Photo', video: 'Vidéo', audio: 'Son', pdf: 'PDF', texte: 'Texte', code: 'Code', markdown: 'Markdown', archive: 'Archive', document: 'Document', tableur: 'Tableur', presentation: 'Diaporama', autre: 'Fichier' };
  function nature(n) { return n.type === 'dossier' ? pluriel(n.enfants.length, 'pièce') : NATURE[R.categorie(n.nom)]; }
  function annoncer(t) { var a = $('#annonce'); a.textContent = ''; setTimeout(function () { a.textContent = t; }, 30); }

  /* Jeton aléatoire de 128 bits en base64url (22 caractères). */
  function jeton() {
    var o = new Uint8Array(16); crypto.getRandomValues(o);
    var s = ''; for (var i = 0; i < o.length; i++) s += String.fromCharCode(o[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /* Titre qui se compose : une lettre par span, cascade plafonnée à ~300 ms. */
  function composer(texte, classeAccent) {
    var t = String(texte), n = t.length, pas = Math.max(4, Math.min(22, Math.floor(300 / Math.max(1, n))));
    var html = '', mot = '';
    for (var i = 0; i < n; i++) {
      var c = t[i];
      if (c === ' ') { html += '<span class="mot" aria-hidden="true">' + mot + '</span> '; mot = ''; continue; }
      var cls = classeAccent && c === ':' ? 'l ' + classeAccent : 'l';
      mot += '<span class="' + cls + '" style="--i:' + i + ';--pas:' + pas + 'ms">' + esc(c) + '</span>';
    }
    if (mot) html += '<span class="mot" aria-hidden="true">' + mot + '</span>';
    return '<span class="vh">' + esc(t) + '</span>' + html;
  }

  /* Photo procédurale : ciel, horizon, soleil voilé, sujet flou. */
  function photoStyle(n) {
    var s = hash(n.nom || n.chemin || 'x');
    var h = n.teinte != null ? n.teinte : s % 360;
    var hz = 46 + s % 22;
    var sx = 12 + (s >>> 4) % 74, sy = 8 + (s >>> 9) % Math.max(6, hz - 20);
    var bx = 18 + (s >>> 13) % 64, bw = 10 + (s >>> 17) % 16;
    var crep = ((s >>> 21) % 5) === 0;
    var ciel1 = crep ? 'hsl(' + ((h + 320) % 360) + ' 40% 38%)' : 'hsl(' + h + ' 42% 63%)';
    var ciel2 = crep ? 'hsl(' + ((h + 30) % 360) + ' 70% 70%)' : 'hsl(' + ((h + 28) % 360) + ' 52% 84%)';
    return 'background:' +
      'radial-gradient(circle at ' + sx + '% ' + sy + '%, hsla(48,100%,97%,.95) 0, hsla(40,90%,86%,.5) 4%, transparent 15%),' +
      'radial-gradient(ellipse ' + bw + '% ' + Math.round(bw * 1.9) + '% at ' + bx + '% ' + (hz + 16) + '%, hsla(' + ((h + 200) % 360) + ',28%,14%,.62), transparent 70%),' +
      'radial-gradient(ellipse 60% 12% at ' + (100 - bx) + '% ' + hz + '%, hsla(' + h + ',30%,92%,.35), transparent 70%),' +
      'linear-gradient(180deg,' + ciel1 + ' 0%,' + ciel2 + ' ' + (hz - 1) + '%, hsl(' + ((h + 12) % 360) + ' 32% 46%) ' + hz + '%, hsl(' + ((h + 4) % 360) + ' 28% 27%) 100%)';
  }
  function photo(n, extra) { return '<span class="photo" style="' + photoStyle(n) + '"' + (extra || '') + '></span>'; }

  /* Wordmark Re:File (SVG). */
  function marque(taille) {
    return '<svg viewBox="0 0 118 40" role="img" aria-label="Re:File"' + (taille ? ' style="height:' + taille + '"' : '') + '>' +
      '<text x="0" y="31" class="marque__texte">Re<tspan class="marque__deux">:</tspan>File</text></svg>';
  }

  /* --- État global ------------------------------------------------------- */
  var params = new URLSearchParams(location.search);
  var etat = {
    ecran: null,
    connecte: false,
    E: { chemin: '/documents', vue: 'liste', tri: { cle: 'nom', sens: 1 }, sel: new Set(), ancre: null, focus: 0, recherche: '', items: [], corbeille: [], enCorbeille: false },
    partageCible: null,
    publicId: 't1',
    publicScelle: false,
    adminOnglet: 'personnes'
  };
  var E = etat.E;

  /* --- Thème ------------------------------------------------------------- */
  function themeActuel() { return document.documentElement.getAttribute('data-theme') === 'sombre' ? 'sombre' : 'clair'; }
  function majBoutonsTheme() {
    var t = themeActuel();
    $$('[data-theme-bascule]').forEach(function (b) {
      b.innerHTML = ic(t === 'sombre' ? 'soleil' : 'lune') + '<span>' + (t === 'sombre' ? 'Papier' : 'Encre') + '</span>';
      b.setAttribute('aria-label', t === 'sombre' ? 'Passer au thème clair (papier)' : 'Passer au thème sombre (encre)');
    });
  }
  function appliquerTheme(t, persister) {
    if (persister) { try { localStorage.setItem('refile-theme', t); } catch (e) { /* stockage indisponible */ } }
    if (t === themeActuel()) return;
    var faire = function () { document.documentElement.setAttribute('data-theme', t); majBoutonsTheme(); };
    if (document.startViewTransition && !reduit.matches) { var vt = document.startViewTransition(faire); vt.ready.catch(function () { }); } else faire();
  }
  function basculerTheme() { appliquerTheme(themeActuel() === 'sombre' ? 'clair' : 'sombre', true); toast(themeActuel() === 'sombre' ? 'Thème <em>encre</em> appliqué.' : 'Thème <em>papier</em> appliqué.', { duree: 2500, ic: 'coche' }); }
  window.addEventListener('storage', function (e) {
    if (e.key === 'refile-theme' && (e.newValue === 'clair' || e.newValue === 'sombre')) appliquerTheme(e.newValue, false);
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (e) {
    var choisi = null; try { choisi = localStorage.getItem('refile-theme'); } catch (er) { }
    if (!params.get('theme') && !choisi) appliquerTheme(e.matches ? 'sombre' : 'clair', false);
  });

  /* --- Transitions de page (View Transitions + repli) -------------------- */
  function transition(fn, sens) {
    sens = sens || 'avant';
    if (!document.startViewTransition || reduit.matches) {
      fn();
      if (!reduit.matches) {
        var f = $('.feuille');
        if (f) { f.classList.remove('tourne', 'tourne-retour'); void f.offsetWidth; f.classList.add(sens === 'retour' ? 'tourne-retour' : 'tourne'); }
      }
      return;
    }
    document.documentElement.setAttribute('data-sens', sens);
    try { var vt = document.startViewTransition(fn); vt.ready.catch(function () { }); vt.finished.catch(function () { }); } catch (e) { fn(); }
  }

  /* --- Toasts ------------------------------------------------------------- */
  function toast(html, o) {
    o = o || {};
    var duree = o.duree || (o.annuler ? 8000 : 4000);
    var zone = $('#toasts');
    while (zone.children.length >= 3) zone.removeChild(zone.firstChild);
    var el = document.createElement('div');
    el.className = 'toast';
    var secondes = Math.round(duree / 1000);
    el.innerHTML = (o.ic ? ic(o.ic, 'toast__ic') : '') + '<p class="toast__texte">' + html + '</p>' +
      (o.annuler ? '<button type="button" class="toast__annuler">Annuler <span class="toast__compte">(' + secondes + ')</span></button>' : '') +
      '<span class="toast__minuteur" style="animation-duration:' + duree + 'ms"></span>';
    zone.appendChild(el);
    var tmp = document.createElement('div'); tmp.innerHTML = html; annoncer(tmp.textContent + (o.annuler ? '. Annulable pendant ' + secondes + ' secondes.' : ''));
    var fini = false, minuteur = null;
    function fermer() {
      if (fini) return; fini = true; clearTimeout(minuteur);
      el.classList.add('sort'); setTimeout(function () { el.remove(); }, 320);
    }
    function tic() {
      secondes--;
      var c = el.querySelector('.toast__compte'); if (c) c.textContent = '(' + Math.max(0, secondes) + ')';
      if (secondes <= 0) fermer(); else minuteur = setTimeout(tic, 1000);
    }
    minuteur = setTimeout(tic, 1000);
    if (o.annuler) {
      el.querySelector('.toast__annuler').addEventListener('click', function () {
        if (fini) return;
        o.annuler(); fermer();
        toast('Action annulée, tout est revenu en place.', { ic: 'coche', duree: 2500 });
      });
    }
    return { fermer: fermer };
  }

  /* --- Coquille de l'application (masthead + page) ----------------------- */
  var SECTIONS = [
    { id: 'explorateur', num: 'I.', nom: 'Défile' },
    { id: 'partage', num: 'II.', nom: 'Refiler' },
    { id: 'transfert', num: 'III.', nom: 'Envoi' },
    { id: 'admin', num: 'IV.', nom: 'Garde' }
  ];
  function dateDuJour() { return new Date(R.maintenant).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }

  function coquille() {
    if ($('#principal.page')) return;
    var u = R.moi, s = R.serveur;
    $('#app').innerHTML =
      '<header class="tete" role="banner">' +
        '<div class="tete__haut">' +
          '<button type="button" class="icone tete__mobile" data-cmd="sommaire" aria-label="Ouvrir le sommaire des dossiers">' + ic('menu') + '</button>' +
          '<a class="marque" href="#" data-nav="explorateur" aria-label="Re:File, retour à l\'explorateur">' + marque() + '</a>' +
          '<nav aria-label="Sections"><ul class="sections">' + SECTIONS.map(function (x) {
            return '<li><a href="#" data-nav="' + x.id + '"><span class="num">' + x.num + '</span>' + x.nom + '</a></li>';
          }).join('') + '</ul></nav>' +
          '<div class="tete__outils">' +
            '<button type="button" class="icone tete__mobile" data-cmd="recherche-mobile" aria-label="Rechercher">' + ic('recherche') + '</button>' +
            '<div class="recherche" role="search">' + ic('recherche') +
              '<label class="vh" for="recherche">Rechercher dans LaTour</label>' +
              '<input id="recherche" type="search" placeholder="Rechercher dans LaTour" autocomplete="off" spellcheck="false"><kbd aria-hidden="true">/</kbd></div>' +
            '<button type="button" class="bascule-theme" data-theme-bascule></button>' +
            '<button type="button" class="moi" data-cmd="palette" aria-label="' + esc(u.nom) + ' : ouvrir l\'index des commandes" title="' + esc(u.nom) + '">' + esc(u.initiales) + '</button>' +
          '</div>' +
        '</div>' +
        '<hr class="filet filet--double tete__regle" style="--d:.1s">' +
        '<p class="folio"><span>Serveur ' + esc(s.nom) + ' · ' + taille(s.espaceUtilise) + ' sur ' + taille(s.espaceTotal) + '</span>' +
          '<span class="folio__milieu">' + esc(dateDuJour()) + '</span>' +
          '<span class="folio__droite">Index <kbd>Ctrl</kbd> <kbd>K</kbd> · Aide <kbd>?</kbd></span></p>' +
      '</header>' +
      '<main id="principal" class="page feuille" tabindex="-1"></main>' +
      '<nav class="onglets-mobile" aria-label="Sections">' + SECTIONS.map(function (x) {
        return '<a href="#" data-nav="' + x.id + '"><span class="num">' + x.num + '</span>' + x.nom + '</a>';
      }).join('') + '</nav>';
    majBoutonsTheme();
    var champ = $('#recherche');
    champ.addEventListener('input', function () {
      E.recherche = champ.value;
      if (etat.ecran !== 'explorateur') { aller('explorateur', { sansTransition: true }); champ = $('#recherche'); champ.focus(); return; }
      E.sel.clear(); E.focus = 0; rendreExplorateur();
    });
    champ.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { champ.value = ''; E.recherche = ''; rendreExplorateur(); champ.blur(); }
      if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); focusLigne(0); }
    });
  }
  function majNav() {
    $$('[data-nav]').forEach(function (a) {
      if (a.classList.contains('marque')) return;
      if (a.getAttribute('data-nav') === etat.ecran) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  /* --- Routeur ------------------------------------------------------------ */
  var ECRANS_APP = { explorateur: 1, partage: 1, transfert: 1, admin: 1 };
  function aller(ecran, o) {
    o = o || {};
    fermerMenu();
    var faire = function () {
      var avant = etat.ecran;
      etat.ecran = ecran;
      document.title = ({ connexion: 'Connexion', explorateur: 'Défile', partage: 'Refiler', transfert: 'Envoi', admin: 'Garde', public: 'Une lettre pour vous', depot: 'File-moi' }[ecran] || 'Re:File') + ' · Re:File';
      if (ECRANS_APP[ecran]) {
        if (!ECRANS_APP[avant]) $('#app').innerHTML = '';
        coquille(); majNav();
        var m = $('#principal');
        m.className = 'page feuille';
        ({ explorateur: rendreExplorateur, partage: rendrePartage, transfert: rendreTransfert, admin: rendreAdmin })[ecran]();
        if (!o.garderScroll) window.scrollTo(0, 0);
      } else {
        $('#app').innerHTML = '';
        ({ connexion: rendreConnexion, public: rendrePublic, depot: rendreDepot })[ecran](o);
        window.scrollTo(0, 0);
      }
      try { var u = new URL(location.href); u.searchParams.set('ecran', ecran); history.replaceState(null, '', u); } catch (e) { /* file:// */ }
    };
    if (o.sansTransition || !etat.ecran) faire(); else transition(faire, o.sens || 'avant');
  }

  /* --- Connexion : page de titre ---------------------------------------- */
  var cx = { etape: 'identifiants', essais: 0, finBlocage: 0, identifiant: '' };
  function rendreConnexion(o) {
    if (o && o.variante === '2fa') { cx.etape = 'code'; cx.identifiant = 'camille'; }
    if (o && o.variante === 'bloquee') { cx.etape = 'bloquee'; cx.finBlocage = Date.now() + 5 * MIN; }
    $('#app').innerHTML =
      '<main id="principal" class="titre-livre feuille" tabindex="-1">' +
        '<section class="titre-livre__gauche" aria-label="Re:File">' +
          '<p class="kicker">Serveur ' + esc(R.serveur.nom) + '<span class="sep">·</span><span class="discret">Édition privée</span></p>' +
          '<div>' +
            '<h1 class="titre-livre__marque compose">' + composer('Re:File', 'deux') + '</h1>' +
            '<hr class="filet" style="--d:.25s;width:min(22rem,70%);margin-top:1.4rem">' +
            '<p class="titre-livre__devise fondu" style="animation-delay:.35s">Des fichiers, refilés avec soin. Parcourir, partager, recevoir : tout reste chez vous.</p>' +
          '</div>' +
          '<div class="titre-livre__colophon fondu" style="animation-delay:.5s"><span>Auto-hébergé sur Unraid, à la maison.</span><span class="chiffres">Version ' + esc(R.serveur.version) + ' · ' + esc(R.serveur.url.replace('https://', '')) + '</span></div>' +
        '</section>' +
        '<section class="titre-livre__droite">' +
          '<div style="position:absolute;top:1rem;right:var(--marge)"><button type="button" class="bascule-theme" data-theme-bascule></button></div>' +
          '<div class="connexion" id="connexion"></div>' +
        '</section>' +
      '</main>';
    majBoutonsTheme();
    etapeConnexion();
  }
  function etapeConnexion() {
    var z = $('#connexion');
    if (!z) return;
    if (cx.etape === 'bloquee') {
      z.innerHTML = '<h2 class="connexion__titre">Un instant.</h2>' +
        '<div class="bloque monte" role="alert"><p>Trop de tentatives de connexion. Par sécurité, ce poste doit patienter avant de réessayer.</p>' +
        '<p class="bloque__chrono" id="chrono" aria-live="off">5:00</p>' +
        '<p class="discret italique">L\'administratrice a été prévenue. Si vous avez oublié votre mot de passe, demandez-lui de le réinitialiser.</p></div>' +
        '<button type="button" class="lien" id="cx-retour" disabled>Réessayer</button>';
      var tic = function () {
        var c = $('#chrono'); if (!c) return;
        var reste = Math.max(0, cx.finBlocage - Date.now());
        c.textContent = Math.floor(reste / 60000) + ':' + deux(Math.floor(reste / 1000) % 60);
        if (reste <= 0) { cx.etape = 'identifiants'; cx.essais = 0; etapeConnexion(); return; }
        setTimeout(tic, 1000);
      };
      tic();
      return;
    }
    if (cx.etape === 'code') {
      z.innerHTML = '<p class="kicker">Étape 2 sur 2</p><h2 class="connexion__titre">Le code du jour</h2>' +
        '<p class="discret italique">Ouvrez votre application d\'authentification et recopiez les six chiffres affichés pour <strong class="mono" style="font-style:normal">' + esc(cx.identifiant) + '</strong>.</p>' +
        '<form id="form-code" novalidate><fieldset style="border:0;padding:0;margin:0"><legend class="vh">Code à six chiffres</legend><div class="code-cases" id="cases">' +
        [0, 1, 2, 3, 4, 5].map(function (i) { return '<input inputmode="numeric" autocomplete="' + (i ? 'off' : 'one-time-code') + '" maxlength="1" aria-label="Chiffre ' + (i + 1) + ' sur 6" class="monte" style="--i:' + i + '">'; }).join('') +
        '</div></fieldset><p class="erreur" id="cx-erreur" role="alert" style="margin-top:.8rem;min-height:1.5em"></p>' +
        '<div style="display:flex;gap:1.6rem;align-items:center;margin-top:.6rem"><button class="bouton" type="submit">Valider</button><button type="button" class="lien" id="cx-retour">' + ic('fleche-gauche') + 'Revenir</button></div></form>' +
        '<p class="connexion__pied">Téléphone perdu ? Utilisez un code de secours à usage unique.</p>';
      var cases = $$('#cases input');
      cases[0].focus();
      cases.forEach(function (c, i) {
        c.addEventListener('input', function () {
          c.value = c.value.replace(/\D/g, '').slice(-1);
          if (c.value && i < 5) cases[i + 1].focus();
          if (cases.every(function (x) { return x.value; })) $('#form-code').requestSubmit();
        });
        c.addEventListener('keydown', function (e) {
          if (e.key === 'Backspace' && !c.value && i > 0) { cases[i - 1].focus(); cases[i - 1].value = ''; e.preventDefault(); }
          if (e.key === 'ArrowLeft' && i > 0) cases[i - 1].focus();
          if (e.key === 'ArrowRight' && i < 5) cases[i + 1].focus();
        });
        c.addEventListener('paste', function (e) {
          var t = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
          if (!t) return; e.preventDefault();
          t.split('').forEach(function (ch, k) { if (cases[k]) cases[k].value = ch; });
          (cases[Math.min(t.length, 5)]).focus();
          if (t.length === 6) $('#form-code').requestSubmit();
        });
      });
      $('#cx-retour').addEventListener('click', function () { cx.etape = 'identifiants'; etapeConnexion(); });
      $('#form-code').addEventListener('submit', function (e) {
        e.preventDefault();
        var code = cases.map(function (x) { return x.value; }).join('');
        var err = $('#cx-erreur');
        if (code.length < 6) { err.textContent = 'Il manque ' + pluriel(6 - code.length, 'chiffre') + '.'; secouer($('#cases')); return; }
        if (code === '000000') { err.textContent = 'Ce code ne correspond pas. Il change toutes les 30 secondes : prenez le suivant.'; secouer($('#cases')); cases.forEach(function (x) { x.value = ''; }); cases[0].focus(); return; }
        entrer();
      });
      return;
    }
    z.innerHTML = '<p class="kicker fondu">Connexion</p><h2 class="connexion__titre compose">' + composer('Bonjour.') + '</h2>' +
      '<form id="form-cx" class="connexion" novalidate>' +
        '<div class="champ monte" style="--i:2"><label class="champ__label" for="cx-id">Identifiant</label><input class="saisie" id="cx-id" name="identifiant" autocomplete="username" autocapitalize="off" spellcheck="false" value="' + esc(cx.identifiant) + '" placeholder="camille"></div>' +
        '<div class="champ monte" style="--i:4"><label class="champ__label" for="cx-mdp">Mot de passe</label><input class="saisie" id="cx-mdp" name="mdp" type="password" autocomplete="current-password"></div>' +
        '<p class="erreur" id="cx-erreur" role="alert"></p>' +
        '<div class="monte" style="--i:6;display:flex;gap:1.6rem;align-items:center;flex-wrap:wrap"><button class="bouton" type="submit">Entrer ' + ic('fleche-droite') + '</button><span class="connexion__pied">Session gardée 30 jours sur cet appareil.</span></div>' +
      '</form>' +
      '<p class="connexion__pied">Mot de passe oublié ? Demandez à l\'administratrice du serveur de le réinitialiser.</p>';
    $('#form-cx').addEventListener('submit', function (e) {
      e.preventDefault();
      var id = $('#cx-id'), mdp = $('#cx-mdp'), err = $('#cx-erreur');
      id.removeAttribute('aria-invalid'); mdp.removeAttribute('aria-invalid');
      if (!id.value.trim()) { err.innerHTML = 'Indiquez votre identifiant.'; id.setAttribute('aria-invalid', 'true'); id.focus(); secouer(id); return; }
      if (!mdp.value) { err.innerHTML = 'Le mot de passe est requis.'; mdp.setAttribute('aria-invalid', 'true'); mdp.focus(); secouer(mdp); return; }
      cx.identifiant = id.value.trim();
      if (mdp.value === 'faux') {
        cx.essais++;
        if (cx.essais >= 3) { cx.etape = 'bloquee'; cx.finBlocage = Date.now() + 5 * MIN; etapeConnexion(); return; }
        err.innerHTML = 'Identifiant ou mot de passe incorrect. Encore ' + pluriel(3 - cx.essais, 'essai') + ' avant blocage.';
        mdp.value = ''; mdp.setAttribute('aria-invalid', 'true'); mdp.focus(); secouer($('#form-cx')); return;
      }
      var u = R.utilisateurs.find(function (x) { return x.identifiant === cx.identifiant; });
      if (u && u.totp) { cx.etape = 'code'; etapeConnexion(); return; }
      entrer();
    });
    if (!cx.identifiant) setTimeout(function () { var i = $('#cx-id'); if (i && !params.get('ecran')) i.focus(); }, 50);
  }
  function secouer(el) { el.classList.remove('secoue'); void el.offsetWidth; el.classList.add('secoue'); }
  function entrer() {
    etat.connecte = true; cx.etape = 'identifiants';
    aller('explorateur');
    setTimeout(function () { toast('Bonjour ' + esc(R.moi.nom.split(' ')[0]) + '. <em>' + pluriel(R.notifications.filter(function (n) { return !n.lu; }).length, 'nouvelle') + '</em> depuis votre dernière visite.', { duree: 4000 }); }, 600);
  }

  /* =======================================================================
     I. DÉFILE : l'explorateur, composé comme une table des matières
     ======================================================================= */
  function dossierCourant() { return R.trouver(E.chemin) || R.arbre; }
  function peutModifier(n) { return n && n.chemin.split('/').length > 2 && !estRO(n.chemin) && !E.enCorbeille; }

  function recalculer() {
    (function idx(n) {
      if (n.type !== 'dossier') return n.taille || 0;
      var total = 0, recent = 0;
      n.enfants.forEach(function (e) { total += idx(e); var t = Date.parse(e.modifie || 0) || 0; if (t > recent) recent = t; });
      n.taille = total; n.nbElements = n.enfants.length;
      if (recent) n.modifie = new Date(recent).toISOString();
      return total;
    })(R.arbre);
  }
  function rechemin(n, p) { n.chemin = joindre(p, n.nom); if (n.enfants) n.enfants.forEach(function (c) { rechemin(c, n.chemin); }); }
  function nomUnique(dossier, nom) {
    var existe = function (x) { return dossier.enfants.some(function (e) { return e.nom === x; }); };
    if (!existe(nom)) return nom;
    var i = nom.lastIndexOf('.'), base = i > 0 ? nom.slice(0, i) : nom, ext = i > 0 ? nom.slice(i) : '';
    for (var k = 2; k < 999; k++) { var c = base + ' (' + k + ')' + ext; if (!existe(c)) return c; }
    return nom + ' ' + Date.now();
  }
  function cloner(n) { var c = {}; for (var k in n) c[k] = n[k]; if (n.enfants) c.enfants = n.enfants.map(cloner); return c; }
  function accord(n, mot) { return n > 1 ? mot + 's' : mot; }

  function trier(liste) {
    var c = E.tri.cle, s = E.tri.sens;
    return liste.slice().sort(function (a, b) {
      var d = (a.type === 'dossier' ? 0 : 1) - (b.type === 'dossier' ? 0 : 1);
      if (d) return d;
      var v = 0;
      if (c === 'taille') v = (a.taille || 0) - (b.taille || 0);
      else if (c === 'date') v = Date.parse(a.modifie) - Date.parse(b.modifie);
      else if (c === 'nature') v = nature(a).localeCompare(nature(b), 'fr');
      if (!v) v = a.nom.localeCompare(b.nom, 'fr', { numeric: true, sensitivity: 'base' }) * (c === 'nom' ? 1 : s);
      return v * s;
    });
  }
  function calculerItems() {
    if (E.enCorbeille) return E.corbeille.map(function (x) { return x.noeud; });
    if (E.recherche.trim()) return R.chercher(E.recherche, 200);
    return trier(dossierCourant().enfants);
  }

  /* Le sommaire de gauche : les volumes comme des chapitres. */
  function sommaireHTML() {
    var h = '<nav class="sommaire" id="sommaire" aria-label="Sommaire des dossiers"><p class="sommaire__titre">Sommaire</p>' +
      '<button type="button" class="arbo__lien" data-chemin="/" data-cible-depot' + (!E.enCorbeille && !E.recherche.trim() && E.chemin === '/' ? ' aria-current="page"' : '') + '><span class="rom">§</span><span>LaTour, vue d\'ensemble</span></button>' +
      '<ul class="arbo">';
    R.arbre.enfants.forEach(function (r, i) { h += noeudArbo(r, 0, ROMAINS[i]); });
    var nb = E.corbeille.length;
    h += '</ul><div class="sommaire__pied">' +
      '<button type="button" class="arbo__lien" data-cmd="corbeille"' + (E.enCorbeille ? ' aria-current="page"' : '') + '><span class="rom">†</span><span>Corbeille</span><span class="compte">' + (nb || '') + '</span></button>' +
      '</div>' +
      '<div class="jauge-volume"><span class="chiffres">' + taille(R.serveur.espaceUtilise) + '</span> <span class="italique">occupés sur</span> <span class="chiffres">' + taille(R.serveur.espaceTotal) + '</span>' +
      '<div class="jauge" role="img" aria-label="Espace occupé : ' + Math.round(R.serveur.espaceUtilise / R.serveur.espaceTotal * 100) + ' %"><i style="--v:' + (R.serveur.espaceUtilise / R.serveur.espaceTotal).toFixed(3) + '"></i></div></div>' +
      '</nav>';
    return h;
  }
  function noeudArbo(n, prof, rom) {
    var courant = !E.enCorbeille && !E.recherche.trim() && E.chemin === n.chemin;
    var ouvert = E.chemin === n.chemin || E.chemin.indexOf(n.chemin + '/') === 0;
    var sous = n.enfants.filter(function (x) { return x.type === 'dossier'; });
    var h = '<li><button type="button" class="arbo__lien" data-chemin="' + esc(n.chemin) + '" data-cible-depot' + (courant ? ' aria-current="page"' : '') + (sous.length ? ' aria-expanded="' + ouvert + '"' : '') + '>' +
      (rom ? '<span class="rom">' + rom + '.</span>' : '') + '<span>' + esc(nomAff(n)) + '</span>' +
      (prof === 0 && estRO(n.chemin) ? '<span class="ro" title="Lecture seule">' + ic('cadenas') + '<span class="vh">(lecture seule)</span></span>' : '') + '</button>';
    if (ouvert && sous.length) h += '<ul>' + sous.map(function (s) { return noeudArbo(s, prof + 1); }).join('') + '</ul>';
    return h + '</li>';
  }

  function arianeHTML(d) {
    var morceaux = [{ nom: 'LaTour', chemin: '/' }];
    if (E.recherche.trim()) morceaux.push({ nom: 'Recherche', courant: true });
    else if (E.enCorbeille) morceaux.push({ nom: 'Corbeille', courant: true });
    else {
      var acc = '';
      d.chemin.split('/').filter(Boolean).forEach(function (p) { acc += '/' + p; morceaux.push({ nom: nomAff(R.trouver(acc)), chemin: acc }); });
      morceaux[morceaux.length - 1].courant = true;
    }
    return '<nav class="ariane" aria-label="Fil d\'Ariane"><ol>' + morceaux.map(function (m) {
      if (m.courant) return '<li><span aria-current="page">' + esc(m.nom) + '</span></li>';
      return '<li><a href="#" data-chemin="' + esc(m.chemin) + '" data-cible-depot>' + esc(m.nom) + '</a></li>';
    }).join('') + '</ol></nav>';
  }

  function enteteHTML(d) {
    var kicker, titre, chapeau, outils = '';
    var q = E.recherche.trim();
    if (q) {
      kicker = 'I. Défile<span class="sep">·</span><span class="discret">Recherche dans tout le serveur</span>';
      titre = '« ' + q + ' »';
      chapeau = E.items.length ? '<strong>' + pluriel(E.items.length, 'entrée') + '</strong> à l\'index, accents et majuscules ignorés.' : 'Aucune entrée à l\'index.';
    } else if (E.enCorbeille) {
      kicker = 'I. Défile<span class="sep">·</span><span class="discret">Pièces écartées</span>';
      titre = 'Corbeille';
      chapeau = E.items.length ? '<strong>' + pluriel(E.items.length, 'pièce') + '</strong> en attente. Elles peuvent être remises à leur place à tout moment.' : 'Rien n\'a été jeté.';
      if (E.items.length) outils = '<button type="button" class="lien" data-act-global="vider">Vider la corbeille</button>';
    } else {
      var r = racineDe(d.chemin);
      kicker = 'I. Défile<span class="sep">·</span><span class="discret">' + (d === R.arbre ? 'Vue d\'ensemble du serveur' : 'Chapitre ' + esc(r ? r.nom : '')) + '</span>';
      titre = nomAff(d);
      var nbD = d.enfants.filter(function (x) { return x.type === 'dossier'; }).length, nbF = d.enfants.length - nbD;
      var parts = [];
      if (nbD) parts.push(pluriel(nbD, 'dossier'));
      if (nbF) parts.push(pluriel(nbF, 'fichier'));
      chapeau = d.enfants.length ? '<strong>' + parts.join(' et ') + '</strong>, ' + taille(d.taille) + '. Dernière modification ' + esc(date(d.modifie).replace(/\.$/, '')) + '.' : 'Un dossier vide, prêt à recevoir.';
      if (d === R.arbre) chapeau = '<strong>Quatre volumes</strong> montés depuis Unraid. Choisissez un chapitre.';
      if (estRO(d.chemin)) chapeau += ' Ce volume est en <strong>lecture seule</strong> : on y lit, on y partage, on n\'y écrit pas.';
      var ecrire = peutEcrire(d.chemin);
      outils = '<button type="button" class="lien" data-act-global="nouveau-dossier"' + (ecrire ? '' : ' disabled') + '>Nouveau dossier</button>' +
        '<button type="button" class="lien" data-act-global="envoyer-ici"' + (ecrire ? '' : ' disabled') + '>Déposer des fichiers ici</button>' +
        (d !== R.arbre ? '<button type="button" class="lien" data-act-global="partager-dossier">Partager ce dossier</button>' : '');
    }
    var tampon = !q && !E.enCorbeille && estRO(d.chemin) ? '<span class="tampon">' + ic('cadenas') + 'Lecture seule</span>' : '';
    return '<header class="tete-dossier">' + arianeHTML(d) +
      '<p class="kicker" style="margin-top:1.2rem">' + kicker + '</p>' +
      '<h1 class="titre-page compose" id="titre-dossier"><span>' + composer(titre) + '</span>' + tampon + '</h1>' +
      '<p class="chapeau">' + chapeau + '</p>' +
      '<div class="barre-outils">' +
        '<button type="button" class="lien ouvrir-sommaire" data-cmd="sommaire">' + ic('menu') + 'Sommaire</button>' + outils +
        '<div class="droite"><span class="petites-cap discret" aria-hidden="true">Vue</span>' +
          '<button type="button" class="lien" data-vue="liste" aria-pressed="' + (E.vue === 'liste') + '">Liste</button>' +
          '<button type="button" class="lien" data-vue="planches" aria-pressed="' + (E.vue === 'planches') + '">Planches</button>' +
        '</div>' +
      '</div>' +
      '<hr class="filet" style="--d:.15s">' +
    '</header>';
  }

  function actionsLigne(n) {
    if (E.enCorbeille) return [['restaurer', 'Restaurer']];
    var a = n.type === 'dossier' ? [['ouvrir', 'Ouvrir'], ['partager', 'Partager']] : [['apercu', 'Aperçu'], ['partager', 'Partager'], ['envoyer', 'Envoyer']];
    if (peutModifier(n)) a.push(['renommer', 'Renommer']);
    return a;
  }
  function ligneHTML(n, i) {
    var dossier = n.type === 'dossier', sel = E.sel.has(n);
    var enCours = n.envoi != null && n.envoi < 1;
    var sous = '';
    if (E.recherche.trim()) sous = '<span class="sous-chemin">' + esc(nomChemin(parentChemin(n.chemin)) || 'LaTour') + '</span>';
    if (E.enCorbeille) { var c = E.corbeille[i]; sous = '<span class="sous-chemin">Venait de ' + esc(nomChemin(c.origine)) + '</span>'; }
    var meta = esc(nature(n)) + ' · ' + taille(n.taille) + ' · ' + (enCours ? 'réception…' : esc(date(n.modifie)));
    var acts = actionsLigne(n).map(function (a) { return '<button type="button" class="lien" tabindex="-1" data-act="' + a[0] + '">' + a[1] + '</button>'; }).join('');
    return '<div role="row" class="ligne' + (dossier ? ' est-dossier' : '') + (enCours ? ' en-envoi' : '') + '" data-i="' + i + '" aria-rowindex="' + (i + 2) + '" aria-selected="' + sel + '" tabindex="' + (i === E.focus ? 0 : -1) + '"' +
      (peutModifier(n) ? ' draggable="true"' : '') + (dossier && !E.enCorbeille ? ' data-cible-depot' : '') + (enCours ? ' style="--p:' + n.envoi.toFixed(3) + '"' : '') + '>' +
      '<span role="gridcell" class="c-coche"><span class="case"><input type="checkbox" tabindex="-1" aria-label="Choisir ' + esc(n.nom) + '"' + (sel ? ' checked' : '') + '><span class="case__boite">' + ic('coche') + '</span></span></span>' +
      '<span role="gridcell" class="c-num">' + deux(i + 1) + '</span>' +
      '<span role="gridcell" class="c-nom"><span class="bloc-nom"><span class="nom" data-ouvrir>' + esc(nomAff(n)) + (dossier ? '<span class="slash" aria-hidden="true">/</span>' : '') + '</span>' + sous +
        '<span class="meta-mobile">' + meta + '</span></span><span class="points" aria-hidden="true"></span><span class="actions">' + acts + '</span></span>' +
      '<span role="gridcell" class="c-nature">' + esc(nature(n)) + (estRO(n.chemin) && n.chemin.split('/').length === 2 ? ' · lecture seule' : '') + '</span>' +
      '<span role="gridcell" class="c-taille">' + taille(n.taille) + '</span>' +
      '<span role="gridcell" class="c-date">' + (enCours ? '<span class="italique accent">réception…</span>' : esc(date(n.modifie))) + '</span>' +
      '<span role="gridcell" class="c-plus-cell"><button type="button" class="c-plus" tabindex="-1" aria-label="Actions pour ' + esc(n.nom) + '">' + ic('points') + '</button></span>' +
    '</div>';
  }

  function visuel(n) {
    var cat = n.type === 'dossier' ? 'dossier' : R.categorie(n.nom);
    if (cat === 'image') return photo(n);
    if (cat === 'video') return photo(n) + '<span class="plaque" style="background:transparent;color:#f6f2ea"><span style="width:2.6rem;height:2.6rem;border:1.5px solid currentColor;border-radius:50%;display:grid;place-items:center;background:rgba(0,0,0,.25)">' + ic('lecture') + '</span></span>';
    if (cat === 'dossier') {
      var imgs = n.enfants.filter(function (x) { return x.type === 'fichier' && R.categorie(x.nom) === 'image'; }).slice(0, 4);
      if (imgs.length >= 4) return '<span class="mosaique">' + imgs.map(function (x) { return photo(x); }).join('') + '</span><span class="plaque__bandeau">' + esc(nomAff(n)) + '</span>';
      return '<span class="plaque plaque--dossier"><span><span class="plaque__titre">' + esc(nomAff(n)) + '</span><br><span class="plaque__compte">' + esc(nature(n)) + '</span></span></span>';
    }
    var ext = R.extension(n.nom) || '?';
    return '<span class="plaque plaque--' + (cat === 'pdf' ? 'pdf' : (cat === 'texte' || cat === 'markdown' || cat === 'code' || cat === 'document') ? 'texte' : 'autre') + '"><span class="plaque__ext">' + esc(ext) + '</span></span>';
  }
  function plancheHTML(n, i) {
    var sel = E.sel.has(n), dossier = n.type === 'dossier';
    return '<div role="row" class="planche' + (dossier ? ' est-dossier' : '') + '" data-i="' + i + '" aria-selected="' + sel + '" tabindex="' + (i === E.focus ? 0 : -1) + '"' +
      (peutModifier(n) ? ' draggable="true"' : '') + (dossier && !E.enCorbeille ? ' data-cible-depot' : '') + ' aria-label="' + esc(nomAff(n)) + ', ' + esc(nature(n)) + ', ' + taille(n.taille) + '">' +
      '<span role="gridcell" class="planche__cell">' +
        '<span class="c-coche"><span class="case"><input type="checkbox" tabindex="-1" aria-label="Choisir ' + esc(n.nom) + '"' + (sel ? ' checked' : '') + '><span class="case__boite">' + ic('coche') + '</span></span></span>' +
        '<button type="button" class="icone plus-planche c-plus" tabindex="-1" aria-label="Actions pour ' + esc(n.nom) + '">' + ic('points') + '</button>' +
        '<span class="planche__image" data-ouvrir>' + visuel(n) + '</span>' +
        '<span class="planche__legende"><span class="fig">' + (i + 1) + '.</span><span class="n nom" data-ouvrir>' + esc(nomAff(n)) + '</span><span class="m">' + (dossier ? esc(nature(n)) + ' · ' : '') + taille(n.taille) + ' · ' + esc(date(n.modifie)) + '</span></span>' +
      '</span></div>';
  }

  function videHTML() {
    var q = E.recherche.trim();
    if (q) return '<div class="vide"><p class="vide__orn" aria-hidden="true">?</p><p class="vide__titre">Rien à l\'index pour « ' + esc(q) + ' ».</p>' +
      '<p class="vide__texte">Vérifiez l\'orthographe, essayez un mot plus court, ou cherchez par extension : pdf, jpg, md.</p>' +
      '<div class="vide__actions"><button type="button" class="lien lien--accent" data-cmd="effacer-recherche">Effacer la recherche</button><button type="button" class="lien" data-cmd="palette">Ouvrir l\'index (Ctrl K)</button></div></div>';
    if (E.enCorbeille) return '<div class="vide"><p class="vide__orn" aria-hidden="true">†</p><p class="vide__titre">La corbeille est vide.</p><p class="vide__texte">Ce que vous supprimez passe par ici avant de disparaître. Rien ne s\'efface sans votre accord.</p></div>';
    var d = dossierCourant(), ecrire = peutEcrire(d.chemin);
    return '<div class="vide"><p class="vide__orn" aria-hidden="true">❦</p><p class="vide__titre">Page blanche.</p>' +
      '<p class="vide__texte">' + (ecrire ? 'Ce dossier attend ses premières pièces. Glissez des fichiers depuis le bureau n\'importe où dans la fenêtre, ou :' : 'Ce dossier est vide, et le volume est en lecture seule.') + '</p>' +
      (ecrire ? '<div class="vide__actions"><button type="button" class="bouton" data-act-global="envoyer-ici">Déposer des fichiers ici</button><button type="button" class="lien" data-act-global="nouveau-dossier">Créer un sous-dossier</button></div>' : '') + '</div>';
  }

  function corpsHTML() {
    if (!E.items.length) return videHTML();
    var lab = 'Contenu de ' + (E.recherche.trim() ? 'la recherche' : E.enCorbeille ? 'la corbeille' : nomAff(dossierCourant()));
    if (E.vue === 'planches') {
      return '<div class="planches" id="grille" role="grid" aria-label="' + esc(lab) + '" aria-multiselectable="true">' + E.items.map(plancheHTML).join('') + '</div>';
    }
    var col = function (cle, nom) {
      var s = E.tri.cle === cle ? (E.tri.sens > 0 ? 'ascending' : 'descending') : 'none';
      return '<span role="columnheader" aria-sort="' + s + '"><button type="button" class="tri" data-tri="' + cle + '">' + nom + '<span class="sens" aria-hidden="true">↑</span></button></span>';
    };
    var tous = E.items.length && E.items.every(function (n) { return E.sel.has(n); });
    return '<div class="toc" id="grille" role="grid" aria-label="' + esc(lab) + '" aria-multiselectable="true" aria-rowcount="' + (E.items.length + 1) + '">' +
      '<div class="toc__entete" role="row" aria-rowindex="1">' +
        '<span role="columnheader" class="c-coche" style="opacity:1"><span class="case"><input type="checkbox" id="tout-choisir" aria-label="Tout choisir"' + (tous ? ' checked' : '') + '><span class="case__boite">' + ic('coche') + '</span></span></span>' +
        '<span role="columnheader" class="c-num"><span class="vh">Numéro</span>N°</span>' +
        col('nom', 'Intitulé') + col('nature', 'Nature') + col('taille', 'Taille') + col('date', 'Modifié') +
      '</div>' +
      '<div class="toc__corps" role="rowgroup">' + E.items.map(ligneHTML).join('') + '</div></div>';
  }

  function rendreExplorateur(o) {
    o = o || {};
    var m = $('#principal');
    if (!m || etat.ecran !== 'explorateur') return;
    var avaitFocus = document.activeElement && document.activeElement.closest && document.activeElement.closest('#grille');
    var d = dossierCourant();
    E.items = calculerItems();
    E.sel.forEach(function (n) { if (E.items.indexOf(n) < 0) E.sel.delete(n); });
    if (E.focus >= E.items.length) E.focus = Math.max(0, E.items.length - 1);
    m.innerHTML = '<div class="defile">' + sommaireHTML() + '<section class="dossier" aria-labelledby="titre-dossier">' + enteteHTML(d) + corpsHTML() + '</section></div>';
    // Cascade des lignes visibles seulement, plafonnée.
    if (!o.calme) {
      $$('#grille [data-i]').slice(0, 14).forEach(function (r, k) { r.classList.add('monte'); r.style.setProperty('--i', k); r.addEventListener('animationend', function () { r.classList.remove('monte'); }, { once: true }); });
    }
    majSelection();
    if (avaitFocus || o.focus) focusLigne(E.focus, true);
  }

  function lignes() { return $$('#grille [data-i]'); }
  function focusLigne(i, garder) {
    var ls = lignes(); if (!ls.length) return;
    i = Math.max(0, Math.min(ls.length - 1, i));
    E.focus = i;
    ls.forEach(function (l, k) { l.tabIndex = k === i ? 0 : -1; });
    ls[i].focus({ preventScroll: false });
    if (!garder) ls[i].scrollIntoView({ block: 'nearest' });
  }

  function majSelection() {
    lignes().forEach(function (l) {
      var n = E.items[+l.dataset.i], s = E.sel.has(n);
      l.setAttribute('aria-selected', s);
      var c = l.querySelector('input[type=checkbox]'); if (c) c.checked = s;
    });
    var g = $('#grille'); if (g) g.classList.toggle('a-selection', E.sel.size > 0);
    var t = $('#tout-choisir'); if (t) { t.checked = E.items.length > 0 && E.sel.size === E.items.length; t.indeterminate = E.sel.size > 0 && E.sel.size < E.items.length; }
    barreSelection();
  }
  function barreSelection() {
    var b = $('#barre-sel');
    if (etat.ecran !== 'explorateur' || E.sel.size === 0) {
      if (b && !b.classList.contains('sort')) { b.classList.add('sort'); setTimeout(function () { if (b.classList.contains('sort')) b.remove(); }, 260); }
      return;
    }
    if (!b || b.classList.contains('sort')) {
      if (b) b.remove();
      b = document.createElement('div'); b.id = 'barre-sel'; b.className = 'selection-barre';
      b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Sélection');
      document.body.appendChild(b);
    }
    var nodes = Array.from(E.sel), total = nodes.reduce(function (s, n) { return s + (n.taille || 0); }, 0);
    var modif = nodes.every(peutModifier);
    var html = '<p class="selection-barre__compte">' + pluriel(nodes.length, 'pièce') + ' <span class="discret">' + accord(nodes.length, 'choisie') + ', ' + taille(total) + '</span></p>';
    if (E.enCorbeille) html += '<button type="button" class="lien lien--accent" data-act-sel="restaurer">Restaurer</button>';
    else {
      if (nodes.length === 1) html += '<button type="button" class="lien lien--accent" data-act-sel="partager">Partager</button>';
      html += '<button type="button" class="lien" data-act-sel="envoyer">Envoyer</button>' +
        '<button type="button" class="lien" data-act-sel="deplacer"' + (modif ? '' : ' disabled') + '>Déplacer</button>' +
        '<button type="button" class="lien" data-act-sel="copier">Copier</button>' +
        '<button type="button" class="lien" data-act-sel="telecharger">Télécharger</button>' +
        '<button type="button" class="lien" data-act-sel="supprimer"' + (modif ? '' : ' disabled') + '>Supprimer</button>';
    }
    html += '<button type="button" class="icone" data-act-sel="aucun" aria-label="Tout désélectionner (Échap)">' + ic('croix') + '</button>';
    b.innerHTML = html;
  }

  function allerDossier(chemin, sens) {
    var ancien = E.chemin;
    if (!sens) sens = chemin.length < ancien.length && ancien.indexOf(chemin) === 0 ? 'retour' : 'avant';
    E.chemin = chemin; E.recherche = ''; E.enCorbeille = false; E.sel.clear(); E.ancre = null;
    var champ = $('#recherche'); if (champ) champ.value = '';
    // Focus sur le dossier d'où l'on vient quand on remonte.
    var d = R.trouver(chemin);
    E.focus = 0;
    if (d && sens === 'retour') { var items = trier(d.enfants); var k = items.findIndex(function (x) { return ancien === x.chemin || ancien.indexOf(x.chemin + '/') === 0; }); if (k >= 0) E.focus = k; }
    fermerSommaireMobile();
    if (etat.ecran !== 'explorateur') { aller('explorateur', { sens: sens }); return; }
    transition(function () { rendreExplorateur({ focus: true }); }, sens);
    annoncer('Dossier ' + nomAff(d) + ' ouvert, ' + pluriel(d ? d.enfants.length : 0, 'élément') + '.');
  }
  function dossierParent() {
    if (E.recherche.trim() || E.enCorbeille) { allerDossier(E.chemin, 'retour'); return; }
    if (E.chemin === '/') return;
    allerDossier(parentChemin(E.chemin), 'retour');
  }
  function ouvrir(n) {
    if (!n) return;
    if (E.enCorbeille) { executer('restaurer', [n]); return; }
    if (n.type === 'dossier') allerDossier(n.chemin, 'avant'); else apercu(n);
  }
  function selection(n) { if (n && !E.sel.has(n)) return [n]; var s = Array.from(E.sel); return s.length ? s : (n ? [n] : []); }

  /* --- Actions ------------------------------------------------------------ */
  function executer(act, nodes) {
    nodes = nodes || [];
    var n = nodes[0];
    switch (act) {
      case 'ouvrir': ouvrir(n); break;
      case 'apercu': apercu(n); break;
      case 'partager': if (n) { etat.partageCible = n; etat.partageCourant = null; } aller('partage'); break;
      case 'envoyer': preparerEnvoi(nodes); aller('transfert'); break;
      case 'renommer': renommer(n); break;
      case 'deplacer': choisirDossier('deplacer', nodes); break;
      case 'copier': choisirDossier('copier', nodes); break;
      case 'telecharger':
        var t = nodes.reduce(function (s, x) { return s + (x.taille || 0); }, 0);
        toast(nodes.length === 1 && n.type === 'fichier' ? 'Téléchargement de <em>' + esc(n.nom) + '</em> lancé (' + taille(t) + ').' : 'Archive zip de ' + pluriel(nodes.length, 'pièce') + ' en préparation (' + taille(t) + ').', { ic: 'fleche-bas' });
        break;
      case 'supprimer': supprimer(nodes); break;
      case 'restaurer': restaurer(nodes); break;
      case 'vider': viderCorbeille(); break;
      case 'nouveau-dossier': nouveauDossier(); break;
      case 'envoyer-ici':
        if (!peutEcrire(dossierCourant().chemin) || E.recherche.trim() || E.enCorbeille) { toast('Impossible de déposer ici : ce volume est en lecture seule.'); break; }
        choisirFichiers(televerserIci); break;
      case 'partager-dossier': etat.partageCible = dossierCourant(); etat.partageCourant = null; aller('partage'); break;
      case 'tout': E.items.forEach(function (x) { E.sel.add(x); }); majSelection(); annoncer(pluriel(E.items.length, 'pièce') + ' choisies.'); break;
      case 'aucun': E.sel.clear(); majSelection(); break;
    }
  }

  function choisirFichiers(rappel) {
    var inp = $('#entree-fichiers');
    inp.value = '';
    inp.onchange = function () { var f = Array.from(inp.files || []); if (f.length) rappel(f); };
    inp.click();
  }

  function nouveauDossier() {
    var d = dossierCourant();
    if (etat.ecran !== 'explorateur' || E.recherche.trim() || E.enCorbeille) { E.recherche = ''; E.enCorbeille = false; }
    if (!peutEcrire(d.chemin)) { toast('Impossible de créer un dossier ici : lecture seule.'); return; }
    var n = { type: 'dossier', nom: nomUnique(d, 'Nouveau dossier'), enfants: [], taille: 0, nbElements: 0, modifie: new Date().toISOString() };
    rechemin(n, d.chemin); d.enfants.push(n); recalculer();
    E.items = calculerItems();
    E.focus = E.items.indexOf(n); E.sel.clear(); E.sel.add(n);
    rendreExplorateur({ calme: true });
    var l = $('#grille [data-i="' + E.focus + '"]'); if (l) l.classList.add('nouvelle');
    renommer(n, true);
  }

  function renommer(n, nouveau) {
    if (!n) return;
    if (!peutModifier(n)) { toast('Lecture seule : <em>' + esc(nomAff(n)) + '</em> ne peut pas être renommé.'); return; }
    var i = E.items.indexOf(n), row = $('#grille [data-i="' + i + '"]');
    if (!row) return;
    var cible = row.querySelector('.nom');
    var inp = document.createElement('input');
    inp.className = 'renommer'; inp.value = n.nom; inp.setAttribute('aria-label', 'Nouveau nom pour ' + n.nom);
    cible.replaceWith(inp); row.draggable = false;
    inp.focus();
    var p = n.nom.lastIndexOf('.'); inp.setSelectionRange(0, n.type === 'fichier' && p > 0 ? p : n.nom.length);
    var fini = false;
    function finir(valider) {
      if (fini) return; fini = true;
      var v = inp.value.trim();
      if (valider && v && v !== n.nom) {
        if (/[\/\\]/.test(v)) { toast('Un nom ne peut pas contenir de barre oblique.'); fini = false; inp.focus(); secouer(inp); return; }
        var parent = R.trouver(parentChemin(n.chemin));
        if (parent.enfants.some(function (e) { return e !== n && e.nom === v; })) { toast('Ce dossier contient déjà « ' + esc(v) + ' ».'); fini = false; inp.focus(); secouer(inp); return; }
        var ancien = n.nom;
        n.nom = v; rechemin(n, parent.chemin);
        if (!nouveau) toast('Renommé en <em>' + esc(v) + '</em>.', { ic: 'coche', annuler: function () { n.nom = ancien; rechemin(n, parent.chemin); E.focus = calculerItems().indexOf(n); rendreExplorateur({ calme: true, focus: true }); } });
        else toast('Dossier <em>' + esc(v) + '</em> créé.', { ic: 'coche' });
      }
      E.items = calculerItems(); E.focus = Math.max(0, E.items.indexOf(n));
      rendreExplorateur({ calme: true, focus: true });
    }
    inp.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finir(true); }
      if (e.key === 'Escape') { e.preventDefault(); finir(false); }
    });
    inp.addEventListener('blur', function () { finir(true); });
    inp.addEventListener('click', function (e) { e.stopPropagation(); });
  }

  function supprimer(nodes) {
    var ok = nodes.filter(peutModifier);
    if (!ok.length) { toast('Rien à supprimer : ' + (nodes.length ? 'lecture seule.' : 'aucune pièce choisie.')); return; }
    var entrees = ok.map(function (n) { var p = R.trouver(parentChemin(n.chemin)); return { noeud: n, parent: p, index: p.enfants.indexOf(n) }; });
    entrees.forEach(function (x) { x.parent.enfants.splice(x.parent.enfants.indexOf(x.noeud), 1); });
    var mises = entrees.map(function (x) { return { noeud: x.noeud, origine: x.parent.chemin, quand: new Date().toISOString() }; });
    E.corbeille = mises.concat(E.corbeille);
    recalculer(); E.sel.clear();
    rendreExplorateur({ calme: true, focus: true });
    var nom = ok.length === 1 ? '<em>' + esc(ok[0].nom) + '</em> mis à la corbeille.' : pluriel(ok.length, 'pièce') + ' ' + accord(ok.length, 'mise') + ' à la corbeille.';
    toast(nom, {
      annuler: function () {
        entrees.slice().sort(function (a, b) { return a.index - b.index; }).forEach(function (x) { x.parent.enfants.splice(Math.min(x.index, x.parent.enfants.length), 0, x.noeud); });
        E.corbeille = E.corbeille.filter(function (c) { return mises.indexOf(c) < 0; });
        recalculer(); E.sel = new Set(ok);
        rendreExplorateur({ calme: true, focus: true });
      }
    });
  }
  function restaurer(nodes) {
    var faits = [];
    nodes.forEach(function (n) {
      var k = E.corbeille.findIndex(function (c) { return c.noeud === n; }); if (k < 0) return;
      var c = E.corbeille[k], p = R.trouver(c.origine) || R.trouver('/' + c.origine.split('/')[1]);
      E.corbeille.splice(k, 1);
      n.nom = nomUnique(p, n.nom); rechemin(n, p.chemin); p.enfants.push(n); faits.push({ c: c, p: p, n: n, k: k });
    });
    recalculer(); E.sel.clear(); rendreExplorateur({ calme: true, focus: true });
    if (faits.length) toast(faits.length === 1 ? '<em>' + esc(faits[0].n.nom) + '</em> est revenu dans ' + esc(nomAff(faits[0].p)) + '.' : pluriel(faits.length, 'pièce') + ' ' + accord(faits.length, 'restaurée') + '.', { ic: 'coche' });
  }
  function viderCorbeille() {
    var avant = E.corbeille.slice(); if (!avant.length) return;
    E.corbeille = []; rendreExplorateur({ calme: true });
    toast('Corbeille vidée : ' + pluriel(avant.length, 'pièce') + ' ' + accord(avant.length, 'effacée') + '.', { annuler: function () { E.corbeille = avant.concat(E.corbeille); rendreExplorateur({ calme: true }); } });
  }

  function deplacer(nodes, dest, copie) {
    if (!dest || !peutEcrire(dest.chemin)) { toast('Destination en lecture seule.'); return; }
    var ok = nodes.filter(function (n) {
      if (!copie && !peutModifier(n)) return false;
      if (n === dest || dest.chemin.indexOf(n.chemin + '/') === 0) return false;
      if (!copie && parentChemin(n.chemin) === dest.chemin) return false;
      return true;
    });
    if (!ok.length) { toast(copie ? 'Rien à copier ici.' : 'Rien à déplacer : ces pièces sont déjà dans ce dossier, ou en lecture seule.'); return; }
    var dn = '<em>' + esc(nomAff(dest)) + '</em>';
    if (copie) {
      var copies = ok.map(function (n) { var c = cloner(n); c.nom = nomUnique(dest, n.nom); rechemin(c, dest.chemin); dest.enfants.push(c); return c; });
      recalculer(); rendreExplorateur({ calme: true, focus: true });
      toast(pluriel(copies.length, 'pièce') + ' ' + accord(copies.length, 'copiée') + ' dans ' + dn + '.', { ic: 'coche', annuler: function () { copies.forEach(function (c) { var i = dest.enfants.indexOf(c); if (i >= 0) dest.enfants.splice(i, 1); }); recalculer(); rendreExplorateur({ calme: true, focus: true }); } });
      return;
    }
    var entrees = ok.map(function (n) { var p = R.trouver(parentChemin(n.chemin)); return { n: n, p: p, i: p.enfants.indexOf(n), nom: n.nom }; });
    entrees.forEach(function (x) { x.p.enfants.splice(x.p.enfants.indexOf(x.n), 1); x.n.nom = nomUnique(dest, x.n.nom); rechemin(x.n, dest.chemin); dest.enfants.push(x.n); });
    recalculer(); E.sel.clear(); rendreExplorateur({ calme: true, focus: true });
    toast(pluriel(ok.length, 'pièce') + ' ' + accord(ok.length, 'déplacée') + ' vers ' + dn + '.', {
      annuler: function () {
        entrees.slice().sort(function (a, b) { return a.i - b.i; }).forEach(function (x) {
          var k = dest.enfants.indexOf(x.n); if (k >= 0) dest.enfants.splice(k, 1);
          x.n.nom = x.nom; rechemin(x.n, x.p.chemin); x.p.enfants.splice(Math.min(x.i, x.p.enfants.length), 0, x.n);
        });
        recalculer(); E.sel = new Set(ok); rendreExplorateur({ calme: true, focus: true });
      }
    });
  }

  /* Réception de fichiers déposés depuis le bureau dans le dossier ouvert. */
  function televerserIci(files) {
    var d = dossierCourant();
    if (E.recherche.trim() || E.enCorbeille || !peutEcrire(d.chemin)) { toast('Impossible de déposer ici : ' + (estRO(d.chemin) ? 'le volume ' + esc(nomAff(R.trouver('/' + d.chemin.split('/')[1]))) + ' est en lecture seule.' : 'choisissez d\'abord un dossier.')); return; }
    var nouveaux = files.map(function (f) {
      var n = { type: 'fichier', nom: nomUnique(d, f.name), taille: f.size, modifie: new Date().toISOString(), auteur: 'u1', envoi: 0, teinte: hash(f.name) % 360, ratio: 1.5 };
      rechemin(n, d.chemin); d.enfants.push(n); return n;
    });
    recalculer(); E.sel.clear(); rendreExplorateur({ calme: true });
    toast('Réception de ' + pluriel(nouveaux.length, 'fichier') + ' dans <em>' + esc(nomAff(d)) + '</em>…');
    var debut = performance.now();
    var durees = nouveaux.map(function (n, k) { return 900 + Math.min(3200, n.taille / (40 * Mo) * 1000) + k * 180; });
    (function pas(ts) {
      var reste = false;
      nouveaux.forEach(function (n, k) {
        if (n.envoi >= 1) return;
        n.envoi = Math.min(1, (ts - debut) / durees[k]);
        var i = E.items.indexOf(n), row = i >= 0 && etat.ecran === 'explorateur' ? $('#grille [data-i="' + i + '"]') : null;
        if (row) row.style.setProperty('--p', n.envoi.toFixed(3));
        if (n.envoi >= 1) {
          delete n.envoi;
          if (row) { row.classList.remove('en-envoi'); row.classList.add('nouvelle'); var dc = row.querySelector('.c-date'); if (dc) dc.textContent = date(n.modifie); var mm = row.querySelector('.meta-mobile'); if (mm) mm.textContent = nature(n) + ' · ' + taille(n.taille) + ' · ' + date(n.modifie); }
        } else reste = true;
      });
      if (reste) requestAnimationFrame(pas);
      else toast(pluriel(nouveaux.length, 'fichier') + ' ' + accord(nouveaux.length, 'rangé') + ' dans <em>' + esc(nomAff(d)) + '</em>.', { ic: 'coche' });
    })(debut);
  }

  /* --- Sommaire mobile (tiroir) ------------------------------------------ */
  function fermerSommaireMobile() { var s = $('#sommaire'); if (s && s.classList.contains('ouvert')) { s.classList.remove('ouvert'); var b = $('[data-cmd="sommaire"]'); if (b) b.focus(); } }
  function basculerSommaireMobile() {
    if (etat.ecran !== 'explorateur') { aller('explorateur'); return; }
    var s = $('#sommaire'); if (!s) return;
    s.classList.toggle('ouvert');
    if (s.classList.contains('ouvert')) { var c = s.querySelector('[aria-current]') || s.querySelector('button'); if (c) c.focus(); }
  }

  /* --- Commandes globales -------------------------------------------------- */
  function commande(c, el) {
    switch (c) {
      case 'palette': ouvrirPalette(); break;
      case 'sommaire': basculerSommaireMobile(); break;
      case 'recherche-mobile': var r = $('.recherche'); r.classList.toggle('ouverte'); if (r.classList.contains('ouverte')) $('#recherche').focus(); break;
      case 'corbeille': E.enCorbeille = true; E.recherche = ''; E.sel.clear(); E.focus = 0; fermerSommaireMobile(); if (etat.ecran !== 'explorateur') aller('explorateur'); else transition(function () { rendreExplorateur({ focus: true }); }); break;
      case 'effacer-recherche': E.recherche = ''; $('#recherche').value = ''; rendreExplorateur(); $('#recherche').focus(); break;
      case 'aide': ouvrirAide(); break;
    }
  }
  function allerSection(id) {
    if (id === 'explorateur' && etat.ecran === 'explorateur') { allerDossier(E.chemin); return; }
    var ordre = ['explorateur', 'partage', 'transfert', 'admin'];
    aller(id, { sens: ordre.indexOf(id) < ordre.indexOf(etat.ecran) ? 'retour' : 'avant' });
  }

  /* --- Souris : clics, double-clics, menu contextuel ---------------------- */
  var dernierPointeur = 'mouse', supprimerClic = false, appui = null;
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!(t instanceof Element)) return;
    var al = t.closest('[data-aller]'); if (al) { allerMaquette(al.getAttribute('data-aller')); $('#maquette').open = false; return; }
    var th = t.closest('[data-theme-bascule]'); if (th) { basculerTheme(); return; }
    var nav = t.closest('[data-nav]'); if (nav) { e.preventDefault(); allerSection(nav.getAttribute('data-nav')); return; }
    var cmd = t.closest('[data-cmd]'); if (cmd) { e.preventDefault(); commande(cmd.getAttribute('data-cmd'), cmd); return; }
    var sel = t.closest('[data-act-sel]'); if (sel) { var a = sel.getAttribute('data-act-sel'); executer(a, Array.from(E.sel)); return; }
    var gl = t.closest('[data-act-global]'); if (gl) { executer(gl.getAttribute('data-act-global'), []); return; }
    if (etat.ecran === 'explorateur') clicExplorateur(e);
  });

  function clicExplorateur(e) {
    var t = e.target;
    var ch = t.closest('[data-chemin]');
    if (ch && !t.closest('#grille')) { e.preventDefault(); allerDossier(ch.getAttribute('data-chemin')); return; }
    var vue = t.closest('[data-vue]');
    if (vue) { var v = vue.getAttribute('data-vue'); if (v !== E.vue) { E.vue = v; transition(function () { rendreExplorateur(); }); annoncer(v === 'liste' ? 'Vue en liste' : 'Vue en planches'); } return; }
    var tri = t.closest('[data-tri]');
    if (tri) { var cle = tri.getAttribute('data-tri'); if (E.tri.cle === cle) E.tri.sens *= -1; else E.tri = { cle: cle, sens: cle === 'nom' || cle === 'nature' ? 1 : -1 }; rendreExplorateur({ calme: true }); var b = $('[data-tri="' + cle + '"]'); if (b) b.focus(); return; }
    if (t.id === 'tout-choisir') { if (t.checked) executer('tout'); else executer('aucun'); return; }
    var item = t.closest('#grille [data-i]');
    if (!item) return;
    var i = +item.getAttribute('data-i'), n = E.items[i];
    if (!n) return;
    var act = t.closest('[data-act]');
    if (act) { E.focus = i; executer(act.getAttribute('data-act'), [n]); return; }
    if (t.closest('.c-plus')) { if (!E.sel.has(n)) { E.sel.clear(); E.sel.add(n); majSelection(); } var r = t.closest('.c-plus').getBoundingClientRect(); ouvrirMenu(selection(n), r.right, r.bottom, t.closest('.c-plus')); return; }
    if (t.matches('input[type=checkbox]')) { if (t.checked) E.sel.add(n); else E.sel.delete(n); E.ancre = n; E.focus = i; majSelection(); return; }
    if (t.closest('.renommer')) return;
    if (supprimerClic) { supprimerClic = false; return; }
    if (e.shiftKey && E.ancre) {
      var a = E.items.indexOf(E.ancre); if (a < 0) a = i;
      if (!(e.ctrlKey || e.metaKey)) E.sel.clear();
      for (var k = Math.min(a, i); k <= Math.max(a, i); k++) E.sel.add(E.items[k]);
    } else if (e.ctrlKey || e.metaKey) {
      if (E.sel.has(n)) E.sel.delete(n); else E.sel.add(n); E.ancre = n;
    } else if (t.closest('[data-ouvrir]') || (dernierPointeur === 'touch' && E.sel.size === 0)) {
      E.focus = i; ouvrir(n); return;
    } else {
      E.sel.clear(); E.sel.add(n); E.ancre = n;
    }
    E.focus = i; focusLigne(i, true); majSelection();
  }
  document.addEventListener('dblclick', function (e) {
    if (etat.ecran !== 'explorateur' || !(e.target instanceof Element)) return;
    var item = e.target.closest('#grille [data-i]');
    if (item && !e.target.closest('[data-ouvrir], [data-act], input, button')) ouvrir(E.items[+item.getAttribute('data-i')]);
  });
  document.addEventListener('contextmenu', function (e) {
    if (etat.ecran !== 'explorateur' || !(e.target instanceof Element)) return;
    if (e.target.closest('input, textarea')) return;
    var zone = e.target.closest('.dossier');
    if (!zone) return;
    e.preventDefault();
    if (dernierPointeur === 'touch') return; // l'appui long gère le menu
    var item = e.target.closest('#grille [data-i]');
    if (item) {
      var i = +item.getAttribute('data-i'), n = E.items[i];
      if (!E.sel.has(n)) { E.sel.clear(); E.sel.add(n); E.ancre = n; }
      E.focus = i; focusLigne(i, true); majSelection();
      ouvrirMenu(Array.from(E.sel), e.clientX, e.clientY, item);
    } else ouvrirMenu([], e.clientX, e.clientY, document.activeElement);
  });
  document.addEventListener('pointerdown', function (e) {
    dernierPointeur = e.pointerType || 'mouse';
    if (!$('#menu-ctx').hidden && !e.target.closest('#menu-ctx')) fermerMenu(true);
    if (e.pointerType !== 'touch' || etat.ecran !== 'explorateur') return;
    var it = e.target.closest('#grille [data-i]'); if (!it) return;
    var x = e.clientX, y = e.clientY;
    appui = { x: x, y: y, t: setTimeout(function () {
      supprimerClic = true;
      var n = E.items[+it.getAttribute('data-i')];
      if (!E.sel.has(n)) { E.sel.clear(); E.sel.add(n); majSelection(); }
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (er) { } }
      ouvrirMenu(Array.from(E.sel), x, y, it);
    }, 520) };
  });
  document.addEventListener('pointermove', function (e) { if (appui && Math.hypot(e.clientX - appui.x, e.clientY - appui.y) > 10) { clearTimeout(appui.t); appui = null; } });
  ['pointerup', 'pointercancel'].forEach(function (t) { document.addEventListener(t, function () { if (appui) { clearTimeout(appui.t); appui = null; } }); });

  /* --- Menu contextuel ----------------------------------------------------- */
  var menuRetour = null;
  function ouvrirMenu(nodes, x, y, retour) {
    var m = $('#menu-ctx');
    menuRetour = retour || document.activeElement;
    var un = nodes.length === 1 ? nodes[0] : null, modif = nodes.length && nodes.every(peutModifier);
    var items = [];
    if (E.enCorbeille && nodes.length) items = [['restaurer', 'Restaurer', 'Entrée'], '-', ['vider', 'Vider la corbeille', '']];
    else if (!nodes.length) {
      var ecr = peutEcrire(dossierCourant().chemin) && !E.recherche.trim() && !E.enCorbeille;
      items = [['nouveau-dossier', 'Nouveau dossier', '', !ecr], ['envoyer-ici', 'Déposer des fichiers ici', '', !ecr], '-', ['tout', 'Tout choisir', 'Ctrl A', !E.items.length]];
    } else {
      if (un) items.push(un.type === 'dossier' ? ['ouvrir', 'Ouvrir', 'Entrée'] : ['apercu', 'Aperçu', 'Espace']);
      if (un) items.push(['partager', 'Partager un lien…', '']);
      items.push(['envoyer', nodes.length > 1 ? 'Envoyer ces ' + nodes.length + ' pièces…' : 'Envoyer par Re:File…', '']);
      items.push('-');
      if (un) items.push(['renommer', 'Renommer', 'F2', !modif]);
      items.push(['deplacer', 'Déplacer vers…', '', !modif]);
      items.push(['copier', 'Copier vers…', '']);
      items.push(['telecharger', nodes.length > 1 ? 'Télécharger en zip' : 'Télécharger', '']);
      items.push('-');
      items.push(['supprimer', 'Mettre à la corbeille', 'Suppr', !modif, 'danger']);
    }
    var titre = un ? esc(nomAff(un)) : nodes.length ? pluriel(nodes.length, 'pièce') + ' ' + accord(nodes.length, 'choisie') : esc(E.enCorbeille ? 'Corbeille' : nomAff(dossierCourant()));
    m.innerHTML = '<p class="menu-ctx__titre" aria-hidden="true">' + titre + (!modif && nodes.length && !E.enCorbeille ? ' · lecture seule' : '') + '</p>' + items.map(function (it) {
      if (it === '-') return '<div role="separator"></div>';
      return '<button type="button" role="menuitem" tabindex="-1" data-menu="' + it[0] + '"' + (it[3] ? ' aria-disabled="true"' : '') + (it[4] ? ' class="' + it[4] + '"' : '') + '>' + it[1] + (it[2] ? '<span class="rac">' + it[2] + '</span>' : '') + '</button>';
    }).join('');
    m.setAttribute('aria-label', 'Actions pour ' + (un ? nomAff(un) : titre.replace(/<[^>]+>/g, '')));
    m.hidden = false;
    m.style.left = '0px'; m.style.top = '0px';
    var w = m.offsetWidth, h = m.offsetHeight;
    var px = Math.min(x, innerWidth - w - 8), py = Math.min(y, innerHeight - h - 8);
    px = Math.max(8, px); py = Math.max(8, py);
    m.style.left = px + 'px'; m.style.top = py + 'px';
    m.style.setProperty('--ox', (x - px) + 'px'); m.style.setProperty('--oy', (y - py) + 'px');
    m.style.animation = 'none'; void m.offsetWidth; m.style.animation = '';
    var premier = m.querySelector('[role=menuitem]:not([aria-disabled])'); if (premier) premier.focus();
    m.onclick = function (e) {
      var b = e.target.closest('[data-menu]'); if (!b || b.getAttribute('aria-disabled')) return;
      var a = b.getAttribute('data-menu');
      fermerMenu(a === 'renommer' || a === 'supprimer' || a === 'tout');
      executer(a, nodes);
    };
    m.onkeydown = function (e) {
      var bs = $$('[role=menuitem]:not([aria-disabled])', m), k = bs.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); bs[(k + 1) % bs.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); bs[(k - 1 + bs.length) % bs.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); bs[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); bs[bs.length - 1].focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); fermerMenu(true); }
      else if (e.key.length === 1) { var c = bs.find(function (b) { return sansAccents(b.textContent).indexOf(sansAccents(e.key)) === 0; }); if (c) c.focus(); }
    };
  }
  function fermerMenu(rendreFocus) {
    var m = $('#menu-ctx'); if (!m || m.hidden) return;
    m.hidden = true;
    if (rendreFocus && menuRetour && document.contains(menuRetour)) menuRetour.focus();
  }
  window.addEventListener('scroll', function () { fermerMenu(false); }, { passive: true });
  window.addEventListener('resize', function () { fermerMenu(false); });

  /* --- Clavier ------------------------------------------------------------- */
  function colonnesPlanches() {
    var ls = lignes(); if (ls.length < 2) return 1;
    var top = ls[0].offsetTop, c = 0;
    for (var i = 0; i < ls.length && ls[i].offsetTop === top; i++) c++;
    return Math.max(1, c);
  }
  function clavierGrille(e) {
    var n = E.items[E.focus], max = E.items.length - 1, i = E.focus, j = null;
    var cols = E.vue === 'planches' ? colonnesPlanches() : 1;
    var ctrl = e.ctrlKey || e.metaKey;
    switch (e.key) {
      case 'ArrowDown': j = i + cols; break;
      case 'ArrowUp': if (e.altKey) { e.preventDefault(); dossierParent(); return; } j = i - cols; break;
      case 'ArrowRight': if (E.vue === 'planches') j = i + 1; break;
      case 'ArrowLeft': if (E.vue === 'planches') j = i - 1; break;
      case 'Home': j = 0; break;
      case 'End': j = max; break;
      case 'PageDown': j = i + 10 * cols; break;
      case 'PageUp': j = i - 10 * cols; break;
      case 'Enter': e.preventDefault(); ouvrir(n); return;
      case ' ':
        e.preventDefault();
        if (ctrl || n.type === 'dossier' || E.enCorbeille) { if (E.sel.has(n)) E.sel.delete(n); else E.sel.add(n); E.ancre = n; majSelection(); }
        else apercu(n);
        return;
      case 'F2': e.preventDefault(); renommer(n); return;
      case 'Delete': e.preventDefault(); supprimer(selection(n)); return;
      case 'Backspace': e.preventDefault(); dossierParent(); return;
      case 'Escape': if (E.sel.size) { e.preventDefault(); E.sel.clear(); majSelection(); annoncer('Sélection vidée.'); } return;
      case 'ContextMenu': e.preventDefault(); menuSurLigne(); return;
      case 'F10': if (e.shiftKey) { e.preventDefault(); menuSurLigne(); } return;
      case 'a': case 'A': if (ctrl) { e.preventDefault(); executer('tout'); } return;
      default: return;
    }
    if (j == null) return;
    e.preventDefault();
    j = Math.max(0, Math.min(max, j));
    if (e.shiftKey) {
      if (!E.ancre) E.ancre = n;
      var a = E.items.indexOf(E.ancre);
      E.sel.clear(); for (var k = Math.min(a, j); k <= Math.max(a, j); k++) E.sel.add(E.items[k]);
    } else if (!ctrl) { E.sel.clear(); E.sel.add(E.items[j]); E.ancre = E.items[j]; }
    focusLigne(j); majSelection();
  }
  function menuSurLigne() {
    var n = E.items[E.focus], row = $('#grille [data-i="' + E.focus + '"]');
    if (!n || !row) { ouvrirMenu([], 200, 200); return; }
    if (!E.sel.has(n)) { E.sel.clear(); E.sel.add(n); majSelection(); }
    var r = row.getBoundingClientRect();
    ouvrirMenu(Array.from(E.sel), Math.min(r.left + 260, r.right - 40), r.top + r.height * .7, row);
  }

  document.addEventListener('keydown', function (e) {
    var t = e.target, saisie = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    var app = !!ECRANS_APP[etat.ecran];
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { if (app) { e.preventDefault(); ouvrirPalette(); } return; }
    if (document.querySelector('dialog[open]') || !$('#menu-ctx').hidden) return;
    if (e.key === 'Escape' && $('#sommaire.ouvert')) { fermerSommaireMobile(); return; }
    if (saisie || !app) return;
    if (e.key === '/') { e.preventDefault(); var r = $('.recherche'); if (r) r.classList.add('ouverte'); var c = $('#recherche'); if (c) { c.focus(); c.select(); } return; }
    if (e.key === '?') { e.preventDefault(); ouvrirAide(); return; }
    if (etat.ecran !== 'explorateur') return;
    if (t.closest && t.closest('#grille') && t.closest('[data-i]')) { clavierGrille(e); return; }
    var ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) { e.preventDefault(); dossierParent(); }
    else if (ctrl && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); executer('tout'); }
    else if (e.key === 'Delete' && E.sel.size) { e.preventDefault(); supprimer(Array.from(E.sel)); }
    else if (e.key === 'Escape' && E.sel.size) { E.sel.clear(); majSelection(); }
    else if ((e.key === 'ArrowDown' || e.key === 'j') && !t.closest('#grille') && !t.closest('button, a')) { e.preventDefault(); focusLigne(E.focus); }
    else if (e.key === 'F2' && E.sel.size === 1) { e.preventDefault(); renommer(Array.from(E.sel)[0]); }
  });

  /* --- Glisser-déposer ----------------------------------------------------- */
  var glisse = null, compteurDrag = 0;
  function aDesFichiers(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0 && !glisse; }
  function cibleDepot(el) {
    if (!el) return null;
    if (el.hasAttribute('data-chemin')) return R.trouver(el.getAttribute('data-chemin'));
    if (el.hasAttribute('data-i')) { var n = E.items[+el.getAttribute('data-i')]; return n && n.type === 'dossier' ? n : null; }
    return null;
  }
  document.addEventListener('dragstart', function (e) {
    var row = e.target instanceof Element && e.target.closest('#grille [data-i]');
    if (!row) return;
    var n = E.items[+row.getAttribute('data-i')];
    if (!E.sel.has(n)) { E.sel.clear(); E.sel.add(n); majSelection(); }
    var nodes = Array.from(E.sel).filter(peutModifier);
    if (!nodes.length) { e.preventDefault(); return; }
    glisse = nodes;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-refile', nodes.map(function (x) { return x.chemin; }).join('\n'));
    e.dataTransfer.setData('text/plain', nodes.map(function (x) { return x.nom; }).join('\n'));
    var img = document.createElement('div'); img.className = 'image-glisse';
    img.innerHTML = nodes.length === 1 ? 'Déplacer <b>' + esc(nodes[0].nom) + '</b>' : 'Déplacer <b>' + nodes.length + ' pièces</b> : ' + esc(nodes.slice(0, 2).map(function (x) { return x.nom; }).join(', ')) + (nodes.length > 2 ? '…' : '');
    document.body.appendChild(img); e.dataTransfer.setDragImage(img, 18, 18); setTimeout(function () { img.remove(); }, 0);
    setTimeout(function () { nodes.forEach(function (x) { var r = $('#grille [data-i="' + E.items.indexOf(x) + '"]'); if (r) r.classList.add('glisse'); }); }, 0);
  });
  document.addEventListener('dragend', function () { glisse = null; $$('.glisse').forEach(function (r) { r.classList.remove('glisse'); }); $$('.cible-depot').forEach(function (r) { r.classList.remove('cible-depot'); }); });

  window.addEventListener('dragenter', function (e) {
    if (glisse) return;
    if (!aDesFichiers(e) || !ECRANS_APP[etat.ecran] && etat.ecran !== 'depot') return;
    e.preventDefault(); compteurDrag++;
    montrerVoile();
  });
  window.addEventListener('dragover', function (e) {
    if (glisse) {
      var el = e.target instanceof Element && e.target.closest('[data-cible-depot]');
      var dest = cibleDepot(el);
      $$('.cible-depot').forEach(function (r) { if (r !== el) r.classList.remove('cible-depot'); });
      if (dest && peutEcrire(dest.chemin) && glisse.indexOf(dest) < 0 && !glisse.some(function (g) { return dest.chemin.indexOf(g.chemin + '/') === 0; })) {
        e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('cible-depot');
      }
      return;
    }
    if (aDesFichiers(e) && (ECRANS_APP[etat.ecran] || etat.ecran === 'depot')) { e.preventDefault(); e.dataTransfer.dropEffect = $('#depot-global').classList.contains('refus') ? 'none' : 'copy'; }
  });
  window.addEventListener('dragleave', function (e) {
    if (glisse || !aDesFichiers(e)) return;
    compteurDrag--; if (compteurDrag <= 0) { compteurDrag = 0; cacherVoile(); }
  });
  window.addEventListener('drop', function (e) {
    if (glisse) {
      var el = e.target instanceof Element && e.target.closest('[data-cible-depot]');
      var dest = cibleDepot(el);
      if (dest) { e.preventDefault(); var g = glisse; glisse = null; deplacer(g, dest, false); }
      return;
    }
    if (!aDesFichiers(e)) return;
    e.preventDefault(); compteurDrag = 0; cacherVoile();
    var files = Array.from(e.dataTransfer.files || []);
    if (files.length) recevoirFichiers(files);
  });
  function montrerVoile() {
    var v = $('#depot-global'), titre = 'Lâchez vos fichiers', detail = '', refus = false;
    if (etat.ecran === 'explorateur') {
      var d = dossierCourant();
      if (E.recherche.trim() || E.enCorbeille || !peutEcrire(d.chemin)) { refus = true; titre = 'Pas ici.'; detail = estRO(d.chemin) ? 'Le volume ' + nomAff(R.trouver('/' + d.chemin.split('/')[1])) + ' est en lecture seule.' : 'Ouvrez d\'abord un dossier pour y déposer des fichiers.'; }
      else { titre = 'Déposer dans « ' + nomAff(d) + ' »'; detail = 'Les fichiers rejoindront ce dossier, sous vos yeux.'; }
    } else if (etat.ecran === 'transfert') { titre = 'Ajouter à l\'envoi'; detail = 'Ils seront joints à la lettre en préparation.'; }
    else if (etat.ecran === 'depot') { titre = 'Déposer pour ' + R.utilisateur(R.demandes[1].auteur).nom.split(' ')[0]; detail = 'Vos fichiers rejoindront sa demande.'; }
    else { titre = 'Nouvel envoi'; detail = 'Lâchez vos fichiers pour préparer un transfert.'; }
    $('#depot-global-titre').textContent = titre; $('#depot-global-detail').textContent = detail;
    v.classList.toggle('refus', refus); v.hidden = false;
  }
  function cacherVoile() { $('#depot-global').hidden = true; }
  function recevoirFichiers(files) {
    if (etat.ecran === 'explorateur') televerserIci(files);
    else if (etat.ecran === 'transfert') ajouterEnvoi(files);
    else if (etat.ecran === 'depot') ajouterDepot(files);
    else { aller('transfert'); ajouterEnvoi(files); }
  }

  /* --- Dialogues : ouverture, piège de focus natif, retour du focus ------- */
  function ouvrirDlg(dlg, surFermeture) {
    var retour = document.activeElement;
    if (dlg.open) dlg.close();
    dlg.showModal();
    dlg.addEventListener('close', function f() {
      dlg.removeEventListener('close', f);
      if (surFermeture) surFermeture();
      if (retour && document.contains(retour) && retour !== document.body) retour.focus();
      else if (etat.ecran === 'explorateur') focusLigne(E.focus, true);
    });
  }
  $$('dialog').forEach(function (d) {
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
  });

  /* --- Choix d'un dossier (déplacer / copier) ----------------------------- */
  function choisirDossier(mode, nodes) {
    if (!nodes.length) return;
    if (mode === 'deplacer' && !nodes.every(peutModifier)) { toast('Lecture seule : ces pièces ne peuvent pas être déplacées.'); return; }
    var dlg = $('#dlg-choix');
    var dossiers = [];
    (function p(n, prof) { if (n.type !== 'dossier') return; if (n !== R.arbre) dossiers.push({ n: n, prof: prof }); n.enfants.forEach(function (c) { p(c, prof + 1); }); })(R.arbre, -1);
    var titre = mode === 'copier' ? 'Copier vers…' : 'Déplacer vers…';
    dlg.innerHTML = '<div class="dlg__feuille"><button type="button" class="icone dlg__fermer" aria-label="Fermer">' + ic('croix') + '</button>' +
      '<p class="kicker">' + (nodes.length === 1 ? esc(nodes[0].nom) : pluriel(nodes.length, 'pièce')) + '</p><h2 class="dlg__titre" id="choix-titre">' + titre + '</h2>' +
      '<label class="champ"><span class="champ__label">Filtrer les dossiers</span><input class="saisie" id="choix-filtre" placeholder="Factures, 2026, Lumen…" autocomplete="off"></label>' +
      '<ul class="choix-dossiers" id="choix-liste"></ul></div>';
    function lister(q) {
      q = sansAccents(q || '');
      $('#choix-liste', dlg).innerHTML = dossiers.filter(function (x) { return !q || sansAccents(x.n.chemin).indexOf(q) >= 0; }).slice(0, 80).map(function (x) {
        var interdit = !peutEcrire(x.n.chemin) || nodes.some(function (g) { return g === x.n || x.n.chemin.indexOf(g.chemin + '/') === 0; });
        return '<li><button type="button" data-dest="' + esc(x.n.chemin) + '"' + (interdit ? ' aria-disabled="true"' : '') + '><span class="prof">' + '  '.repeat(Math.max(0, x.prof)) + '</span>' + esc(nomAff(x.n)) +
          (estRO(x.n.chemin) && x.prof === 0 ? ' <span class="italique discret">lecture seule</span>' : '') + (x.n.chemin === E.chemin ? ' <span class="italique discret">(ouvert)</span>' : '') + '</button></li>';
      }).join('') || '<li class="palette__vide">Aucun dossier ne correspond.</li>';
    }
    lister('');
    $('#choix-filtre', dlg).addEventListener('input', function (e) { lister(e.target.value); });
    $('.dlg__fermer', dlg).addEventListener('click', function () { dlg.close(); });
    $('#choix-liste', dlg).addEventListener('click', function (e) {
      var b = e.target.closest('[data-dest]'); if (!b || b.getAttribute('aria-disabled')) return;
      dlg.close(); deplacer(nodes, R.trouver(b.getAttribute('data-dest')), mode === 'copier');
    });
    ouvrirDlg(dlg);
    $('#choix-filtre', dlg).focus();
  }

  /* --- Aperçu ----------------------------------------------------------- */
  var lecture = null;
  function rendreMarkdown(src) {
    var h = '', liste = null;
    function inl(t) { return esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>'); }
    function fermer() { if (liste) { h += '</' + liste + '>'; liste = null; } }
    src.split('\n').forEach(function (l) {
      var m;
      if ((m = l.match(/^(#{1,3})\s+(.*)/))) { fermer(); h += '<h' + m[1].length + '>' + inl(m[2]) + '</h' + m[1].length + '>'; }
      else if ((m = l.match(/^\s*[-*]\s+(.*)/))) { if (liste !== 'ul') { fermer(); h += '<ul>'; liste = 'ul'; } h += '<li>' + inl(m[1]) + '</li>'; }
      else if ((m = l.match(/^\s*\d+\.\s+(.*)/))) { if (liste !== 'ol') { fermer(); h += '<ol>'; liste = 'ol'; } h += '<li>' + inl(m[1]) + '</li>'; }
      else if ((m = l.match(/^>\s?(.*)/))) { fermer(); h += '<blockquote>' + inl(m[1]) + '</blockquote>'; }
      else if (!l.trim()) fermer();
      else { fermer(); h += '<p>' + inl(l) + '</p>'; }
    });
    fermer();
    return h;
  }
  function colorer(src) {
    var re = /(\/\/.*$|\/\*.*?\*\/)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`)|\b(import|from|const|let|var|function|return|if|else|new|export|default|await|async|process)\b|(\b\d+(?:\.\d+)?\b|#[0-9a-fA-F]{3,6}\b)/g;
    return src.split('\n').map(function (l) {
      var out = '', last = 0, m;
      re.lastIndex = 0;
      while ((m = re.exec(l))) {
        out += esc(l.slice(last, m.index));
        var cls = m[1] ? 'tk-c' : m[2] ? 'tk-s' : m[3] ? 'tk-k' : 'tk-n';
        out += '<span class="' + cls + '">' + esc(m[0]) + '</span>';
        last = re.lastIndex;
      }
      return '<span class="ln">' + out + esc(l.slice(last)) + '</span>';
    }).join('\n');
  }
  function contenuApercu(n, idx) {
    var cat = R.categorie(n.nom);
    if (cat === 'image') {
      var ratio = n.ratio || 1.5;
      return '<figure style="margin:0;display:grid;justify-items:center;width:100%"><div class="apercu-image" style="aspect-ratio:' + ratio + ';width:min(100%, calc((100vh - 17rem) * ' + ratio + '))">' + photo(n) + '</div>' +
        '<figcaption class="figure-legende">Planche ' + (idx + 1) + '. ' + esc(n.nom) + '</figcaption></figure>';
    }
    if (cat === 'video') {
      var duree = n.duree || 360;
      return '<div class="lecteur" id="lecteur"><div class="lecteur__ecran">' + photo(n) +
        '<button type="button" class="lecteur__grand" data-lecture aria-label="Lire la vidéo"><span>' + ic('lecture') + '</span></button>' +
        '<span class="lecteur__titre-film">' + esc(n.nom.replace(/\.[^.]+$/, '')) + '</span></div>' +
        '<div class="lecteur__barre"><button type="button" class="icone" data-lecture aria-label="Lecture">' + ic('lecture') + '</button><span id="l-temps">0:00</span><span class="piste"><i id="l-piste"></i></span><span>' + R.fmt.duree(duree) + '</span></div></div>';
    }
    if (cat === 'audio') {
      var s = hash(n.nom), bars = '';
      for (var b = 0; b < 96; b++) {
        s = (s * 16807) % 2147483647;
        var env = Math.sin(Math.PI * (b / 96)) * .6 + .4, hgt = Math.max(4, (s % 1000) / 1000 * 80 * env + 6);
        bars += '<rect x="' + (b * 5 + 1) + '" y="' + (50 - hgt / 2) + '" width="3" height="' + hgt.toFixed(1) + '" rx="1" fill="currentColor"/>';
      }
      return '<div class="onde" id="lecteur"><p class="kicker">Enregistrement sonore</p><h3 class="onde__titre">' + esc(n.nom.replace(/\.[^.]+$/, '')) + '</h3>' +
        '<svg class="onde__svg" viewBox="0 0 480 100" preserveAspectRatio="none" aria-hidden="true">' + bars + '<line class="onde__tete" id="l-tete" x1="0" x2="0" y1="0" y2="100"/></svg>' +
        '<div class="lecteur__barre"><button type="button" class="icone" data-lecture aria-label="Lecture">' + ic('lecture') + '</button><span id="l-temps">0:00</span><span class="piste"><i id="l-piste"></i></span><span>' + R.fmt.duree(n.duree || 240) + '</span></div></div>';
    }
    if (cat === 'pdf') {
      var pages = Math.min(3, n.pages || 3), titre = n.nom.replace(/\.pdf$/i, '').replace(/[-_]/g, ' ');
      var h = '<div class="pages-pdf">';
      for (var p = 0; p < pages; p++) {
        h += '<div class="page-pdf" style="--i:' + p + ';--h:' + (hash(n.nom) % 360) + '" aria-hidden="true">' + (p === 0 ? '<h4>' + esc(titre) + '</h4>' : '') +
          [92, 100, 86, 97, 74].map(function (w) { return '<span class="ligne-txt" style="width:' + w + '%"></span>'; }).join('') +
          (p === 0 ? '<span class="bloc-txt"></span>' : '') +
          [100, 94, 98, 63].map(function (w) { return '<span class="ligne-txt" style="width:' + w + '%"></span>'; }).join('') +
          '<span class="num-page">' + (p + 1) + ' / ' + (n.pages || pages) + '</span></div>';
      }
      return h + '</div>';
    }
    if (cat === 'markdown' && n.contenu) return '<article class="apercu-texte md">' + rendreMarkdown(n.contenu) + '</article>';
    if (cat === 'code' && n.contenu) return '<div class="apercu-texte"><pre class="code">' + colorer(n.contenu) + '</pre></div>';
    if (cat === 'texte' && n.contenu) {
      if (R.extension(n.nom) === 'csv') {
        var rows = n.contenu.split('\n').map(function (l) { return l.split(';'); });
        return '<div class="apercu-texte"><table class="csv"><thead><tr>' + rows[0].map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.slice(1).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
      }
      return '<div class="apercu-texte"><pre>' + esc(n.contenu) + '</pre></div>';
    }
    return '<div class="vide" style="justify-items:center;text-align:center"><p class="vide__orn" aria-hidden="true">' + esc(R.extension(n.nom) || '?') + '</p><p class="vide__titre">Pas d\'aperçu pour ce format.</p><p class="vide__texte">' + esc(NATURE[cat]) + ', ' + taille(n.taille) + '. Téléchargez-le pour l\'ouvrir avec le bon logiciel.</p></div>';
  }
  function arreterLecture() { if (lecture) { cancelAnimationFrame(lecture.raf); lecture = null; } }
  function apercu(n, liste, o) {
    if (!n) return;
    if (n.type === 'dossier') { allerDossier(n.chemin); return; }
    o = o || {};
    liste = liste || E.items.filter(function (x) { return x.type === 'fichier'; });
    var dlg = $('#dlg-apercu'), i = Math.max(0, liste.indexOf(n));
    function rendre() {
      arreterLecture();
      var f = liste[i], cat = R.categorie(f.nom), auteur = f.auteur ? R.utilisateur(f.auteur) : null;
      dlg.innerHTML = '<div class="apercu">' +
        '<header class="apercu__tete"><p class="kicker" style="flex:none">' + esc(NATURE[cat]) + '</p><h2 class="apercu__titre" id="apercu-titre">' + esc(f.nom) + '</h2>' +
          (liste.length > 1 ? '<button type="button" class="icone" data-ap="prec" aria-label="Pièce précédente (flèche gauche)">' + ic('fleche-gauche') + '</button><span class="chiffres discret" style="font-size:.95rem">' + (i + 1) + ' / ' + liste.length + '</span><button type="button" class="icone" data-ap="suiv" aria-label="Pièce suivante (flèche droite)">' + ic('fleche-droite') + '</button>' : '') +
          (o.public ? '' : '<button type="button" class="lien" data-ap="partager">Partager</button>') +
          '<button type="button" class="lien" data-ap="telecharger">' + ic('fleche-bas') + 'Télécharger</button>' +
          '<button type="button" class="icone" data-ap="fermer" aria-label="Fermer l\'aperçu (Échap)">' + ic('croix') + '</button></header>' +
        '<div class="apercu__scene">' + contenuApercu(f, i) + '</div>' +
        '<footer class="apercu__pied"><span class="legende">' + taille(f.taille) + (f.modifie ? ', modifié ' + esc(date(f.modifie)) : '') + (auteur ? ', par ' + esc(auteur.nom) : '') + '.</span>' +
          (f.chemin && !o.public ? '<span class="mono">' + esc(nomChemin(parentChemin(f.chemin))) + '</span>' : '') +
          '<span class="droite"><span><kbd>←</kbd> <kbd>→</kbd> parcourir</span><span><kbd>Échap</kbd> fermer</span></span></footer></div>';
      var fermer = $('[data-ap="fermer"]', dlg); fermer.focus();
      annoncer('Aperçu de ' + f.nom + ', ' + (i + 1) + ' sur ' + liste.length);
    }
    dlg.onclick = function (e) {
      var b = e.target.closest('[data-ap]');
      if (b) {
        var a = b.getAttribute('data-ap');
        if (a === 'fermer') dlg.close();
        else if (a === 'prec') { i = (i - 1 + liste.length) % liste.length; rendre(); }
        else if (a === 'suiv') { i = (i + 1) % liste.length; rendre(); }
        else if (a === 'telecharger') toast('Téléchargement de <em>' + esc(liste[i].nom) + '</em> lancé.', { ic: 'fleche-bas' });
        else if (a === 'partager') { var f = liste[i]; dlg.close(); executer('partager', [f]); }
        return;
      }
      if (e.target.closest('[data-lecture]')) basculerLecture(liste[i]);
    };
    dlg.onkeydown = function (e) {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight' && liste.length > 1) { e.preventDefault(); i = (i + 1) % liste.length; rendre(); }
      if (e.key === 'ArrowLeft' && liste.length > 1) { e.preventDefault(); i = (i - 1 + liste.length) % liste.length; rendre(); }
      if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); dlg.close(); }
    };
    rendre();
    if (!dlg.open) ouvrirDlg(dlg, arreterLecture);
    $('[data-ap="fermer"]', dlg).focus();
  }
  function basculerLecture(f) {
    var l = $('#lecteur'); if (!l) return;
    if (lecture) { cancelAnimationFrame(lecture.raf); lecture.pos = lecture.pos; lecture.actif = !lecture.actif; }
    else lecture = { pos: 0, actif: true, duree: f.duree || (R.categorie(f.nom) === 'audio' ? 240 : 360) };
    l.classList.toggle('joue', lecture.actif);
    $$('[data-lecture]', l).forEach(function (b) { b.setAttribute('aria-label', lecture.actif ? 'Pause' : 'Lecture'); if (b.classList.contains('icone')) b.innerHTML = ic(lecture.actif ? 'pause' : 'lecture'); });
    if (!lecture.actif) return;
    var rects = $$('.onde__svg rect', l), prec = performance.now();
    (function pas(ts) {
      if (!lecture || !lecture.actif || !document.contains(l)) return;
      lecture.pos = Math.min(lecture.duree, lecture.pos + (ts - prec) / 1000); prec = ts;
      var p = lecture.pos / lecture.duree;
      var pi = $('#l-piste'); if (pi) pi.style.transform = 'scaleX(' + p.toFixed(4) + ')';
      var tt = $('#l-temps'); if (tt) tt.textContent = R.fmt.duree(lecture.pos);
      var tete = $('#l-tete'); if (tete) tete.setAttribute('transform', 'translate(' + (p * 480).toFixed(1) + ' 0)');
      var lim = Math.floor(p * rects.length); rects.forEach(function (r, k) { r.classList.toggle('joue', k < lim); });
      if (p < 1) lecture.raf = requestAnimationFrame(pas);
    })(prec);
  }

  /* --- Palette de commandes (Ctrl+K) : l'index ------------------------------ */
  function cibleCourante() {
    if (etat.ecran === 'explorateur') { var s = Array.from(E.sel); if (s.length) return s[0]; return E.items[E.focus] || null; }
    return null;
  }
  function commandes() {
    var sombre = themeActuel() === 'sombre';
    return [
      { g: 'Actions', t: 'Partager…', d: 'un lien vers la pièce choisie', m: 'lien partage refiler', run: function () { var n = cibleCourante(); if (n) { etat.partageCible = n; etat.partageCourant = null; } aller('partage'); } },
      { g: 'Actions', t: 'Envoyer des fichiers', d: 'III. Envoi, depuis l\'ordinateur', m: 'upload transfert televerser', run: function () { aller('transfert'); setTimeout(function () { choisirFichiers(ajouterEnvoi); }, 60); } },
      { g: 'Actions', t: 'Nouveau dossier', d: 'dans le dossier ouvert', m: 'creer dossier', run: function () { if (etat.ecran !== 'explorateur') { aller('explorateur', { sansTransition: true }); } nouveauDossier(); } },
      { g: 'Actions', t: 'Nouvelle demande File-moi', d: 'recevoir des fichiers sans compte', m: 'demande depot recevoir', run: function () { aller('partage'); setTimeout(function () { var x = $('#fm-titre'); if (x) { x.scrollIntoView({ block: 'center' }); x.focus(); } }, 450); } },
      { g: 'Actions', t: sombre ? 'Thème clair (papier)' : 'Thème sombre (encre)', d: 'apparence', m: 'theme mode nuit jour couleur', run: basculerTheme },
      { g: 'Actions', t: E.vue === 'liste' ? 'Vue en planches' : 'Vue en liste', d: 'disposition du dossier', m: 'grille vignettes affichage', run: function () { E.vue = E.vue === 'liste' ? 'planches' : 'liste'; if (etat.ecran !== 'explorateur') aller('explorateur'); else transition(function () { rendreExplorateur({ focus: true }); }); } },
      { g: 'Actions', t: 'Aide des raccourcis', d: 'touche ?', m: 'clavier aide', run: ouvrirAide },
      { g: 'Actions', t: 'Se déconnecter', d: R.moi.nom, m: 'quitter sortir', run: function () { etat.connecte = false; aller('connexion'); } },
      { g: 'Aller à', t: 'I. Défile', d: 'l\'explorateur', m: 'explorateur fichiers', run: function () { aller('explorateur'); } },
      { g: 'Aller à', t: 'II. Refiler', d: 'liens et demandes', m: 'partages liens file-moi', run: function () { aller('partage'); } },
      { g: 'Aller à', t: 'III. Envoi', d: 'transferts', m: 'transfert wetransfer', run: function () { aller('transfert'); } },
      { g: 'Aller à', t: 'IV. Garde', d: 'administration', m: 'admin droits utilisateurs groupes journal', run: function () { aller('admin'); } },
      { g: 'Aller à', t: 'Corbeille', d: pluriel(E.corbeille.length, 'pièce'), m: 'supprimes', run: function () { commande('corbeille'); } },
      { g: 'Aller à', t: 'Page publique', d: 'ce que voit le destinataire', m: 'destinataire lettre', run: function () { etat.publicId = 't1'; etat.publicScelle = false; aller('public'); } }
    ];
  }
  function ouvrirPalette() {
    var dlg = $('#dlg-palette'), inp = $('#palette-entree'), ul = $('#palette-liste');
    if (dlg.open) { inp.select(); return; }
    var options = [], actif = 0;
    function lister() {
      var q = sansAccents(inp.value.trim());
      var cmds = commandes().filter(function (c) { return !q || q.split(/\s+/).every(function (m) { return sansAccents(c.t + ' ' + c.d + ' ' + c.m).indexOf(m) >= 0; }); });
      var res = q ? R.chercher(inp.value, 14) : R.recents(6).filter(function (n) { return R.trouver(n.chemin) === n; });
      options = [];
      var html = '', grp = '';
      function ajouter(g, o) { if (g !== grp) { html += '<li role="presentation" class="palette__groupe">' + g + '</li>'; grp = g; } o.id = 'pal-' + options.length; options.push(o); html += '<li role="option" id="' + o.id + '" class="palette__option" data-k="' + (options.length - 1) + '"><span class="t">' + o.t + '</span><span class="pts" aria-hidden="true"></span><span class="d">' + o.d + '</span></li>'; }
      cmds.slice(0, q ? 6 : 8).forEach(function (c) { ajouter(c.g, { t: esc(c.t), d: esc(c.d), run: c.run }); });
      res.filter(function (n) { return n.type === 'dossier'; }).slice(0, 5).forEach(function (n) { ajouter('Dossiers', { t: esc(nomAff(n)), d: esc(nomChemin(parentChemin(n.chemin)) || 'LaTour'), run: function () { if (etat.ecran !== 'explorateur') { E.chemin = n.chemin; E.recherche = ''; aller('explorateur'); } else allerDossier(n.chemin); }, partager: function () { etat.partageCible = n; etat.partageCourant = null; aller('partage'); } }); });
      res.filter(function (n) { return n.type === 'fichier'; }).slice(0, 8).forEach(function (n) { ajouter(q ? 'Fichiers' : 'Modifiés récemment', { t: esc(n.nom), d: esc(nomChemin(parentChemin(n.chemin))), run: function () { reveler(n, true); }, partager: function () { etat.partageCible = n; etat.partageCourant = null; aller('partage'); } }); });
      if (!options.length) html = '<li class="palette__vide" role="presentation">Rien à l\'index pour « ' + esc(inp.value) + ' ».</li>';
      ul.innerHTML = html;
      actif = 0; marquer();
    }
    function marquer() {
      $$('[role=option]', ul).forEach(function (li, k) { li.setAttribute('aria-selected', k === actif); });
      var a = $('#pal-' + actif); if (a) { inp.setAttribute('aria-activedescendant', a.id); a.scrollIntoView({ block: 'nearest' }); } else inp.removeAttribute('aria-activedescendant');
    }
    function choisir(k, partager) {
      var o = options[k]; if (!o) return;
      dlg.close();
      setTimeout(function () { if (partager && o.partager) o.partager(); else o.run(); }, 0);
    }
    inp.value = '';
    inp.oninput = lister;
    inp.onkeydown = function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); actif = Math.min(options.length - 1, actif + 1); marquer(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); actif = Math.max(0, actif - 1); marquer(); }
      else if (e.key === 'Enter') { e.preventDefault(); choisir(actif, e.shiftKey); }
    };
    ul.onclick = function (e) { var li = e.target.closest('[data-k]'); if (li) choisir(+li.getAttribute('data-k'), e.shiftKey); };
    ul.onmousemove = function (e) { var li = e.target.closest('[data-k]'); if (li && +li.getAttribute('data-k') !== actif) { actif = +li.getAttribute('data-k'); marquer(); } };
    $('.palette__pied').innerHTML = '<span><kbd>↑</kbd><kbd>↓</kbd> parcourir</span><span><kbd>Entrée</kbd> ouvrir</span><span><kbd>Maj</kbd>+<kbd>Entrée</kbd> partager</span><span><kbd>Échap</kbd> fermer</span>';
    lister();
    ouvrirDlg(dlg);
    inp.focus();
  }
  /* Montre un fichier dans son dossier, le choisit, et ouvre son aperçu. */
  function reveler(n, voir) {
    E.recherche = ''; E.enCorbeille = false; E.chemin = parentChemin(n.chemin);
    var c = $('#recherche'); if (c) c.value = '';
    E.items = trier(dossierCourant().enfants);
    E.sel = new Set([n]); E.ancre = n; E.focus = Math.max(0, E.items.indexOf(n));
    if (etat.ecran !== 'explorateur') aller('explorateur', { sansTransition: true });
    else rendreExplorateur({ calme: true });
    focusLigne(E.focus);
    if (voir) apercu(n);
  }

  /* --- Aide des raccourcis ------------------------------------------------- */
  function ouvrirAide() {
    var dlg = $('#dlg-aide');
    var l = [
      ['Ctrl K', 'Ouvrir l\'index (palette de commandes)'], ['/', 'Rechercher'], ['?', 'Cette aide'],
      ['↑ ↓', 'Parcourir les entrées'], ['Entrée', 'Ouvrir'], ['Espace', 'Aperçu'], ['Retour arrière', 'Dossier parent'], ['Alt ↑', 'Dossier parent'],
      ['Maj ↑ ↓', 'Étendre la sélection'], ['Ctrl clic', 'Ajouter à la sélection'], ['Ctrl A', 'Tout choisir'], ['Échap', 'Vider la sélection, fermer'],
      ['F2', 'Renommer'], ['Suppr', 'Mettre à la corbeille'], ['Maj F10', 'Menu des actions'], ['Menu', 'Menu des actions']
    ];
    dlg.innerHTML = '<div class="dlg__feuille" style="width:min(46rem,calc(100vw - 2rem))"><button type="button" class="icone dlg__fermer" aria-label="Fermer">' + ic('croix') + '</button>' +
      '<p class="kicker">Annexe</p><h2 class="dlg__titre" id="aide-titre">Raccourcis clavier</h2>' +
      '<dl class="aide-liste">' + l.map(function (x) { return '<div><dt>' + x[0].split(' ').map(function (k) { return '<kbd>' + k + '</kbd>'; }).join(' ') + '</dt><dd>' + x[1] + '</dd></div>'; }).join('') + '</dl>' +
      '<p class="discret italique" style="margin-top:1.2rem">Au survol ou au focus d\'une ligne, ses actions apparaissent à droite. Sur téléphone, un appui long ouvre le menu.</p></div>';
    $('.dlg__fermer', dlg).onclick = function () { dlg.close(); };
    ouvrirDlg(dlg);
    $('.dlg__fermer', dlg).focus();
  }

  /* =======================================================================
     II. REFILER : liens vers des pièces du serveur, et demandes File-moi
     ======================================================================= */
  function urlPartage(p) { return R.serveur.url + '/r/' + p.jeton; }
  function urlTransfert(t) { return R.serveur.url + '/t/' + t.jeton; }
  function urlDemande(d) { return R.serveur.url + '/f/' + d.jeton; }
  function etatPartage(p) {
    if (p.revoque) return ['révoqué', 'revoque'];
    if (!p.actif || (p.expire && Date.parse(p.expire) < Date.now()) || (p.maxTelechargements && p.telechargements >= p.maxTelechargements)) return ['expiré', 'expire'];
    if (p.expire && Date.parse(p.expire) - Date.now() < J) return ['expire ' + date(p.expire), 'alerte'];
    return ['en circulation', 'actif'];
  }
  function copier(texte, bouton) {
    var ok = function () {
      if (bouton) { bouton.classList.add('est-copie'); var l = bouton.querySelector('.libelle'); if (l) { var avant = l.textContent; l.textContent = 'Lien copié'; setTimeout(function () { bouton.classList.remove('est-copie'); l.textContent = avant; }, 2200); } }
      toast('Lien copié dans le presse-papiers.', { ic: 'coche', duree: 2500 });
    };
    try {
      if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(texte).then(ok, function () { repli(); }); return; }
    } catch (e) { }
    repli();
    function repli() {
      var ta = document.createElement('textarea'); ta.value = texte; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) { } ta.remove(); ok();
    }
  }
  function creerPartage(n) {
    var p = { id: 'p' + Date.now(), jeton: jeton(), cible: n.chemin, type: n.type, auteur: R.moi.id, cree: new Date().toISOString(), expire: new Date(Date.now() + 7 * J).toISOString(),
      motDePasse: false, mdp: '', maxTelechargements: null, telechargements: 0, vues: 0, actif: true, note: '', preavis: '7', nouveau: true };
    R.partages.unshift(p);
    return p;
  }
  var PRESETS_EXP = [['1', '1 jour'], ['7', '7 jours'], ['30', '30 jours'], ['0', 'Jamais'], ['date', 'Date précise']];
  var PRESETS_MAX = [['0', 'Illimité'], ['1', 'Une fois'], ['5', '5'], ['10', '10'], ['autre', 'Autre']];

  function rendrePartage() {
    var m = $('#principal');
    var cible = etat.partageCible && R.trouver(etat.partageCible.chemin) === etat.partageCible ? etat.partageCible : null;
    var p = etat.partageCourant;
    if (cible && (!p || p.cible !== cible.chemin)) { p = etat.partageCourant = creerPartage(cible); }
    if (!cible) p = null;
    var gauche, droite;
    if (cible) {
      var dateExp = p.expire ? R.fmt.dateLongue(p.expire) : null;
      var choixExp = PRESETS_EXP.map(function (x) { return '<button type="button" role="radio" aria-checked="' + (p.preavis === x[0]) + '" data-exp="' + x[0] + '">' + x[1] + '</button>'; }).join('');
      var maxVal = p.maxTelechargements == null ? '0' : ['1', '5', '10'].indexOf(String(p.maxTelechargements)) >= 0 ? String(p.maxTelechargements) : 'autre';
      var choixMax = PRESETS_MAX.map(function (x) { return '<button type="button" role="radio" aria-checked="' + (maxVal === x[0]) + '" data-max="' + x[0] + '">' + x[1] + '</button>'; }).join('');
      gauche =
        '<div class="objet"><p class="petites-cap discret">La pièce</p><p class="objet__nom">' + esc(nomAff(cible)) + '</p>' +
        '<p class="objet__meta">' + esc(cible.type === 'dossier' ? 'Dossier de ' + pluriel(cible.enfants.length, 'pièce') : NATURE[R.categorie(cible.nom)]) + ', ' + taille(cible.taille) + ', dans ' + esc(nomChemin(parentChemin(cible.chemin)) || 'LaTour') + '. Rien n\'est copié : le lien pointe vers l\'original.</p>' +
        '<div><button type="button" class="lien" id="changer-piece">Choisir une autre pièce</button></div></div>' +
        '<div class="reglages" aria-label="Réglages du lien">' +
          '<div class="reglage"><span class="reglage__nom" id="lab-exp">Expiration</span><div class="reglage__corps"><div class="choix" role="radiogroup" aria-labelledby="lab-exp">' + choixExp + '</div>' +
            '<input type="date" class="saisie" id="exp-date" aria-label="Date d\'expiration" style="max-width:14rem"' + (p.preavis === 'date' ? '' : ' hidden') + ' value="' + (p.expire ? p.expire.slice(0, 10) : '') + '">' +
            '<span class="champ__aide" id="exp-aide">' + (dateExp ? 'Le lien s\'éteindra le ' + esc(dateExp) + '.' : 'Le lien restera ouvert jusqu\'à ce que vous le révoquiez.') + '</span></div></div>' +
          '<div class="reglage"><span class="reglage__nom">Mot de passe</span><div class="reglage__corps"><button type="button" class="inter" id="mdp-inter" aria-pressed="' + p.motDePasse + '"><span class="inter__rail"></span>Demander un mot de passe</button>' +
            '<div class="ligne-champs" id="mdp-zone"' + (p.motDePasse ? '' : ' hidden') + '><input class="saisie" id="mdp-champ" type="password" aria-label="Mot de passe du lien" placeholder="Choisissez un mot de passe" autocomplete="new-password" value="' + esc(p.mdp || '') + '"><button type="button" class="lien" id="mdp-voir" aria-pressed="false">Afficher</button></div></div></div>' +
          '<div class="reglage"><span class="reglage__nom" id="lab-max">Téléchargements</span><div class="reglage__corps"><div class="choix" role="radiogroup" aria-labelledby="lab-max">' + choixMax + '</div>' +
            '<input type="number" min="1" max="999" class="saisie" id="max-champ" aria-label="Nombre maximum de téléchargements" style="max-width:8rem"' + (maxVal === 'autre' ? '' : ' hidden') + ' value="' + (p.maxTelechargements || 3) + '"></div></div>' +
          '<div class="reglage"><label class="reglage__nom" for="note-champ">Note</label><div class="reglage__corps"><input class="saisie" id="note-champ" placeholder="Pour qui, pourquoi : visible de vous seul" value="' + esc(p.note || '') + '"></div></div>' +
          '<p class="enregistre" id="enregistre" aria-live="polite">' + ic('coche') + 'Réglages enregistrés</p>' +
        '</div>';
      var url = urlPartage(p);
      droite = '<aside class="lien-genere" aria-label="Le lien"><p class="kicker">Le lien<span class="sep">·</span><span class="discret">jeton de 128 bits</span></p>' +
        '<p class="lien-genere__url" id="url-partage">' + esc(R.serveur.url + '/r/') + '<span class="jeton">' + esc(p.jeton) + '</span></p>' +
        '<div class="lien-genere__actions"><button type="button" class="bouton bouton--accent" id="copier-lien"><svg class="ic bouton__coche" aria-hidden="true"><use href="#i-coche"/></svg><span class="libelle">Copier le lien</span></button>' +
          '<button type="button" class="lien" id="regenerer">Régénérer</button><button type="button" class="lien" id="voir-public">Voir comme le destinataire</button></div>' +
        '<div class="qr-plaque"><div id="qr-partage">' + window.QR.svg(url, { marge: 2, classe: 'qr' }) + '</div><p>Pour l\'ouvrir sur un téléphone, il suffit de viser. ' + (p.motDePasse ? 'Le mot de passe sera demandé.' : 'Aucun mot de passe.') + '<br><button type="button" class="lien" id="revoquer-courant">Révoquer ce lien</button></p></div>' +
      '</aside>';
    } else {
      gauche = '<div class="objet"><p class="petites-cap discret">La pièce</p><p class="objet__nom">Que voulez-vous refiler ?</p><p class="objet__meta">Cherchez un fichier ou un dossier. Le lien sera créé aussitôt, sans copie.</p></div>' +
        '<div class="reglages"><label class="champ"><span class="champ__label">Chercher dans LaTour</span><input class="saisie" id="cherche-piece" placeholder="facture, Lumen, far breton…" autocomplete="off"></label><ul class="choix-dossiers" id="pieces-trouvees"></ul></div>';
      droite = '<aside class="lien-genere" aria-label="Le lien"><p class="kicker">Le lien</p><p class="vide__texte">Le lien apparaîtra ici, avec son QR code, dès que vous aurez choisi une pièce.</p></aside>';
    }
    m.innerHTML =
      '<p class="kicker">II. Refiler<span class="sep">·</span><span class="discret">Un lien vers une pièce déjà sur le serveur</span></p>' +
      '<h1 class="titre-page compose">' + composer('Refiler') + '</h1>' +
      '<p class="chapeau">Un lien à donner, un QR code à montrer. Vous fixez la durée, le nombre de téléchargements et, si besoin, un mot de passe.</p>' +
      '<hr class="filet" style="--d:.15s;margin-top:1.6rem">' +
      '<div class="deux-col"><section aria-label="Pièce et réglages">' + gauche + '</section>' + droite + '</div>' +
      '<section aria-labelledby="titre-registre"><div class="section-titre"><span class="num">i.</span><h2 id="titre-registre">Registre des liens</h2>' +
        '<div class="droite choix" role="radiogroup" aria-label="Filtrer les liens"><button type="button" role="radio" data-filtre-liens="tous" aria-checked="' + (etat.filtreLiens !== 'actifs') + '">Tous</button><button type="button" role="radio" data-filtre-liens="actifs" aria-checked="' + (etat.filtreLiens === 'actifs') + '">En circulation</button></div></div>' +
        '<hr class="filet filet--double" style="--d:.2s"><div id="registre-liens"></div></section>' +
      '<section aria-labelledby="titre-filemoi"><div class="section-titre"><span class="num">ii.</span><h2 id="titre-filemoi">File-moi</h2><span class="discret italique">les demandes de fichiers</span></div>' +
        '<hr class="filet filet--double" style="--d:.25s"><div id="registre-demandes"></div>' +
        '<form id="form-demande" class="reglages" style="max-width:46rem" novalidate><p class="kicker" style="margin-top:1rem">Nouvelle demande</p>' +
          '<div class="reglage"><label class="reglage__nom" for="fm-titre">Intitulé</label><div class="reglage__corps"><input class="saisie" id="fm-titre" placeholder="Vos photos de la fête" required></div></div>' +
          '<div class="reglage"><label class="reglage__nom" for="fm-dest">Ranger dans</label><div class="reglage__corps"><select class="saisie" id="fm-dest">' + dossiersEcrivables().map(function (d) { return '<option value="' + esc(d.chemin) + '">' + esc(nomChemin(d.chemin)) + '</option>'; }).join('') + '</select></div></div>' +
          '<div class="reglage"><label class="reglage__nom" for="fm-max">Taille maximale</label><div class="reglage__corps"><select class="saisie" id="fm-max" style="max-width:12rem"><option value="1">1 Go</option><option value="5" selected>5 Go</option><option value="20">20 Go</option></select></div></div>' +
          '<p class="erreur" id="fm-erreur" role="alert"></p>' +
          '<div><button type="submit" class="bouton">Créer la demande</button></div></form>' +
      '</section>';
    rendreRegistreLiens(); rendreRegistreDemandes(); brancherPartage(p, cible);
  }
  function dossiersEcrivables() {
    var l = []; (function q(n) { if (n.type !== 'dossier') return; if (n !== R.arbre && peutEcrire(n.chemin)) l.push(n); n.enfants.forEach(q); })(R.arbre); return l;
  }
  function rendreRegistreLiens() {
    var z = $('#registre-liens'); if (!z) return;
    var liste = R.partages.filter(function (p) { return etat.filtreLiens !== 'actifs' || etatPartage(p)[1] === 'actif' || etatPartage(p)[1] === 'alerte'; });
    if (!liste.length) { z.innerHTML = '<div class="vide"><p class="vide__orn" aria-hidden="true">∅</p><p class="vide__titre">Aucun lien en circulation.</p><p class="vide__texte">Survolez une pièce dans Défile et choisissez « Partager » : le lien sera prêt en un clic.</p></div>'; return; }
    z.innerHTML = '<table class="registre"><caption class="vh">Liens de partage</caption><thead><tr><th class="num-l" scope="col"><span class="vh">Numéro</span></th><th scope="col">Pièce</th><th scope="col">Créé</th><th scope="col">Expire</th><th scope="col" class="r">Téléch.</th><th scope="col">Protection</th><th scope="col">État</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
      liste.map(function (p, i) {
        var e = etatPartage(p), n = R.trouver(p.cible), nom = p.cible.split('/').pop();
        return '<tr class="' + (p.revoque ? 'revoque' : '') + (p === etat.partageCourant ? ' entre' : '') + '" data-p="' + p.id + '"><td class="num-l">' + deux(i + 1) + '</td>' +
          '<td class="cible">' + esc(nom) + '<small>' + esc(nomChemin(parentChemin(p.cible))) + (p.note ? ' · ' + esc(p.note) : '') + '</small></td>' +
          '<td class="chiffres">' + esc(date(p.cree)) + '</td><td class="chiffres">' + (p.expire ? esc(date(p.expire)) : '<span class="italique discret">jamais</span>') + '</td>' +
          '<td class="r chiffres">' + p.telechargements + (p.maxTelechargements ? ' / ' + p.maxTelechargements : '') + '</td>' +
          '<td>' + (p.motDePasse ? ic('cadenas') + ' <span class="italique">mot de passe</span>' : '<span class="discret italique">ouvert</span>') + '</td>' +
          '<td><span class="etat etat--' + e[1] + '">' + esc(e[0]) + '</span></td>' +
          '<td class="actions-l">' + (p.revoque ? '<button type="button" class="lien" data-lien-act="retablir">Rétablir</button>' :
            '<button type="button" class="lien" data-lien-act="copier">Copier</button>' + (n ? '<button type="button" class="lien" data-lien-act="regler">Régler</button>' : '') + '<button type="button" class="lien" data-lien-act="revoquer">Révoquer</button>') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function revoquer(p) {
    p.revoque = true;
    rendreRegistreLiens();
    if (p === etat.partageCourant) { etat.partageCourant = null; etat.partageCible = null; rendrePartage(); }
    toast('Lien vers <em>' + esc(p.cible.split('/').pop()) + '</em> révoqué : il ne mène plus nulle part.', { annuler: function () { p.revoque = false; if (etat.ecran === 'partage') rendrePartage(); } });
  }
  function rendreRegistreDemandes() {
    var z = $('#registre-demandes'); if (!z) return;
    z.innerHTML = '<table class="registre"><caption class="vh">Demandes de fichiers</caption><thead><tr><th class="num-l" scope="col"><span class="vh">Numéro</span></th><th scope="col">Demande</th><th scope="col">Expire</th><th scope="col" class="r">Reçus</th><th scope="col" class="r">Limite</th><th scope="col">État</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
      R.demandes.map(function (d, i) {
        return '<tr data-d="' + d.id + '" class="' + (d.actif ? '' : 'revoque') + (d.nouvelle ? ' entre' : '') + '"><td class="num-l">' + deux(i + 1) + '</td><td class="cible">' + esc(d.titre) + '<small>vers ' + esc(nomChemin(d.destination)) + '</small></td>' +
          '<td class="chiffres">' + esc(date(d.expire)) + '</td><td class="r chiffres">' + pluriel(d.recus, 'fichier') + (d.deposants ? '<br><span class="discret italique" style="font-size:.86rem">' + pluriel(d.deposants, 'personne') + '</span>' : '') + '</td><td class="r chiffres">' + taille(d.tailleMax) + '</td>' +
          '<td><span class="etat etat--' + (d.actif ? 'actif' : 'revoque') + '">' + (d.actif ? 'ouverte' : 'close') + '</span></td>' +
          '<td class="actions-l">' + (d.actif ? '<button type="button" class="lien" data-dem-act="copier">Copier le lien</button><button type="button" class="lien" data-dem-act="voir">Voir la page</button><button type="button" class="lien" data-dem-act="clore">Clore</button>' : '<button type="button" class="lien" data-dem-act="rouvrir">Rouvrir</button>') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function brancherPartage(p, cible) {
    var m = $('#principal');
    m.onclick = function (e) {
      var t = e.target;
      var fl = t.closest('[data-filtre-liens]'); if (fl) { etat.filtreLiens = fl.getAttribute('data-filtre-liens'); $$('[data-filtre-liens]').forEach(function (b) { b.setAttribute('aria-checked', b === fl); }); rendreRegistreLiens(); return; }
      var la = t.closest('[data-lien-act]');
      if (la) {
        var pp = R.partages.find(function (x) { return x.id === la.closest('[data-p]').getAttribute('data-p'); }), a = la.getAttribute('data-lien-act');
        if (a === 'copier') copier(urlPartage(pp), null);
        if (a === 'revoquer') revoquer(pp);
        if (a === 'retablir') { pp.revoque = false; rendreRegistreLiens(); toast('Lien rétabli.', { ic: 'coche' }); }
        if (a === 'regler') { etat.partageCible = R.trouver(pp.cible); etat.partageCourant = pp; pp.preavis = pp.preavis || (pp.expire ? 'date' : '0'); transition(rendrePartage); }
        return;
      }
      var da = t.closest('[data-dem-act]');
      if (da) {
        var d = R.demandes.find(function (x) { return x.id === da.closest('[data-d]').getAttribute('data-d'); }), b = da.getAttribute('data-dem-act');
        if (b === 'copier') copier(urlDemande(d), null);
        if (b === 'voir') { etat.demandeId = d.id; aller('depot'); }
        if (b === 'clore') { d.actif = false; rendreRegistreDemandes(); toast('Demande <em>' + esc(d.titre) + '</em> close.', { annuler: function () { d.actif = true; rendreRegistreDemandes(); } }); }
        if (b === 'rouvrir') { d.actif = true; rendreRegistreDemandes(); }
        return;
      }
    };
    var fd = $('#form-demande');
    fd.onsubmit = function (e) {
      e.preventDefault();
      var ti = $('#fm-titre'), err = $('#fm-erreur');
      if (!ti.value.trim()) { err.textContent = 'Donnez un intitulé : c\'est ce que verront les déposants.'; ti.setAttribute('aria-invalid', 'true'); ti.focus(); return; }
      ti.removeAttribute('aria-invalid'); err.textContent = '';
      var d = { id: 'r' + Date.now(), jeton: jeton(), titre: ti.value.trim(), destination: $('#fm-dest').value, auteur: R.moi.id, cree: new Date().toISOString(), expire: new Date(Date.now() + 14 * J).toISOString(), tailleMax: +$('#fm-max').value * Go, recus: 0, deposants: 0, actif: true, nouvelle: true };
      R.demandes.unshift(d); ti.value = '';
      rendreRegistreDemandes(); d.nouvelle = false;
      copier(urlDemande(d), null);
      toast('Demande <em>' + esc(d.titre) + '</em> créée, lien copié.', { ic: 'coche' });
    };
    if (!cible) {
      var ch = $('#cherche-piece'), ul = $('#pieces-trouvees');
      var lister = function () {
        var r = ch.value.trim() ? R.chercher(ch.value, 12) : R.recents(6);
        ul.innerHTML = r.map(function (n) { return '<li><button type="button" data-piece="' + esc(n.chemin) + '"><span>' + esc(nomAff(n)) + '</span><span class="italique discret" style="margin-left:auto;font-size:.88rem">' + esc(nomChemin(parentChemin(n.chemin))) + '</span></button></li>'; }).join('') || '<li class="palette__vide">Rien à l\'index.</li>';
      };
      ch.oninput = lister; lister();
      ul.onclick = function (e) { var b = e.target.closest('[data-piece]'); if (b) { etat.partageCible = R.trouver(b.getAttribute('data-piece')); etat.partageCourant = null; transition(rendrePartage); } };
      return;
    }
    function enregistre() { var x = $('#enregistre'); x.classList.remove('vu'); void x.offsetWidth; x.classList.add('vu'); clearTimeout(enregistre.t); enregistre.t = setTimeout(function () { x.classList.remove('vu'); }, 1800); rendreRegistreLiens(); }
    function majQR() { $('#qr-partage').innerHTML = window.QR.svg(urlPartage(p), { marge: 2, classe: 'qr' }); }
    $('#copier-lien').onclick = function () { copier(urlPartage(p), this); };
    $('#regenerer').onclick = function () {
      var ancien = p.jeton; p.jeton = jeton();
      $('#url-partage').innerHTML = esc(R.serveur.url + '/r/') + '<span class="jeton">' + esc(p.jeton) + '</span>'; majQR();
      toast('Nouveau jeton : l\'ancien lien ne fonctionne plus.', { annuler: function () { p.jeton = ancien; if (etat.ecran === 'partage') rendrePartage(); } });
    };
    $('#voir-public').onclick = function () { etat.publicPartage = p; etat.publicId = null; etat.publicScelle = p.motDePasse; aller('public'); };
    $('#revoquer-courant').onclick = function () { revoquer(p); };
    $('#changer-piece').onclick = function () { etat.partageCible = null; etat.partageCourant = null; transition(rendrePartage); };
    $$('[data-exp]').forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute('data-exp'); p.preavis = v;
        $$('[data-exp]').forEach(function (x) { x.setAttribute('aria-checked', x === b); });
        var dc = $('#exp-date'); dc.hidden = v !== 'date';
        if (v === 'date') { dc.focus(); if (!dc.value) dc.value = new Date(Date.now() + 14 * J).toISOString().slice(0, 10); p.expire = new Date(dc.value + 'T23:59:00').toISOString(); }
        else p.expire = v === '0' ? null : new Date(Date.now() + (+v) * J).toISOString();
        $('#exp-aide').textContent = p.expire ? 'Le lien s\'éteindra le ' + R.fmt.dateLongue(p.expire) + '.' : 'Le lien restera ouvert jusqu\'à ce que vous le révoquiez.';
        enregistre();
      };
    });
    $('#exp-date').onchange = function () { if (this.value) { p.expire = new Date(this.value + 'T23:59:00').toISOString(); $('#exp-aide').textContent = 'Le lien s\'éteindra le ' + R.fmt.dateLongue(p.expire) + '.'; enregistre(); } };
    $('#mdp-inter').onclick = function () {
      p.motDePasse = !p.motDePasse; this.setAttribute('aria-pressed', p.motDePasse); $('#mdp-zone').hidden = !p.motDePasse;
      if (p.motDePasse) $('#mdp-champ').focus(); enregistre();
    };
    $('#mdp-champ').oninput = function () { p.mdp = this.value; enregistre(); };
    $('#mdp-voir').onclick = function () { var c = $('#mdp-champ'), v = c.type === 'password'; c.type = v ? 'text' : 'password'; this.setAttribute('aria-pressed', v); this.textContent = v ? 'Masquer' : 'Afficher'; };
    $$('[data-max]').forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute('data-max');
        $$('[data-max]').forEach(function (x) { x.setAttribute('aria-checked', x === b); });
        $('#max-champ').hidden = v !== 'autre';
        p.maxTelechargements = v === '0' ? null : v === 'autre' ? (+$('#max-champ').value || 3) : +v;
        if (v === 'autre') $('#max-champ').focus();
        enregistre();
      };
    });
    $('#max-champ').oninput = function () { p.maxTelechargements = Math.max(1, +this.value || 1); enregistre(); };
    $('#note-champ').oninput = function () { p.note = this.value; enregistre(); };
    // Groupes radio : flèches gauche/droite.
    $$('.choix[role=radiogroup]').forEach(function (g) {
      g.onkeydown = function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        var bs = $$('[role=radio]', g), k = bs.indexOf(document.activeElement); if (k < 0) return;
        e.preventDefault(); var n = bs[(k + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length]; n.focus(); n.click();
      };
    });
  }

  /* =======================================================================
     III. ENVOI : transfert façon WeTransfer
     ======================================================================= */
  var T = { fichiers: [], phase: 'choix', destinataires: [] };
  function preparerEnvoi(nodes) {
    T = { fichiers: [], phase: 'choix', destinataires: [] };
    nodes.forEach(function (n) { T.fichiers.push({ nom: n.type === 'dossier' ? n.nom + '.zip' : n.nom, taille: n.taille || 0, envoye: 0, deja: true }); });
  }
  function ajouterEnvoi(files) {
    if (T.phase !== 'choix') T = { fichiers: [], phase: 'choix', destinataires: [] };
    files.forEach(function (f) { T.fichiers.push({ nom: f.name, taille: f.size, envoye: 0 }); });
    if (etat.ecran === 'transfert') rendreTransfert();
    toast(pluriel(files.length, 'fichier') + ' ' + accord(files.length, 'ajouté') + ' à l\'envoi.', { ic: 'coche', duree: 2500 });
  }
  function totalEnvoi() { return T.fichiers.reduce(function (s, f) { return s + f.taille; }, 0); }
  function morceaux(f) { return Math.max(1, Math.min(400, Math.ceil(f.taille / (8 * Mo)))); }

  function rendreTransfert() {
    var m = $('#principal');
    var gauche = '';
    if (T.phase === 'choix') {
      if (!T.fichiers.length) {
        gauche = '<div class="envoi-zone" id="envoi-zone"><p class="envoi-zone__titre">Déposez vos pièces ici.</p>' +
          '<p class="envoi-zone__texte">Glissez des fichiers n\'importe où dans la fenêtre, ou choisissez-les. Jusqu\'à 50 Go, reprise automatique si la connexion flanche.</p>' +
          '<div class="envoi-zone__actions"><button type="button" class="bouton" id="ajouter-fichiers">' + ic('fleche-bas') + 'Ajouter des fichiers</button><button type="button" class="lien" id="exemples">Essayer avec des fichiers d\'exemple</button></div></div>';
      } else {
        gauche = '<p class="kicker">Pièces jointes</p>' + listePieces() +
          '<div class="compteur__actions" style="padding-top:1.4rem"><button type="button" class="bouton bouton--accent" id="lancer">Envoyer ' + pluriel(T.fichiers.length, 'fichier') + ', ' + taille(totalEnvoi()) + ' ' + ic('fleche-droite') + '</button>' +
          '<button type="button" class="lien" id="ajouter-fichiers">Ajouter d\'autres fichiers</button><button type="button" class="lien" id="tout-retirer">Tout retirer</button></div>';
      }
    } else if (T.phase === 'envoi' || T.phase === 'pause' || T.phase === 'coupure') {
      gauche = '<div class="compteur" aria-live="off"><p class="compteur__pct"><span id="t-pct">0</span><small>%</small></p>' +
        '<div class="compteur__infos"><span><strong id="t-envoye">0 o</strong> sur ' + taille(totalEnvoi()) + '</span><span><strong id="t-debit">…</strong> · <span id="t-reste">calcul du temps restant</span></span><span id="t-statut" class="statut-coupure" role="status"></span></div>' +
        '<div class="compteur__barre" role="progressbar" aria-label="Progression globale" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="t-barre"><i></i></div></div>' +
        '<div class="compteur__actions"><button type="button" class="bouton-fil" id="pause">' + ic(T.phase === 'pause' ? 'lecture' : 'pause') + (T.phase === 'pause' ? 'Reprendre' : 'Mettre en pause') + '</button>' +
        '<button type="button" class="lien" id="coupure"' + (T.phase === 'coupure' ? ' disabled' : '') + '>Simuler une coupure réseau</button><button type="button" class="lien" id="annuler-envoi">Annuler l\'envoi</button></div>' +
        listePieces();
    } else if (T.phase === 'fini') {
      var url = urlTransfert(T);
      gauche = '<p class="kicker">C\'est arrivé</p><p class="objet__nom" style="margin:.3rem 0 1rem">Le lien est prêt.</p>' +
        '<div class="lien-genere" style="position:static"><p class="lien-genere__url">' + esc(R.serveur.url + '/t/') + '<span class="jeton">' + esc(T.jeton) + '</span></p>' +
        '<div class="lien-genere__actions"><button type="button" class="bouton-fil" id="copier-t"><svg class="ic bouton__coche" aria-hidden="true"><use href="#i-coche"/></svg><span class="libelle">Copier le lien</span></button><button type="button" class="lien" id="voir-t">Voir comme le destinataire</button></div>' +
        '<div class="qr-plaque"><div>' + window.QR.svg(url, { marge: 2, classe: 'qr' }) + '</div><p>' + pluriel(T.fichiers.length, 'fichier') + ', ' + taille(totalEnvoi()) + '. Expire dans 7 jours.</p></div></div>' +
        '<form id="form-t" class="reglages" novalidate>' +
          '<div class="champ"><label class="champ__label" for="t-titre">Intitulé</label><input class="saisie" id="t-titre" value="' + esc(T.titre || '') + '"></div>' +
          '<div class="champ"><label class="champ__label" for="t-dest">Destinataires</label><div class="puces" id="puces">' + T.destinataires.map(puce).join('') + '<input id="t-dest" type="email" placeholder="adresse@exemple.fr, puis Entrée" autocomplete="off"></div><span class="champ__aide">Séparez les adresses par une virgule ou Entrée. Laissez vide pour simplement copier le lien.</span></div>' +
          '<div class="champ"><label class="champ__label" for="t-msg">Message</label><textarea class="saisie" id="t-msg" placeholder="Quelques mots pour accompagner l\'envoi">' + esc(T.message || '') + '</textarea></div>' +
          '<p class="erreur" id="t-erreur" role="alert"></p>' +
          '<div class="compteur__actions"><button type="submit" class="bouton bouton--accent">' + ic('fleche-droite') + 'Envoyer le lien</button><button type="button" class="lien" id="nouvel-envoi">Nouvel envoi</button></div></form>';
    } else if (T.phase === 'expedie') {
      gauche = '<div class="vide" style="padding-top:1.5rem"><p class="vide__orn" aria-hidden="true">✓</p><p class="vide__titre">Parti.</p><p class="vide__texte">' +
        (T.destinataires.length ? 'Un e-mail est en route vers ' + esc(T.destinataires.join(', ')) + '. ' : 'Le lien est dans votre presse-papiers. ') + 'Vous serez prévenu au premier téléchargement.</p>' +
        '<div class="vide__actions"><button type="button" class="bouton" id="nouvel-envoi">Préparer un nouvel envoi</button><button type="button" class="lien" id="voir-t">Voir la page du destinataire</button></div></div>';
    }
    var droite = '<aside aria-labelledby="titre-envois"><div class="section-titre" style="margin-top:0"><span class="num">i.</span><h2 id="titre-envois" style="font-size:1.8rem">Envois précédents</h2></div><hr class="filet filet--double">' +
      '<ol class="pieces">' + R.transferts.map(function (t, i) {
        var exp = Date.parse(t.expire) < Date.now();
        var tot = t.fichiers.reduce(function (s, f) { return s + f.taille; }, 0);
        return '<li class="piece" style="--i:' + i + ';grid-template-columns:2rem minmax(0,1fr) auto"><span class="piece__num">' + deux(i + 1) + '</span><span><button type="button" class="lien" style="font-style:normal;color:var(--encre);padding:0;white-space:normal;text-align:left" data-voir-t="' + t.id + '">' + esc(t.titre) + '</button>' +
          '<span class="piece__etat">' + pluriel(t.fichiers.length, 'fichier') + ' · ' + (t.destinataires.length ? pluriel(t.destinataires.length, 'destinataire') : 'lien seul') + ' · ' + pluriel(t.telechargements, 'téléchargement') + (t.motDePasse ? ' · protégé' : '') + '</span></span>' +
          '<span class="piece__taille">' + taille(tot) + '<span class="piece__etat' + (exp ? '' : '') + '">' + (exp ? 'expiré' : 'expire ' + esc(date(t.expire))) + '</span></span></li>';
      }).join('') + '</ol></aside>';
    m.innerHTML = '<p class="kicker">III. Envoi<span class="sep">·</span><span class="discret">Des fichiers qui ne sont pas encore sur le serveur</span></p>' +
      '<h1 class="titre-page compose">' + composer('Envoyer') + '</h1>' +
      '<p class="chapeau">Les fichiers sont déposés sur LaTour, puis un lien est créé pour vos destinataires. Comme une lettre recommandée, sans la file d\'attente.</p>' +
      '<hr class="filet" style="--d:.15s;margin:1.6rem 0 2rem">' +
      '<div class="deux-col"><section aria-label="Envoi en cours">' + gauche + '</section>' + droite + '</div>';
    brancherTransfert();
    if (T.phase === 'envoi' || T.phase === 'pause' || T.phase === 'coupure') majProgres();
  }
  function puce(a) { return '<span class="puce">' + esc(a) + '<button type="button" data-retirer-puce="' + esc(a) + '" aria-label="Retirer ' + esc(a) + '">' + ic('croix') + '</button></span>'; }
  function listePieces() {
    return '<ol class="pieces" aria-label="Fichiers">' + T.fichiers.map(function (f, i) {
      var p = f.taille ? f.envoye / f.taille : 1;
      return '<li class="piece' + (p >= 1 && T.phase !== 'choix' ? ' fini' : '') + '" data-f="' + i + '" style="--i:' + Math.min(i, 10) + ';--p:' + p.toFixed(4) + '"><span class="piece__num">' + deux(i + 1) + '</span>' +
        '<span style="min-width:0"><span class="piece__nom" style="display:block">' + esc(f.nom) + '</span><span class="piece__etat">' + (f.deja ? 'déjà sur LaTour : aucun transfert nécessaire' : T.phase === 'choix' ? morceaux(f) + ' ' + accord(morceaux(f), 'morceau').replace('morceaus', 'morceaux') + ' de 8 Mo' : '') + '</span></span>' +
        '<span class="piece__taille">' + taille(f.taille) + '</span><span class="piece__pct">' + (T.phase === 'choix' ? '' : Math.floor(p * 100) + ' %') + '</span>' +
        (T.phase === 'choix' ? '<button type="button" class="icone" data-retirer="' + i + '" aria-label="Retirer ' + esc(f.nom) + '">' + ic('croix') + '</button>' : '<span></span>') +
        '<span class="piece__barre" aria-hidden="true"><i></i></span></li>';
    }).join('') + '</ol>';
  }
  function brancherTransfert() {
    var m = $('#principal');
    var on = function (id, fn) { var el = $('#' + id); if (el) el.onclick = fn; };
    on('ajouter-fichiers', function () { choisirFichiers(ajouterEnvoi); });
    on('exemples', function () { R.transferts[0].fichiers.forEach(function (f) { T.fichiers.push({ nom: f.nom, taille: f.taille, envoye: 0 }); }); rendreTransfert(); });
    on('tout-retirer', function () { var avant = T.fichiers; T.fichiers = []; rendreTransfert(); toast('Pièces retirées de l\'envoi.', { annuler: function () { T.fichiers = avant; rendreTransfert(); } }); });
    on('lancer', demarrerEnvoi);
    on('pause', function () { if (T.phase === 'pause') { T.phase = 'envoi'; boucleEnvoi(); } else if (T.phase === 'envoi') { T.phase = 'pause'; } majBoutonPause(); majProgres(); });
    on('coupure', simulerCoupure);
    on('annuler-envoi', function () { T.phase = 'choix'; T.fichiers.forEach(function (f) { f.envoye = 0; }); rendreTransfert(); toast('Envoi interrompu. Les pièces restent prêtes.'); });
    on('nouvel-envoi', function () { T = { fichiers: [], phase: 'choix', destinataires: [] }; transition(rendreTransfert); });
    on('copier-t', function () { copier(urlTransfert(T), this); });
    on('voir-t', function () { etat.publicId = T.id || 't1'; etat.publicScelle = false; aller('public'); });
    m.onclick = function (e) {
      var r = e.target.closest('[data-retirer]'); if (r) { T.fichiers.splice(+r.getAttribute('data-retirer'), 1); rendreTransfert(); return; }
      var v = e.target.closest('[data-voir-t]'); if (v) { var t = R.transferts.find(function (x) { return x.id === v.getAttribute('data-voir-t'); }); etat.publicId = t.id; etat.publicScelle = t.motDePasse; aller('public'); return; }
      var pc = e.target.closest('[data-retirer-puce]'); if (pc) { var a = pc.getAttribute('data-retirer-puce'); T.destinataires = T.destinataires.filter(function (x) { return x !== a; }); pc.parentNode.remove(); $('#t-dest').focus(); }
    };
    var dest = $('#t-dest');
    if (dest) {
      var valider = function () {
        var v = dest.value.split(/[,;\s]+/).filter(Boolean);
        v.forEach(function (a) { if (T.destinataires.indexOf(a) < 0) { T.destinataires.push(a); dest.insertAdjacentHTML('beforebegin', puce(a)); } });
        dest.value = '';
      };
      dest.onkeydown = function (e) {
        if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); valider(); }
        if (e.key === 'Backspace' && !dest.value && T.destinataires.length) { T.destinataires.pop(); var ps = $$('.puce', $('#puces')); ps[ps.length - 1].remove(); }
      };
      dest.onblur = valider;
      $('#form-t').onsubmit = function (e) {
        e.preventDefault(); valider();
        var err = $('#t-erreur'), faux = T.destinataires.filter(function (a) { return !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a); });
        if (faux.length) { err.textContent = 'Adresse à vérifier : ' + faux.join(', ') + '.'; dest.focus(); return; }
        T.titre = $('#t-titre').value.trim() || T.fichiers[0].nom; T.message = $('#t-msg').value.trim();
        if (!T.destinataires.length) copier(urlTransfert(T), null);
        R.transferts.unshift({ id: T.id, jeton: T.jeton, titre: T.titre, message: T.message, auteur: R.moi.id, destinataires: T.destinataires.slice(), cree: new Date().toISOString(), expire: new Date(Date.now() + 7 * J).toISOString(), motDePasse: false, maxTelechargements: null, telechargements: 0, fichiers: T.fichiers.map(function (f) { return { nom: f.nom, taille: f.taille }; }) });
        T.phase = 'expedie'; transition(rendreTransfert);
        toast(T.destinataires.length ? 'Lien envoyé à ' + pluriel(T.destinataires.length, 'destinataire') + '.' : 'Envoi enregistré.', { ic: 'coche' });
      };
    }
  }
  function majBoutonPause() { var b = $('#pause'); if (b) b.innerHTML = ic(T.phase === 'pause' ? 'lecture' : 'pause') + (T.phase === 'pause' ? 'Reprendre' : 'Mettre en pause'); }
  function demarrerEnvoi() {
    if (!T.fichiers.length) return;
    T.phase = 'envoi'; T.base = Math.max(2 * Mo, totalEnvoi() / 11); T.debitLisse = T.base; T.dernier = null;
    T.fichiers.forEach(function (f) { f.envoye = f.deja ? f.taille : 0; });
    transition(rendreTransfert);
    boucleEnvoi();
  }
  function boucleEnvoi() {
    cancelAnimationFrame(T.raf); T.dernier = null;
    T.raf = requestAnimationFrame(function pas(ts) {
      if (T.phase !== 'envoi') return;
      var dt = T.dernier == null ? 0 : Math.min(.1, (ts - T.dernier) / 1000); T.dernier = ts;
      var debit = T.base * (.78 + .44 * (.5 + .5 * Math.sin(ts / 700) * Math.cos(ts / 1900)));
      T.debitLisse = T.debitLisse * .92 + debit * .08;
      var octets = debit * dt;
      for (var i = 0; i < T.fichiers.length && octets > 0; i++) {
        var f = T.fichiers[i]; if (f.envoye >= f.taille) continue;
        var pris = Math.min(octets, f.taille - f.envoye); f.envoye += pris; octets -= pris;
        if (f.repris && f.envoye > f.repris) f.repris = 0;
      }
      majProgres();
      if (T.fichiers.every(function (f) { return f.envoye >= f.taille; })) { terminerEnvoi(); return; }
      T.raf = requestAnimationFrame(pas);
    });
  }
  function majProgres() {
    var tot = totalEnvoi() || 1, env = T.fichiers.reduce(function (s, f) { return s + f.envoye; }, 0), p = env / tot;
    var pct = $('#t-pct'); if (!pct) return;
    pct.textContent = Math.floor(p * 100);
    $('#t-envoye').textContent = taille(env);
    var reste = (tot - env) / (T.debitLisse || 1);
    $('#t-debit').textContent = T.phase === 'envoi' ? taille(T.debitLisse) + '/s' : T.phase === 'pause' ? 'en pause' : 'connexion perdue';
    $('#t-reste').textContent = T.phase === 'envoi' ? (reste < 60 ? 'encore ' + Math.max(1, Math.ceil(reste)) + ' s' : 'encore ' + Math.ceil(reste / 60) + ' min') : 'en attente';
    var b = $('#t-barre'); b.style.setProperty('--p', p.toFixed(4)); b.setAttribute('aria-valuenow', Math.floor(p * 100));
    T.fichiers.forEach(function (f, i) {
      var li = $('[data-f="' + i + '"]'); if (!li) return;
      var q = f.taille ? f.envoye / f.taille : 1;
      li.style.setProperty('--p', q.toFixed(4));
      li.querySelector('.piece__pct').textContent = Math.floor(q * 100) + ' %';
      li.classList.toggle('fini', q >= 1);
      var et = li.querySelector('.piece__etat');
      if (f.deja) et.textContent = 'déjà sur LaTour : aucun transfert nécessaire';
      else if (q >= 1) et.textContent = 'arrivé, empreinte vérifiée';
      else if (f.repris) { et.textContent = 'morceau ' + f.reprisNum + '/' + morceaux(f) + ' repris'; et.classList.add('alerte'); }
      else if (f.envoye > 0) { et.textContent = 'morceau ' + Math.min(morceaux(f), Math.floor(q * morceaux(f)) + 1) + '/' + morceaux(f); et.classList.remove('alerte'); }
      else et.textContent = 'en attente';
    });
  }
  function simulerCoupure() {
    if (T.phase !== 'envoi' && T.phase !== 'pause') return;
    T.phase = 'coupure';
    var f = T.fichiers.find(function (x) { return x.envoye < x.taille; });
    var s = 3, st = $('#t-statut'), c = $('#coupure'); if (c) c.disabled = true;
    majProgres();
    (function tic() {
      if (T.phase !== 'coupure') return;
      if (st) st.textContent = 'Connexion perdue. Nouvelle tentative dans ' + s + ' s…';
      if (s-- > 0) { setTimeout(tic, 1000); return; }
      if (f) {
        var tm = 8 * Mo, k = Math.floor(f.envoye / tm);
        f.envoye = Math.min(f.envoye, k * tm); f.repris = f.envoye + tm; f.reprisNum = Math.min(morceaux(f), k + 1);
        if (st) st.textContent = 'Reconnecté : morceau ' + f.reprisNum + '/' + morceaux(f) + ' repris, rien n\'est perdu.';
        annoncer('Reconnecté, morceau ' + f.reprisNum + ' sur ' + morceaux(f) + ' repris.');
      }
      T.phase = 'envoi'; if ($('#coupure')) $('#coupure').disabled = false;
      boucleEnvoi();
      setTimeout(function () { var x = $('#t-statut'); if (x && T.phase === 'envoi') x.textContent = ''; }, 4000);
    })();
  }
  function terminerEnvoi() {
    T.phase = 'fini'; T.jeton = jeton(); T.id = 't' + Date.now();
    T.titre = T.titre || (T.fichiers.length === 1 ? T.fichiers[0].nom : pluriel(T.fichiers.length, 'fichier') + ' pour vous');
    majProgres();
    setTimeout(function () { if (etat.ecran === 'transfert') transition(rendreTransfert); toast('Envoi terminé : ' + pluriel(T.fichiers.length, 'fichier') + ' ' + accord(T.fichiers.length, 'arrivé') + ' sur LaTour.', { ic: 'coche' }); }, 500);
  }

  /* =======================================================================
     Pages publiques : la lettre (téléchargement) et File-moi (dépôt)
     ======================================================================= */
  function sourcePublique() {
    if (etat.publicPartage && !etat.publicId) {
      var p = etat.publicPartage, n = R.trouver(p.cible);
      var fs = n ? (n.type === 'dossier' ? n.enfants.filter(function (x) { return x.type === 'fichier'; }) : [n]) : [];
      return { titre: n ? nomAff(n) : 'Lien', message: p.note || '', auteur: p.auteur, cree: p.cree, expire: p.expire, motDePasse: p.motDePasse, telechargements: p.telechargements, jeton: p.jeton,
        fichiers: fs.map(function (f) { return { nom: f.nom, taille: f.taille, teinte: f.teinte, ratio: f.ratio, duree: f.duree, pages: f.pages, contenu: f.contenu }; }) };
    }
    return R.transferts.find(function (t) { return t.id === etat.publicId; }) || R.transferts[0];
  }
  function noeudsPublics(t) {
    return t.fichiers.map(function (f) {
      var h = hash(f.nom), cat = R.categorie(f.nom);
      return { type: 'fichier', nom: f.nom, taille: f.taille, modifie: t.cree, teinte: f.teinte != null ? f.teinte : h % 360, ratio: f.ratio || 1.5,
        duree: f.duree || (cat === 'video' ? 60 + h % 300 : cat === 'audio' ? 120 + h % 200 : null), pages: f.pages || (cat === 'pdf' ? 2 + h % 5 : null), contenu: f.contenu };
    });
  }
  function teteLettre() {
    return '<header class="lettre-tete"><span class="marque" aria-label="Re:File">' + marque() + '</span><button type="button" class="bascule-theme" data-theme-bascule></button></header>';
  }
  function rendrePublic() {
    var t = sourcePublique();
    var u = R.utilisateur(t.auteur) || R.moi;
    var page = document.createElement('main');
    page.id = 'principal'; page.className = 'lettre-page feuille'; page.tabIndex = -1;
    $('#app').appendChild(page);
    if (etat.publicScelle) {
      page.innerHTML = teteLettre() + '<div class="sceau-ecran"><div class="sceau" id="sceau">' + '<svg aria-hidden="true"><use href="#i-sceau"/></svg><span aria-hidden="true">R:</span></div>' +
        '<p class="kicker">Lettre scellée</p><h1 class="lettre__titre" style="font-size:clamp(2rem,5vw,3rem)">' + esc(u.nom) + ' vous a refilé quelque chose.</h1>' +
        '<p class="chapeau" style="text-align:center">L\'expéditeur a protégé cet envoi. Saisissez le mot de passe qu\'il vous a communiqué.</p>' +
        '<form class="sceau-form" id="form-sceau" novalidate><label class="champ"><span class="champ__label">Mot de passe</span><input class="saisie" id="sceau-mdp" type="password" autocomplete="off"></label><button class="bouton" type="submit">Ouvrir</button></form>' +
        '<p class="erreur" id="sceau-err" role="alert"></p></div>';
      majBoutonsTheme();
      $('#form-sceau').onsubmit = function (e) {
        e.preventDefault();
        var v = $('#sceau-mdp').value, err = $('#sceau-err');
        if (!v || v === 'faux') { err.textContent = v ? 'Ce n\'est pas le bon mot de passe.' : 'Saisissez le mot de passe.'; secouer($('#form-sceau')); $('#sceau-mdp').focus(); return; }
        $('#sceau').classList.add('brise');
        setTimeout(function () { etat.publicScelle = false; $('#app').innerHTML = ''; rendrePublic(); }, reduit.matches ? 0 : 450);
      };
      setTimeout(function () { var i = $('#sceau-mdp'); if (i && !params.get('ecran')) i.focus(); }, 50);
      return;
    }
    var noeuds = noeudsPublics(t), total = noeuds.reduce(function (s, n) { return s + n.taille; }, 0);
    var prenom = u.nom.split(' ')[0];
    var msg = t.message || 'Voici les fichiers promis. Bonne réception !';
    var expire = t.expire ? (Date.parse(t.expire) < Date.now() ? 'Ce lien a expiré le ' : 'Ce lien expire le ') + R.fmt.dateLongue(t.expire) : 'Ce lien n\'expire pas';
    page.innerHTML = teteLettre() +
      '<article class="lettre" aria-labelledby="lettre-titre">' +
        '<div class="lettre__kicker"><p class="kicker">Lettre de transfert<span class="sep">·</span><span class="discret">' + esc(R.fmt.dateLongue(t.cree)) + '</span></p></div>' +
        '<h1 class="lettre__titre compose" id="lettre-titre">' + composer(u.nom) + '<br><em>vous a refilé ' + (noeuds.length === 1 ? 'un fichier' : noeuds.length + ' fichiers') + '</em></h1>' +
        '<div class="lettre__orn" aria-hidden="true"><hr class="filet" style="--d:.3s"><span class="losange"></span><hr class="filet" style="--d:.3s;transform-origin:right"></div>' +
        '<p class="lettre__message fondu" style="animation-delay:.35s">' + esc(msg) + '</p>' +
        '<p class="lettre__signature fondu" style="animation-delay:.45s"><strong>' + esc(prenom) + '</strong>, le ' + esc(new Date(t.cree).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })) + '</p>' +
        '<div class="lettre__cta"><button type="button" class="bouton bouton--grand" id="tout-dl"><span class="bouton__progres" id="dl-progres"></span><svg class="ic bouton__coche" aria-hidden="true"><use href="#i-coche"/></svg><span class="libelle">' + (noeuds.length > 1 ? 'Tout télécharger' : 'Télécharger') + ' · ' + taille(total) + '</span></button>' +
          '<p class="discret">' + esc(expire) + '. ' + (noeuds.length > 1 ? 'Une archive zip, ou fichier par fichier ci-dessous.' : '') + '</p><p class="vh" id="dl-etat" aria-live="polite"></p></div>' +
        '<section class="colophon" aria-labelledby="colophon-titre"><h2 class="colophon__titre" id="colophon-titre">Colophon</h2><ol>' +
          noeuds.map(function (n, i) {
            return '<li style="--i:' + Math.min(i, 8) + '"><span class="num">' + ROMAINS[i % 10] + '.</span><span class="ent"><span class="n">' + esc(n.nom) + '</span><span class="pts" aria-hidden="true"></span><span class="t">' + taille(n.taille) + '</span></span>' +
              '<span class="acts"><button type="button" class="lien" data-pub="apercu" data-k="' + i + '">Aperçu<span class="vh"> de ' + esc(n.nom) + '</span></button><button type="button" class="lien" data-pub="dl" data-k="' + i + '">Télécharger<span class="vh"> ' + esc(n.nom) + '</span></button></span></li>';
          }).join('') +
          '<li class="total"><span></span><span class="ent"><span class="n">Total, ' + pluriel(noeuds.length, 'pièce') + '</span><span class="pts" aria-hidden="true"></span><span class="t">' + taille(total) + '</span></span></li>' +
        '</ol></section>' +
        '<footer class="lettre__fin"><span>Envoyé depuis le serveur ' + esc(R.serveur.nom) + ' avec Re:File. Aucun compte n\'est nécessaire.</span><span>' + pluriel(t.telechargements || 0, 'téléchargement') + ' jusqu\'ici. <button type="button" class="lien" data-pub="abus">Signaler un abus</button></span></footer>' +
      '</article>';
    majBoutonsTheme();
    page.onclick = function (e) {
      var b = e.target.closest('[data-pub]'); if (!b) return;
      var a = b.getAttribute('data-pub'), n = noeuds[+b.getAttribute('data-k')];
      if (a === 'apercu') apercu(n, noeuds, { public: true });
      if (a === 'dl') toast('Téléchargement de <em>' + esc(n.nom) + '</em> lancé.', { ic: 'fleche-bas' });
      if (a === 'abus') toast('Merci. Le propriétaire du serveur sera averti.');
    };
    $('#tout-dl').onclick = function () {
      var btn = this, pr = $('#dl-progres'), lib = btn.querySelector('.libelle');
      if (btn.classList.contains('en-cours')) return;
      btn.classList.add('en-cours'); btn.classList.remove('est-fait');
      var debut = performance.now(), duree = reduit.matches ? 300 : 2600;
      (function pas(ts) {
        var p = Math.min(1, (ts - debut) / duree);
        pr.style.transform = 'scaleX(' + p.toFixed(3) + ')';
        lib.textContent = p < 1 ? 'Préparation… ' + Math.floor(p * 100) + ' %' : 'Téléchargé · ' + taille(total);
        if (p < 1) requestAnimationFrame(pas);
        else { btn.classList.remove('en-cours'); btn.classList.add('est-fait'); $('#dl-etat').textContent = 'Téléchargement terminé.'; }
      })(debut);
    };
  }

  var D = { fichiers: [], phase: 'choix' };
  function ajouterDepot(files) {
    if (D.phase !== 'choix') D = { fichiers: [], phase: 'choix' };
    files.forEach(function (f) { D.fichiers.push({ nom: f.name, taille: f.size, envoye: 0 }); });
    majDepot();
  }
  function rendreDepot() {
    var d = R.demandes.find(function (x) { return x.id === etat.demandeId; }) || R.demandes[1];
    etat.demandeId = d.id;
    var u = R.utilisateur(d.auteur) || R.moi, prenom = u.nom.split(' ')[0];
    var page = document.createElement('main');
    page.id = 'principal'; page.className = 'lettre-page feuille'; page.tabIndex = -1;
    $('#app').appendChild(page);
    var titre = '« ' + d.titre + ' »';
    page.innerHTML = teteLettre() +
      '<article class="lettre" aria-labelledby="depot-titre">' +
        '<div class="lettre__kicker"><p class="kicker">File-moi<span class="sep">·</span><span class="discret">Une demande de fichiers</span></p></div>' +
        '<h1 class="lettre__titre compose" id="depot-titre">' + composer(u.nom + ' vous demande') + '<br><em>' + esc(titre) + '</em></h1>' +
        '<div class="lettre__orn" aria-hidden="true"><hr class="filet" style="--d:.3s"><span class="losange"></span><hr class="filet" style="--d:.3s;transform-origin:right"></div>' +
        '<p class="lettre__message fondu" style="animation-delay:.35s">Vos fichiers seront rangés dans « ' + esc(nomChemin(d.destination)) + ' », et ' + esc(prenom) + ' sera prévenu. Jusqu\'à ' + taille(d.tailleMax) + ', avant le ' + esc(R.fmt.dateLongue(d.expire)) + '.</p>' +
        '<p class="lettre__signature">Aucun compte n\'est nécessaire.</p>' +
        '<div id="depot-corps"></div>' +
      '</article>';
    majBoutonsTheme();
    if (!d.actif) { $('#depot-corps').innerHTML = '<div class="vide" style="justify-items:center;text-align:center;margin:0 auto"><p class="vide__titre">Cette demande est close.</p><p class="vide__texte">Contactez ' + esc(prenom) + ' pour qu\'il la rouvre.</p></div>'; return; }
    majDepot();
  }
  function majDepot() {
    var z = $('#depot-corps'); if (!z) return;
    var d = R.demandes.find(function (x) { return x.id === etat.demandeId; }) || R.demandes[1];
    var u = R.utilisateur(d.auteur) || R.moi, prenom = u.nom.split(' ')[0];
    var tot = D.fichiers.reduce(function (s, f) { return s + f.taille; }, 0);
    if (D.phase === 'merci') {
      z.innerHTML = '<div class="lettre__cta"><div class="sceau" style="width:5.5rem;height:5.5rem"><svg aria-hidden="true"><use href="#i-sceau"/></svg><span aria-hidden="true" style="font-size:1.7rem">✓</span></div>' +
        '<p class="lettre__titre" style="font-size:2.4rem">Merci, ' + esc(D.nom) + '.</p><p class="discret">' + pluriel(D.fichiers.length, 'fichier') + ' bien ' + accord(D.fichiers.length, 'arrivé') + ' (' + taille(tot) + '). ' + esc(prenom) + ' a été prévenu.</p>' +
        '<button type="button" class="lien" id="depot-encore">Déposer d\'autres fichiers</button></div>';
      $('#depot-encore').onclick = function () { D = { fichiers: [], phase: 'choix', nom: D.nom }; majDepot(); };
      return;
    }
    var envoi = D.phase === 'envoi';
    z.innerHTML = '<form class="depot-form" id="form-depot" novalidate>' +
      '<div class="champ"><label class="champ__label" for="dp-nom">Votre nom</label><input class="saisie" id="dp-nom" autocomplete="name" value="' + esc(D.nom || '') + '" placeholder="Marie Lefèvre"' + (envoi ? ' disabled' : '') + '></div>' +
      '<div class="champ"><label class="champ__label" for="dp-msg">Un mot pour ' + esc(prenom) + ' <span class="italique">(facultatif)</span></label><textarea class="saisie" id="dp-msg"' + (envoi ? ' disabled' : '') + '>' + esc(D.msg || '') + '</textarea></div>' +
      (D.fichiers.length ? '<ol class="pieces" aria-label="Fichiers à déposer">' + D.fichiers.map(function (f, i) {
        var p = f.taille ? f.envoye / f.taille : 0;
        return '<li class="piece" data-df="' + i + '" style="--i:' + Math.min(i, 8) + ';--p:' + p.toFixed(3) + ';grid-template-columns:2rem minmax(0,1fr) 6rem 2.5rem"><span class="piece__num">' + deux(i + 1) + '</span><span class="piece__nom">' + esc(f.nom) + '</span><span class="piece__taille">' + taille(f.taille) + '</span>' +
          (envoi ? '<span class="piece__pct">' + Math.floor(p * 100) + ' %</span>' : '<button type="button" class="icone" data-dretirer="' + i + '" aria-label="Retirer ' + esc(f.nom) + '">' + ic('croix') + '</button>') + '<span class="piece__barre" aria-hidden="true" style="left:2.8rem"><i></i></span></li>';
      }).join('') + '</ol>' : '') +
      (envoi ? '' : '<div class="envoi-zone" style="min-height:12rem"><p class="envoi-zone__titre" style="font-size:2rem">Glissez vos fichiers ici.</p><p class="envoi-zone__texte">ou</p><div class="envoi-zone__actions"><button type="button" class="bouton-fil" id="dp-ajout">' + ic('fleche-bas') + 'Choisir des fichiers</button></div></div>') +
      '<p class="erreur" id="dp-err" role="alert"></p>' +
      '<div class="lettre__cta" style="margin-top:.5rem"><button type="submit" class="bouton bouton--grand"' + (envoi ? ' disabled' : '') + '>' + (envoi ? 'Dépôt en cours…' : D.fichiers.length ? 'Déposer ' + pluriel(D.fichiers.length, 'fichier') + ' · ' + taille(tot) : 'Déposer pour ' + esc(prenom)) + '</button></div></form>';
    var on = function (id, fn) { var el = $('#' + id); if (el) el.onclick = fn; };
    on('dp-ajout', function () { D.nom = $('#dp-nom').value; D.msg = $('#dp-msg').value; choisirFichiers(ajouterDepot); });
    z.onclick = function (e) { var r = e.target.closest('[data-dretirer]'); if (r) { D.nom = $('#dp-nom').value; D.fichiers.splice(+r.getAttribute('data-dretirer'), 1); majDepot(); } };
    $('#form-depot').onsubmit = function (e) {
      e.preventDefault();
      var nom = $('#dp-nom'), err = $('#dp-err');
      D.nom = nom.value.trim(); D.msg = $('#dp-msg').value;
      if (!D.nom) { err.textContent = 'Indiquez votre nom, pour que ' + prenom + ' sache de qui viennent les fichiers.'; nom.setAttribute('aria-invalid', 'true'); nom.focus(); return; }
      if (!D.fichiers.length) { err.textContent = 'Ajoutez au moins un fichier.'; return; }
      if (tot > d.tailleMax) { err.textContent = 'C\'est trop lourd : ' + taille(tot) + ' pour ' + taille(d.tailleMax) + ' autorisés.'; return; }
      D.phase = 'envoi'; majDepot();
      var debut = performance.now(), dur = reduit.matches ? 300 : 2400;
      (function pas(ts) {
        var p = Math.min(1, (ts - debut) / dur);
        D.fichiers.forEach(function (f, i) {
          var q = Math.max(0, Math.min(1, p * D.fichiers.length - i * .6)); f.envoye = f.taille * q;
          var li = $('[data-df="' + i + '"]'); if (li) { li.style.setProperty('--p', q.toFixed(3)); var pc = li.querySelector('.piece__pct'); if (pc) pc.textContent = Math.floor(q * 100) + ' %'; }
        });
        if (p < 1 || D.fichiers.some(function (f) { return f.envoye < f.taille; })) { if (p >= 1) D.fichiers.forEach(function (f) { f.envoye = f.taille; }); requestAnimationFrame(pas); return; }
        var dest = R.trouver(d.destination);
        if (dest) { D.fichiers.forEach(function (f) { var n = { type: 'fichier', nom: nomUnique(dest, f.nom), taille: f.taille, modifie: new Date().toISOString(), auteur: null }; rechemin(n, dest.chemin); dest.enfants.push(n); }); recalculer(); }
        d.recus += D.fichiers.length; d.deposants++;
        D.phase = 'merci'; majDepot(); annoncer('Dépôt terminé, merci.');
      })(debut);
    };
  }

  /* =======================================================================
     IV. GARDE : l'administration, tenue comme un registre
     ======================================================================= */
  var ONGLETS = [['personnes', 'Personnes'], ['groupes', 'Groupes'], ['droits', 'Droits'], ['racines', 'Volumes'], ['journal', 'Journal']];
  function rendreAdmin() {
    var m = $('#principal');
    m.innerHTML = '<p class="kicker">IV. Garde<span class="sep">·</span><span class="discret">Le registre du serveur</span></p>' +
      '<h1 class="titre-page compose">' + composer('Garde') + '</h1>' +
      '<p class="chapeau">Qui entre, qui lit, qui écrit. <strong>' + pluriel(R.utilisateurs.length, 'personne') + '</strong>, ' + pluriel(R.groupes.length, 'groupe') + ', ' + pluriel(R.droits.length, 'règle') + ' de droits, ' + pluriel(R.racines.length, 'volume') + '.</p>' +
      '<div class="onglets" role="tablist" aria-label="Sections du registre">' + ONGLETS.map(function (o, i) {
        var s = etat.adminOnglet === o[0];
        return '<button type="button" role="tab" id="tab-' + o[0] + '" aria-controls="panneau-admin" aria-selected="' + s + '" tabindex="' + (s ? 0 : -1) + '" data-onglet="' + o[0] + '"><span class="num">§ ' + (i + 1) + '</span>' + o[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="panneau" id="panneau-admin" role="tabpanel" aria-labelledby="tab-' + etat.adminOnglet + '" tabindex="0"></div>';
    var tl = $('[role=tablist]', m);
    tl.onclick = function (e) { var b = e.target.closest('[data-onglet]'); if (b) choisirOnglet(b.getAttribute('data-onglet')); };
    tl.onkeydown = function (e) {
      var bs = $$('[role=tab]', tl), k = bs.indexOf(document.activeElement); if (k < 0) return;
      var j = e.key === 'ArrowRight' ? k + 1 : e.key === 'ArrowLeft' ? k - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1 : null;
      if (j == null) return; e.preventDefault(); j = (j + bs.length) % bs.length; bs[j].focus(); choisirOnglet(bs[j].getAttribute('data-onglet'));
    };
    rendrePanneau();
  }
  function choisirOnglet(o) {
    etat.adminOnglet = o;
    $$('[role=tab]').forEach(function (b) { var s = b.getAttribute('data-onglet') === o; b.setAttribute('aria-selected', s); b.tabIndex = s ? 0 : -1; });
    $('#panneau-admin').setAttribute('aria-labelledby', 'tab-' + o);
    rendrePanneau();
  }
  function rendrePanneau() {
    var p = $('#panneau-admin'); if (!p) return;
    p.classList.remove('fondu'); void p.offsetWidth; p.classList.add('fondu');
    ({ personnes: panneauPersonnes, groupes: panneauGroupes, droits: panneauDroits, racines: panneauRacines, journal: panneauJournal })[etat.adminOnglet](p);
  }
  var ROLES = { admin: 'administratrice', utilisateur: 'utilisateur', invite: 'invité' };
  function panneauPersonnes(p) {
    p.innerHTML = '<div class="panneau__intro"><p>Chaque personne a un rôle, un quota d\'espace et, si possible, la double authentification. Une personne désactivée garde ses fichiers mais ne peut plus entrer.</p></div>' +
      '<table class="registre"><caption class="vh">Personnes</caption><thead><tr><th class="num-l" scope="col"><span class="vh">N°</span></th><th scope="col">Personne</th><th scope="col">Rôle</th><th scope="col">Quota</th><th scope="col">2FA</th><th scope="col">Dernière visite</th><th scope="col">Accès</th><th scope="col"><span class="vh">Actions</span></th></tr></thead><tbody>' +
      R.utilisateurs.map(function (u, i) {
        var ratio = u.quota ? u.utilise / u.quota : 0;
        return '<tr data-u="' + u.id + '" class="' + (u.actif ? '' : 'desactive') + (u.nouveau ? ' entre' : '') + '"><td class="num-l">' + deux(i + 1) + '</td>' +
          '<td><span class="personne"><span class="initiales" aria-hidden="true">' + esc(u.initiales) + '</span> ' + esc(u.nom) + '<small>' + esc(u.identifiant) + ' · ' + esc(u.email) + '</small></span></td>' +
          '<td><label class="vh" for="role-' + u.id + '">Rôle de ' + esc(u.nom) + '</label><select class="select-mot" id="role-' + u.id + '" data-role>' + Object.keys(ROLES).map(function (r) { return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + ROLES[r] + '</option>'; }).join('') + '</select></td>' +
          '<td class="quota">' + (u.quota ? taille(u.utilise) + ' <span class="italique discret">sur</span> ' + taille(u.quota) + '<div class="jauge' + (ratio > .85 ? ' jauge--alerte' : '') + '" role="img" aria-label="' + Math.round(ratio * 100) + ' % utilisés"><i style="--v:' + ratio.toFixed(3) + '"></i></div>' : taille(u.utilise) + ' <span class="italique discret">sans limite</span>') + '</td>' +
          '<td>' + (u.totp ? '<span class="etat etat--actif">activée</span>' : '<button type="button" class="lien" data-u-act="exiger2fa">Exiger</button>') + '</td>' +
          '<td class="chiffres discret">' + esc(date(u.derniereConnexion)) + '</td>' +
          '<td><button type="button" class="inter" data-u-act="actif" aria-pressed="' + u.actif + '" aria-label="Accès de ' + esc(u.nom) + '"' + (u.id === R.moi.id ? ' disabled title="Vous ne pouvez pas vous désactiver"' : '') + '><span class="inter__rail"></span>' + (u.actif ? 'actif' : 'désactivé') + '</button></td>' +
          '<td class="actions-l"><button type="button" class="lien" data-u-act="mdp">Réinitialiser le mot de passe</button></td></tr>';
      }).join('') + '</tbody></table>' +
      '<form id="form-personne" class="ligne-champs" style="margin-top:1.6rem;align-items:flex-end" novalidate><p class="kicker" style="width:100%">Inviter une personne</p>' +
        '<label class="champ" style="flex:2 1 12rem"><span class="champ__label">Nom</span><input class="saisie" id="np-nom" placeholder="Inès Martin"></label>' +
        '<label class="champ" style="flex:1 1 9rem"><span class="champ__label">Identifiant</span><input class="saisie" id="np-id" placeholder="ines" autocapitalize="off"></label>' +
        '<label class="champ" style="flex:1 1 8rem"><span class="champ__label">Rôle</span><select class="saisie" id="np-role"><option value="utilisateur">utilisateur</option><option value="invite">invité</option><option value="admin">administratrice</option></select></label>' +
        '<button class="bouton" type="submit">Inviter</button><p class="erreur" id="np-err" role="alert" style="width:100%"></p></form>';
    p.onchange = function (e) {
      var s = e.target.closest('[data-role]'); if (!s) return;
      var u = R.utilisateur(s.closest('[data-u]').getAttribute('data-u')), avant = u.role; u.role = s.value;
      toast('<em>' + esc(u.nom) + '</em> devient ' + ROLES[u.role] + '.', { annuler: function () { u.role = avant; rendrePanneau(); } });
    };
    p.onclick = function (e) {
      var b = e.target.closest('[data-u-act]'); if (!b) return;
      var u = R.utilisateur(b.closest('[data-u]').getAttribute('data-u')), a = b.getAttribute('data-u-act');
      if (a === 'actif') {
        u.actif = !u.actif; rendrePanneau(); var f = $('[data-u="' + u.id + '"] [data-u-act="actif"]'); if (f) f.focus();
        if (!u.actif) toast('<em>' + esc(u.nom) + '</em> ne peut plus se connecter.', { annuler: function () { u.actif = true; rendrePanneau(); } }); else toast('Accès rétabli pour <em>' + esc(u.nom) + '</em>.', { ic: 'coche' });
      }
      if (a === 'mdp') toast('Lien de réinitialisation envoyé à ' + esc(u.email) + '.', { ic: 'coche' });
      if (a === 'exiger2fa') toast(esc(u.nom) + ' devra activer la double authentification à sa prochaine visite.', { ic: 'coche' });
    };
    $('#form-personne').onsubmit = function (e) {
      e.preventDefault();
      var nom = $('#np-nom').value.trim(), id = $('#np-id').value.trim().toLowerCase(), err = $('#np-err');
      if (!nom || !id) { err.textContent = 'Le nom et l\'identifiant sont nécessaires.'; (nom ? $('#np-id') : $('#np-nom')).focus(); return; }
      if (R.utilisateurs.some(function (u) { return u.identifiant === id; })) { err.textContent = 'L\'identifiant « ' + id + ' » est déjà pris.'; $('#np-id').focus(); return; }
      var ini = nom.split(/\s+/).map(function (x) { return x[0]; }).join('').slice(0, 2).toUpperCase();
      R.utilisateurs.push({ id: 'u' + Date.now(), identifiant: id, nom: nom, initiales: ini, email: id + '@latour.lan', role: $('#np-role').value, groupes: [], couleur: 0, quota: 50 * Go, utilise: 0, totp: false, derniereConnexion: new Date().toISOString(), actif: true, nouveau: true });
      rendrePanneau(); R.utilisateurs[R.utilisateurs.length - 1].nouveau = false;
      toast('Invitation envoyée à <em>' + esc(nom) + '</em>.', { ic: 'coche' });
    };
  }
  function panneauGroupes(p) {
    p.innerHTML = '<div class="panneau__intro"><p>Les groupes simplifient les droits : on donne l\'accès à « Famille » plutôt qu\'à quatre personnes.</p></div><div class="groupes">' +
      R.groupes.map(function (g) {
        var hors = R.utilisateurs.filter(function (u) { return g.membres.indexOf(u.id) < 0; });
        return '<section class="groupe" data-g="' + g.id + '" aria-labelledby="g-' + g.id + '"><h3 id="g-' + g.id + '">' + esc(g.nom) + '</h3><p>' + esc(g.description) + ', ' + pluriel(g.membres.length, 'membre') + '.</p><ul>' +
          g.membres.map(function (id) { var u = R.utilisateur(id); return '<li><span class="initiales" aria-hidden="true">' + esc(u.initiales) + '</span>' + esc(u.nom) + '<button type="button" class="lien" data-retirer-m="' + id + '">Retirer<span class="vh"> ' + esc(u.nom) + ' du groupe ' + esc(g.nom) + '</span></button></li>'; }).join('') +
          '</ul>' + (hors.length ? '<div class="groupe__ajout"><label class="vh" for="aj-' + g.id + '">Ajouter au groupe ' + esc(g.nom) + '</label><select class="select-mot" id="aj-' + g.id + '"><option value="">Ajouter un membre…</option>' + hors.map(function (u) { return '<option value="' + u.id + '">' + esc(u.nom) + '</option>'; }).join('') + '</select></div>' : '') + '</section>';
      }).join('') + '</div>';
    p.onclick = function (e) {
      var b = e.target.closest('[data-retirer-m]'); if (!b) return;
      var g = R.groupe(b.closest('[data-g]').getAttribute('data-g')), id = b.getAttribute('data-retirer-m'), k = g.membres.indexOf(id), u = R.utilisateur(id);
      g.membres.splice(k, 1); var gi = u.groupes.indexOf(g.id); if (gi >= 0) u.groupes.splice(gi, 1);
      rendrePanneau();
      toast('<em>' + esc(u.nom) + '</em> retiré de ' + esc(g.nom) + '.', { annuler: function () { g.membres.splice(k, 0, id); if (u.groupes.indexOf(g.id) < 0) u.groupes.push(g.id); rendrePanneau(); } });
    };
    p.onchange = function (e) {
      var s = e.target; if (!s.value) return;
      var g = R.groupe(s.closest('[data-g]').getAttribute('data-g')), u = R.utilisateur(s.value);
      g.membres.push(u.id); if (u.groupes.indexOf(g.id) < 0) u.groupes.push(g.id);
      rendrePanneau(); toast('<em>' + esc(u.nom) + '</em> rejoint ' + esc(g.nom) + '.', { ic: 'coche' });
    };
  }
  function nomSujet(s) { var x = s.type === 'groupe' ? R.groupe(s.id) : R.utilisateur(s.id); return x ? x.nom : '?'; }
  function panneauDroits(p) {
    var ch = etat.droitsChemin || '/photos/2026/Noël en famille';
    etat.droitsChemin = ch;
    var dossiers = []; (function q(n, prof) { if (n.type !== 'dossier') return; if (n !== R.arbre) dossiers.push({ n: n, prof: prof }); if (prof < 2) n.enfants.forEach(function (c) { q(c, prof + 1); }); })(R.arbre, -1);
    // Sujets concernés : règle directe ou héritée la plus proche.
    var sujets = {};
    R.droits.forEach(function (d) {
      if (!(ch === d.chemin || ch.indexOf(d.chemin + '/') === 0)) return;
      var k = d.sujet.type + ':' + d.sujet.id;
      if (!sujets[k] || d.chemin.length > sujets[k].chemin.length) sujets[k] = d;
    });
    var lignesD = Object.keys(sujets).map(function (k) { return sujets[k]; }).sort(function (a, b) { return (b.chemin === ch) - (a.chemin === ch); });
    var cols = [['lire', 'Lire'], ['ecrire', 'Écrire'], ['supprimer', 'Supprimer'], ['partager', 'Partager']];
    var absents = R.groupes.map(function (g) { return { type: 'groupe', id: g.id }; }).concat(R.utilisateurs.filter(function (u) { return u.role !== 'admin'; }).map(function (u) { return { type: 'utilisateur', id: u.id }; }))
      .filter(function (s) { var d = sujets[s.type + ':' + s.id]; return !d || d.chemin !== ch; });
    p.innerHTML = '<div class="panneau__intro"><p>Les droits se posent sur un dossier et descendent dans ses sous-dossiers. Une règle plus proche l\'emporte sur une règle héritée.</p></div>' +
      '<div class="droits-grille"><nav aria-label="Dossiers"><p class="sommaire__titre">Dossier</p><ul class="liste-dossiers">' + dossiers.map(function (x) {
        var nb = R.droits.filter(function (d) { return d.chemin === x.n.chemin; }).length;
        return '<li><button type="button" data-dchemin="' + esc(x.n.chemin) + '"' + (x.n.chemin === ch ? ' aria-current="true"' : '') + ' style="padding-left:' + (.4 + x.prof * .9) + 'rem">' + esc(nomAff(x.n)) + (nb ? '<span class="reg">' + pluriel(nb, 'règle') + '</span>' : '') + '</button></li>';
      }).join('') + '</ul></nav>' +
      '<section aria-labelledby="titre-matrice"><p class="kicker">Droits sur</p><h2 class="objet__nom" id="titre-matrice" style="margin:.2rem 0 1rem">' + esc(nomChemin(ch)) + '</h2>' +
      (lignesD.length ? '<table class="registre matrice"><caption class="vh">Matrice des droits</caption><thead><tr><th scope="col">Sujet</th>' + cols.map(function (c) { return '<th scope="col" class="c">' + c[1] + '</th>'; }).join('') + '<th scope="col"><span class="vh">Origine</span></th></tr></thead><tbody>' +
        lignesD.map(function (d) {
          var direct = d.chemin === ch;
          return '<tr data-d="' + d.id + '" class="' + (direct ? '' : 'ligne-herite') + '"><th scope="row" style="font-weight:400;text-align:left;border-bottom:1px solid var(--filet-doux);padding:.65rem .8rem .65rem 0"><span class="personne">' + esc(nomSujet(d.sujet)) + '<small>' + (d.sujet.type === 'groupe' ? 'groupe' : 'personne') + '</small></span></th>' +
            cols.map(function (c) { return '<td class="c"><span class="case"><input type="checkbox" data-droit="' + c[0] + '"' + (d[c[0]] ? ' checked' : '') + (direct ? '' : ' disabled') + ' aria-label="' + c[1] + ' pour ' + esc(nomSujet(d.sujet)) + '"><span class="case__boite">' + ic('coche') + '</span></span></td>'; }).join('') +
            '<td class="actions-l" style="text-align:left">' + (direct ? '<span class="etat etat--actif">règle directe</span> <button type="button" class="lien" style="opacity:1" data-dr-act="retirer">Revenir à l\'héritage</button>' : '<span class="herite">hérité de ' + esc(d.chemin) + '</span> <button type="button" class="lien" style="opacity:1" data-dr-act="personnaliser">Personnaliser ici</button>') + '</td></tr>';
        }).join('') + '</tbody></table>' : '<div class="vide" style="padding:1.5rem 0"><p class="vide__titre">Aucune règle ici.</p><p class="vide__texte">Seuls les administrateurs y ont accès. Ajoutez une personne ou un groupe.</p></div>') +
      '<div class="ligne-champs" style="margin-top:1.2rem"><label class="vh" for="dr-ajout">Ajouter une règle pour</label><select class="select-mot" id="dr-ajout"><option value="">Ajouter une personne ou un groupe…</option>' + absents.map(function (s) { return '<option value="' + s.type + ':' + s.id + '">' + esc(nomSujet(s)) + (s.type === 'groupe' ? ' (groupe)' : '') + '</option>'; }).join('') + '</select></div>' +
      '<div class="simulateur"><label for="simu" class="petites-cap discret">Accès effectif de</label><select class="select-mot" id="simu">' + R.utilisateurs.map(function (u) { return '<option value="' + u.id + '"' + (u.id === (etat.simu || 'u3') ? ' selected' : '') + '>' + esc(u.nom) + '</option>'; }).join('') + '</select><span id="simu-res" aria-live="polite"></span></div>' +
      '</section></div>';
    function simuler() {
      var id = $('#simu').value; etat.simu = id;
      var r = R.droitsEffectifs(id, ch), l = cols.filter(function (c) { return r[c[0]]; }).map(function (c) { return c[1].toLowerCase(); });
      $('#simu-res').innerHTML = l.length ? 'peut <strong>' + l.join(', ') + '</strong> · <span class="italique discret">' + esc(r.source) + '</span>' : '<strong class="accent">aucun accès</strong> · <span class="italique discret">' + esc(r.source) + '</span>';
    }
    simuler();
    p.onclick = function (e) {
      var b = e.target.closest('[data-dchemin]'); if (b) { etat.droitsChemin = b.getAttribute('data-dchemin'); rendrePanneau(); var c = $('[data-dchemin="' + CSS.escape(etat.droitsChemin) + '"]'); if (c) c.focus(); return; }
      var a = e.target.closest('[data-dr-act]'); if (!a) return;
      var d = R.droits.find(function (x) { return x.id === a.closest('[data-d]').getAttribute('data-d'); });
      if (a.getAttribute('data-dr-act') === 'personnaliser') {
        R.droits.push({ id: 'd' + Date.now(), chemin: ch, sujet: { type: d.sujet.type, id: d.sujet.id }, lire: d.lire, ecrire: d.ecrire, supprimer: d.supprimer, partager: d.partager });
        rendrePanneau(); toast('Règle propre à ce dossier créée pour <em>' + esc(nomSujet(d.sujet)) + '</em>.', { ic: 'coche' });
      } else {
        var k = R.droits.indexOf(d); R.droits.splice(k, 1); rendrePanneau();
        toast('Règle retirée : <em>' + esc(nomSujet(d.sujet)) + '</em> suit de nouveau l\'héritage.', { annuler: function () { R.droits.splice(k, 0, d); rendrePanneau(); } });
      }
    };
    p.onchange = function (e) {
      var t = e.target;
      if (t.id === 'simu') { simuler(); return; }
      if (t.id === 'dr-ajout' && t.value) {
        var s = t.value.split(':');
        R.droits.push({ id: 'd' + Date.now(), chemin: ch, sujet: { type: s[0], id: s[1] }, lire: true, ecrire: false, supprimer: false, partager: false });
        rendrePanneau(); toast('Règle ajoutée : lecture seule pour commencer.', { ic: 'coche' }); return;
      }
      var dr = t.getAttribute('data-droit'); if (!dr) return;
      var d = R.droits.find(function (x) { return x.id === t.closest('[data-d]').getAttribute('data-d'); });
      d[dr] = t.checked; if (dr === 'lire' && !t.checked) { d.ecrire = d.supprimer = d.partager = false; rendrePanneau(); }
      simuler(); toast('Droits enregistrés.', { ic: 'coche', duree: 1800 });
    };
  }
  function panneauRacines(p) {
    p.innerHTML = '<div class="panneau__intro"><p>Les volumes sont des partages Unraid montés dans le conteneur. Un volume en lecture seule protège les originaux, quels que soient les droits.</p></div>' +
      '<table class="registre"><caption class="vh">Volumes</caption><thead><tr><th class="num-l" scope="col"><span class="vh">N°</span></th><th scope="col">Volume</th><th scope="col">Source Unraid</th><th scope="col">Occupation</th><th scope="col">Mode</th></tr></thead><tbody>' +
      R.racines.map(function (r, i) {
        var v = r.utilise / r.capacite;
        return '<tr data-r="' + r.id + '"><td class="num-l">' + ROMAINS[i] + '.</td><td class="cible">' + esc(r.nom) + '<small class="mono">' + esc(r.chemin) + '</small></td><td class="mono">' + esc(r.source) + '</td>' +
          '<td class="quota">' + taille(r.utilise) + ' <span class="italique discret">sur</span> ' + taille(r.capacite) + '<div class="jauge' + (v > .7 ? ' jauge--alerte' : '') + '" role="img" aria-label="' + Math.round(v * 100) + ' % occupés"><i style="--v:' + v.toFixed(3) + '"></i></div></td>' +
          '<td><div class="choix" role="radiogroup" aria-label="Mode de ' + esc(r.nom) + '"><button type="button" role="radio" data-mode="ro" aria-checked="' + (r.mode === 'ro') + '">Lecture seule</button><button type="button" role="radio" data-mode="rw" aria-checked="' + (r.mode === 'rw') + '">Lecture et écriture</button></div></td></tr>';
      }).join('') + '</tbody></table>';
    p.onclick = function (e) {
      var b = e.target.closest('[data-mode]'); if (!b) return;
      var r = R.racines.find(function (x) { return x.id === b.closest('[data-r]').getAttribute('data-r'); }), avant = r.mode, v = b.getAttribute('data-mode');
      if (v === avant) return;
      r.mode = v; rendrePanneau();
      toast('<em>' + esc(r.nom) + '</em> passe en ' + (v === 'ro' ? 'lecture seule' : 'lecture et écriture') + '.', { annuler: function () { r.mode = avant; rendrePanneau(); } });
    };
  }
  var TYPES_J = { tout: 'Tout', connexions: 'Connexions', partages: 'Partages et envois', fichiers: 'Fichiers', droits: 'Droits', alertes: 'Alertes' };
  var VERBES = { telechargement: ['a téléchargé', 'partages'], partage: ['a partagé', 'partages'], upload: ['a déposé', 'fichiers'], modification: ['a modifié', 'fichiers'], transfert: ['a envoyé le transfert', 'partages'], creation: ['a créé', 'fichiers'],
    consultation: ['a consulté', 'partages'], suppression: ['a supprimé', 'fichiers'], connexion: ['s\'est connectée', 'connexions'], droits: ['a modifié les droits de', 'droits'], depot: ['a déposé des fichiers via File-moi dans', 'partages'], 'echec-connexion': ['Échec de connexion', 'alertes'] };
  function panneauJournal(p) {
    var f = etat.journal || (etat.journal = { type: 'tout', qui: '', q: '' });
    p.innerHTML = '<div class="panneau__intro"><div class="filtres"><div class="choix" role="radiogroup" aria-label="Type d\'événement">' + Object.keys(TYPES_J).map(function (k) { return '<button type="button" role="radio" data-jt="' + k + '" aria-checked="' + (f.type === k) + '">' + TYPES_J[k] + '</button>'; }).join('') + '</div>' +
      '<label class="vh" for="j-qui">Personne</label><select class="select-mot" id="j-qui"><option value="">Tout le monde</option>' + R.utilisateurs.map(function (u) { return '<option value="' + u.id + '"' + (f.qui === u.id ? ' selected' : '') + '>' + esc(u.nom) + '</option>'; }).join('') + '<option value="externe"' + (f.qui === 'externe' ? ' selected' : '') + '>Visiteurs externes</option></select>' +
      '<label class="vh" for="j-q">Filtrer le journal</label><input class="saisie" id="j-q" style="width:13rem" placeholder="Filtrer : Lumen, IP…" value="' + esc(f.q) + '"></div></div><div id="journal"></div>';
    function lister() {
      var q = sansAccents(f.q);
      var l = R.activite.filter(function (a) {
        var v = VERBES[a.action] || ['', 'fichiers'];
        if (f.type !== 'tout' && v[1] !== f.type && !(f.type === 'connexions' && a.action === 'echec-connexion')) return false;
        if (f.qui && a.qui !== f.qui && !(f.qui === 'externe' && (a.qui === 'externe' || a.qui === 'inconnu'))) return false;
        if (q && sansAccents(a.cible + ' ' + (a.ip || '') + ' ' + (a.detail || '') + ' ' + qui(a)).indexOf(q) < 0) return false;
        return true;
      });
      if (!l.length) { $('#journal').innerHTML = '<div class="vide"><p class="vide__titre">Aucune entrée.</p><p class="vide__texte">Rien ne correspond à ces filtres.</p></div>'; return; }
      var h = '', jour = '';
      l.forEach(function (a, i) {
        var d = new Date(a.quand), ecart = Math.floor((new Date(R.maintenant).setHours(0, 0, 0, 0) - new Date(a.quand).setHours(0, 0, 0, 0)) / J);
        var j = ecart <= 0 ? 'Aujourd\'hui' : ecart === 1 ? 'Hier' : R.fmt.dateLongue(a.quand);
        if (j !== jour) { if (jour) h += '</ol>'; h += '<h3 class="journal__jour">' + esc(j.charAt(0).toUpperCase() + j.slice(1)) + '</h3><ol class="journal">'; jour = j; }
        var v = VERBES[a.action] || [a.action, 'fichiers'], alerte = a.action === 'echec-connexion';
        h += '<li class="journal__entree' + (alerte ? ' alerte' : '') + '" style="--i:' + Math.min(i, 12) + '"><span class="journal__heure">' + R.fmt.heure(a.quand) + '</span>' +
          '<span class="journal__texte">' + (alerte ? '<span class="qui">' + v[0] + '</span> depuis ' + esc(a.ip) : '<span class="qui">' + esc(qui(a)) + '</span> ' + v[0] + (a.nombre ? ' ' + pluriel(a.nombre, 'fichier') + (a.action === 'upload' ? ' dans' : '') : '')) +
          (a.detail ? ' : <span class="italique">' + esc(a.detail) + '</span>' : '') + (a.cible ? '<span class="cible-j">' + esc(a.cible) + '</span>' : '') + '</span>' +
          '<span class="journal__type">' + esc(TYPES_J[v[1]]) + '</span></li>';
      });
      $('#journal').innerHTML = h + '</ol>';
    }
    function qui(a) { if (a.qui === 'externe') return 'Un visiteur (' + a.ip + ')'; if (a.qui === 'inconnu') return 'Inconnu'; var u = R.utilisateur(a.qui); return u ? u.nom : a.qui; }
    lister();
    p.onclick = function (e) { var b = e.target.closest('[data-jt]'); if (!b) return; f.type = b.getAttribute('data-jt'); $$('[data-jt]').forEach(function (x) { x.setAttribute('aria-checked', x === b); }); lister(); };
    p.onchange = function (e) { if (e.target.id === 'j-qui') { f.qui = e.target.value; lister(); } };
    $('#j-q').oninput = function () { f.q = this.value; lister(); };
  }

  /* --- Sélecteur d'écrans de la maquette ---------------------------------- */
  function allerMaquette(c) {
    var o = { sansTransition: false };
    cx = { etape: 'identifiants', essais: 0, finBlocage: 0, identifiant: '' };
    if (c.indexOf('connexion') === 0) { etat.connecte = false; aller('connexion', { variante: c === 'connexion-2fa' ? '2fa' : c === 'connexion-bloquee' ? 'bloquee' : null }); return; }
    etat.connecte = true;
    if (c === 'explorateur') { E.chemin = '/atelier/Brasserie Lumen'; E.recherche = ''; E.enCorbeille = false; aller('explorateur', o); return; }
    if (c === 'explorateur-photos') { E.chemin = '/photos/2026/Vacances Bretagne'; E.recherche = ''; E.enCorbeille = false; E.vue = 'planches'; aller('explorateur', o); return; }
    if (c === 'partage') { if (!etat.partageCible) etat.partageCible = R.trouver(R.partages[R.partages.length - 1].cible) || R.trouver('/atelier/Brasserie Lumen/livrables/Lumen-livrables-final.zip'); aller('partage', o); return; }
    if (c === 'public') { etat.publicId = 't1'; etat.publicPartage = null; etat.publicScelle = false; aller('public', o); return; }
    if (c === 'public-scelle') { etat.publicId = 't2'; etat.publicPartage = null; etat.publicScelle = true; aller('public', o); return; }
    if (c === 'depot') { etat.demandeId = 'r2'; D = { fichiers: [], phase: 'choix' }; aller('depot', o); return; }
    aller(c, o);
  }

  /* --- Démarrage ----------------------------------------------------------- */
  E.chemin = '/atelier/Brasserie Lumen';
  if (params.get('dossier') && R.trouver(params.get('dossier'))) E.chemin = params.get('dossier');
  if (params.get('vue') === 'planches') E.vue = 'planches';
  var depart = params.get('ecran');
  if (depart === 'partage') etat.partageCible = R.trouver('/atelier/Brasserie Lumen/livrables/Lumen-livrables-final.zip');
  if (depart && { explorateur: 1, partage: 1, transfert: 1, admin: 1, public: 1, depot: 1, connexion: 1 }[depart]) {
    etat.connecte = depart !== 'connexion';
    if (depart === 'public' && params.get('scelle')) { etat.publicId = 't2'; etat.publicScelle = true; }
    aller(depart, { sansTransition: true });
  } else aller('connexion', { sansTransition: true });
})();
