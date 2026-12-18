// Secours des pages publiques (/r, /t, /d) : si l'interface ne se charge pas
// ou plante avant de s'afficher, la page le dit au lieu de rester vide.
// Script classique, sans dépendance et en ES5 : il doit tourner là où le
// module de l'interface échoue (vieux navigateur, fichier bloqué, réseau).
// Fichier séparé : la CSP interdit les scripts en ligne.
(function () {
  'use strict';
  // Délai au-delà duquel une interface toujours absente est jugée en panne.
  var DELAI_MS = 8000;
  var details = [];
  var affiche = false;

  function remplirDetail() {
    var d = document.getElementById('dest-secours-detail');
    if (!d || details.length === 0) return;
    d.textContent = 'Détail technique : ' + details.join(' · ');
    d.hidden = false;
  }

  function noter(texte) {
    if (texte && details.length < 3) details.push(String(texte).slice(0, 200));
    if (affiche) remplirDetail();
  }

  // L'interface retire #dest-secours dès qu'elle s'est affichée : plus rien à faire.
  function montrer() {
    var secours = document.getElementById('dest-secours');
    if (!secours || affiche) return;
    affiche = true;
    var app = document.getElementById('app');
    if (app) app.hidden = true;
    secours.hidden = false;
    remplirDetail();
  }

  // Phase de capture : les échecs de chargement (script, feuille de style) ne remontent pas.
  // Pas de virgule finale dans les appels : syntaxe inconnue des vieux navigateurs.
  function surErreur(e) {
    var cible = e.target;
    if (cible && cible !== window && (cible.tagName === 'SCRIPT' || cible.tagName === 'LINK')) {
      noter('fichier non chargé : ' + (cible.src || cible.href || '?'));
      montrer();
    } else if (e.message) {
      noter(e.message);
      setTimeout(montrer, 1500);
    }
  }
  window.addEventListener('error', surErreur, true);
  window.addEventListener('unhandledrejection', function (e) {
    noter(e.reason && e.reason.message ? e.reason.message : e.reason);
  });
  setTimeout(montrer, DELAI_MS);
})();
