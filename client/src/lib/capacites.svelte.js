// Ce que le serveur sait faire (sans dépendre de la session : utilisable par
// les composants partagés avec les pages publiques).

export const capacites = $state({
  /** ffmpeg présent : images des vidéos, son converti, détails des médias. */
  medias: false,
});
