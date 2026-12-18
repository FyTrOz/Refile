<script>
  import Icone from '../composants/Icone.svelte';

  /**
   * Lien introuvable, expiré, révoqué ou épuisé, ou page qui n'a pas pu s'afficher.
   * statut : code HTTP de l'API, 0 serveur injoignable, -1 erreur hors API (affichage, réponse inattendue).
   * @type {{ statut: number, message?: string, partage?: any }}
   */
  let { statut, message, partage } = $props();

  const texte = $derived.by(() => {
    if (partage) {
      const de = partage.auteur ? ` Demandez à ${partage.auteur} de vous en renvoyer un.` : '';
      const demande = partage.type === 'demande';
      if (partage.statut === 'revoque') {
        return demande
          ? { titre: 'Cette demande a été close', sous: `« ${partage.titre} » n'accepte plus de fichiers.` }
          : { titre: 'Ce lien a été révoqué', sous: `« ${partage.titre} » n'est plus partagé.${de}` };
      }
      if (partage.statut === 'expire') {
        return { titre: demande ? 'Cette demande a expiré' : 'Ce lien a expiré', sous: `« ${partage.titre} » n'est plus disponible.${de}` };
      }
      if (partage.statut === 'epuise') return { titre: 'Plus de téléchargements', sous: `« ${partage.titre} » a atteint son nombre maximum de téléchargements.${de}` };
      return { titre: demande ? 'Cette demande est close' : "Ce lien n'est plus actif", sous: `« ${partage.titre} » n'est plus disponible.${de}` };
    }
    if (statut === -1) {
      return {
        titre: "Cette page ne s'affiche pas",
        sous: `${message ? `${message} ` : ''}Rechargez la page. Si rien ne change, prévenez la personne qui vous a envoyé ce lien.`,
      };
    }
    if (statut === 429) return { titre: 'Doucement…', sous: message ?? 'Trop de requêtes. Patientez un peu.' };
    if (statut === 0) return { titre: 'Serveur injoignable', sous: message ?? 'Vérifiez votre connexion, puis rechargez la page.' };
    if (statut === 401) return { titre: 'Mot de passe requis', sous: 'Rechargez la page pour saisir le mot de passe.' };
    if (statut === 410) return { titre: "Ce lien n'est plus actif", sous: message ?? '' };
    if (statut >= 500) return { titre: 'Erreur du serveur', sous: `${message ?? ''} Réessayez dans un instant.`.trim() };
    return { titre: 'Lien introuvable', sous: message ?? "Ce lien n'existe pas, ou plus. Vérifiez qu'il est complet." };
  });
  const icone = $derived(statut === 0 || statut === 429 ? 'horloge' : statut === -1 || statut >= 500 ? 'alerte' : 'lien');
</script>

<section class="dest-verrou dest-fin" aria-labelledby="dest-titre">
  <span class="cadenas"><Icone nom={icone} /></span>
  <h1 id="dest-titre">{texte.titre}</h1>
  <p>{texte.sous}</p>
</section>
