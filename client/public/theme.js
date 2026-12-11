// Applique le thème enregistré (ou celui du système) avant le premier rendu.
// Fichier séparé : la CSP interdit les scripts en ligne.
(function () {
  var theme;
  try {
    theme = localStorage.getItem('refile-theme');
    if (theme !== 'clair' && theme !== 'sombre') {
      theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair';
    }
  } catch (e) {
    theme = 'clair';
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
