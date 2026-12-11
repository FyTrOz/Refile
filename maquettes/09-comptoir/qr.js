/* =============================================================================
   Refile : encodeur QR code minimal, sans dépendance.
   Mode octets (UTF-8), versions 1 à 10, correction L ou M, choix du masque.
   D'après l'algorithme de référence de Project Nayuki (licence MIT).

     QR.matrice('https://…', { ecc: 'M' })  -> { taille, modules: [[bool]] }
     QR.svg('https://…', { marge: 4, classe: 'qr', arrondi: false })
                                            -> chaîne <svg> (couleur : currentColor)
   ============================================================================= */
(function () {
  'use strict';

  var ECC_PAR_BLOC = { L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18], M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26] };
  var NB_BLOCS = { L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4], M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5] };
  var BITS_FORMAT = { L: 1, M: 0 };

  function modulesBruts(v) {
    var r = (16 * v + 128) * v + 64;
    if (v >= 2) { var n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
    return r;
  }
  function octetsDonnees(v, ecc) { return Math.floor(modulesBruts(v) / 8) - ECC_PAR_BLOC[ecc][v] * NB_BLOCS[ecc][v]; }

  function mulGF(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
    return z & 0xFF;
  }
  function diviseur(degre) {
    var r = []; for (var i = 0; i < degre - 1; i++) r.push(0); r.push(1);
    var racine = 1;
    for (i = 0; i < degre; i++) {
      for (var j = 0; j < r.length; j++) { r[j] = mulGF(r[j], racine); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
      racine = mulGF(racine, 0x02);
    }
    return r;
  }
  function reste(donnees, div) {
    var r = div.map(function () { return 0; });
    donnees.forEach(function (b) {
      var f = b ^ r.shift(); r.push(0);
      div.forEach(function (c, i) { r[i] ^= mulGF(c, f); });
    });
    return r;
  }
  function bit(x, i) { return ((x >>> i) & 1) !== 0; }

  function utf8(texte) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(texte));
    return unescape(encodeURIComponent(texte)).split('').map(function (c) { return c.charCodeAt(0); });
  }

  function matrice(texte, options) {
    var ecc = (options && options.ecc) || 'M';
    var octets = utf8(texte), v;
    for (v = 1; v <= 10; v++) {
      var bitsCompte = v <= 9 ? 8 : 16;
      if (4 + bitsCompte + octets.length * 8 <= octetsDonnees(v, ecc) * 8) break;
    }
    if (v > 10) throw new Error('Texte trop long pour le QR code');

    // --- Flux de bits ---
    var bits = [];
    function ajouter(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    ajouter(4, 4);
    ajouter(octets.length, v <= 9 ? 8 : 16);
    octets.forEach(function (o) { ajouter(o, 8); });
    var capacite = octetsDonnees(v, ecc) * 8;
    ajouter(0, Math.min(4, capacite - bits.length));
    ajouter(0, (8 - bits.length % 8) % 8);
    for (var pad = 0xEC; bits.length < capacite; pad ^= 0xEC ^ 0x11) ajouter(pad, 8);
    var donnees = [];
    for (var i = 0; i < bits.length; i += 8) {
      var o = 0; for (var k = 0; k < 8; k++) o = (o << 1) | bits[i + k]; donnees.push(o);
    }

    // --- Correction d'erreurs et entrelacement ---
    var nbBlocs = NB_BLOCS[ecc][v], eccLong = ECC_PAR_BLOC[ecc][v];
    var brut = Math.floor(modulesBruts(v) / 8);
    var courts = nbBlocs - brut % nbBlocs, longCourt = Math.floor(brut / nbBlocs);
    var div = diviseur(eccLong), blocs = [], pos = 0;
    for (i = 0; i < nbBlocs; i++) {
      var d = donnees.slice(pos, pos + longCourt - eccLong + (i < courts ? 0 : 1));
      pos += d.length;
      var e = reste(d, div);
      if (i < courts) d.push(0);
      blocs.push(d.concat(e));
    }
    var mots = [];
    for (i = 0; i < blocs[0].length; i++)
      for (var j = 0; j < blocs.length; j++)
        if (i !== longCourt - eccLong || j >= courts) mots.push(blocs[j][i]);

    // --- Motifs fixes ---
    var taille = v * 4 + 17, m = [], fn = [];
    for (i = 0; i < taille; i++) { m.push(new Array(taille).fill(false)); fn.push(new Array(taille).fill(false)); }
    function poser(x, y, sombre) { m[y][x] = sombre; fn[y][x] = true; }

    for (i = 0; i < taille; i++) { poser(6, i, i % 2 === 0); poser(i, 6, i % 2 === 0); }
    [[3, 3], [taille - 4, 3], [3, taille - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy)), xx = c[0] + dx, yy = c[1] + dy;
        if (xx >= 0 && xx < taille && yy >= 0 && yy < taille) poser(xx, yy, dist !== 2 && dist !== 4);
      }
    });
    if (v > 1) {
      var nAl = Math.floor(v / 7) + 2, pas = Math.ceil((v * 4 + 4) / (nAl * 2 - 2)) * 2, al = [6];
      for (var p = taille - 7; al.length < nAl; p -= pas) al.splice(1, 0, p);
      for (i = 0; i < nAl; i++) for (j = 0; j < nAl; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === nAl - 1) || (i === nAl - 1 && j === 0)) continue;
        for (var ay = -2; ay <= 2; ay++) for (var ax = -2; ax <= 2; ax++) poser(al[i] + ax, al[j] + ay, Math.max(Math.abs(ax), Math.abs(ay)) !== 1);
      }
    }
    function format(masque) {
      var dd = (BITS_FORMAT[ecc] << 3) | masque, r = dd;
      for (var q = 0; q < 10; q++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var b = ((dd << 10) | r) ^ 0x5412;
      for (q = 0; q <= 5; q++) poser(8, q, bit(b, q));
      poser(8, 7, bit(b, 6)); poser(8, 8, bit(b, 7)); poser(7, 8, bit(b, 8));
      for (q = 9; q < 15; q++) poser(14 - q, 8, bit(b, q));
      for (q = 0; q < 8; q++) poser(taille - 1 - q, 8, bit(b, q));
      for (q = 8; q < 15; q++) poser(8, taille - 15 + q, bit(b, q));
      poser(8, taille - 8, true);
    }
    format(0);
    if (v >= 7) {
      var r = v;
      for (i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      var bv = (v << 12) | r;
      for (i = 0; i < 18; i++) {
        var a = taille - 11 + i % 3, b2 = Math.floor(i / 3);
        poser(a, b2, bit(bv, i)); poser(b2, a, bit(bv, i));
      }
    }

    // --- Placement des données en zigzag ---
    var n = 0;
    for (var droite = taille - 1; droite >= 1; droite -= 2) {
      if (droite === 6) droite = 5;
      for (var vert = 0; vert < taille; vert++) for (j = 0; j < 2; j++) {
        var x = droite - j, monte = ((droite + 1) & 2) === 0, y = monte ? taille - 1 - vert : vert;
        if (!fn[y][x] && n < mots.length * 8) { m[y][x] = bit(mots[n >>> 3], 7 - (n & 7)); n++; }
      }
    }

    // --- Masque : on garde celui qui pénalise le moins ---
    function masquer(k) {
      for (var y = 0; y < taille; y++) for (var x = 0; x < taille; x++) {
        var inv;
        switch (k) {
          case 0: inv = (x + y) % 2 === 0; break;
          case 1: inv = y % 2 === 0; break;
          case 2: inv = x % 3 === 0; break;
          case 3: inv = (x + y) % 3 === 0; break;
          case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: inv = x * y % 2 + x * y % 3 === 0; break;
          case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break;
          default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;
        }
        if (!fn[y][x] && inv) m[y][x] = !m[y][x];
      }
    }
    function penalite() {
      var s = 0, sombres = 0, x, y, k;
      function suites(get) {
        for (var a = 0; a < taille; a++) {
          var lg = 1;
          for (var b = 1; b <= taille; b++) {
            if (b < taille && get(a, b) === get(a, b - 1)) lg++;
            else { if (lg >= 5) s += lg - 2; lg = 1; }
          }
          var ligne = []; for (b = 0; b < taille; b++) ligne.push(get(a, b) ? 1 : 0);
          var t = ligne.join('');
          var motifs = ['10111010000', '00001011101'];
          motifs.forEach(function (mo) { var idx = t.indexOf(mo); while (idx >= 0) { s += 40; idx = t.indexOf(mo, idx + 1); } });
        }
      }
      suites(function (a, b) { return m[a][b]; });
      suites(function (a, b) { return m[b][a]; });
      for (y = 0; y < taille - 1; y++) for (x = 0; x < taille - 1; x++) {
        k = m[y][x]; if (k === m[y][x + 1] && k === m[y + 1][x] && k === m[y + 1][x + 1]) s += 3;
      }
      for (y = 0; y < taille; y++) for (x = 0; x < taille; x++) if (m[y][x]) sombres++;
      var total = taille * taille;
      s += (Math.ceil(Math.abs(sombres * 20 - total * 10) / total) - 1) * 10;
      return s;
    }
    var meilleur = 0, min = Infinity;
    for (var mk = 0; mk < 8; mk++) {
      masquer(mk); format(mk);
      var pen = penalite();
      if (pen < min) { min = pen; meilleur = mk; }
      masquer(mk);
    }
    masquer(meilleur); format(meilleur);
    return { taille: taille, version: v, modules: m };
  }

  function svg(texte, options) {
    options = options || {};
    var q = matrice(texte, options), marge = options.marge == null ? 4 : options.marge;
    var t = q.taille + marge * 2, d = '';
    for (var y = 0; y < q.taille; y++) for (var x = 0; x < q.taille; x++)
      if (q.modules[y][x]) d += 'M' + (x + marge) + ' ' + (y + marge) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + t + ' ' + t + '"' +
      (options.classe ? ' class="' + options.classe + '"' : '') +
      ' role="img" aria-label="QR code du lien" shape-rendering="crispEdges">' +
      '<path fill="currentColor" d="' + d + '"/></svg>';
  }

  var api = { matrice: matrice, svg: svg };
  if (typeof window !== 'undefined') window.QR = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
