<script>
  import Icone from '../composants/Icone.svelte';

  /** Lien introuvable, expiré, révoqué ou épuisé. @type {{ statut: number, message?: string, partage?: any }} */
  let { statut, message, partage } = $props();

  const texte = $derived.by(() => {
    if (partage) {
      const de = partage.auteur ? ` Demandez à ${partage.auteur} de vous en renvoyer un.` : '';
      if (partage.statut === 'expire') return { titre: 'Ce lien a expiré', sous: `« ${partage.titre} » n'est plus disponible.${de}` };
      if (partage.statut === 'epuise') return { titre: 'Plus de téléchargements', sous: `« ${partage.titre} » a atteint son nombre maximum de téléchargements.${de}` };
      return { titre: partage.type === 'demande' ? 'Cette demande est close' : "Ce lien n'est plus actif", sous: `« ${partage.titre} » a été fermé par son auteur.` };
    }
    if (statut === 429) return { titre: 'Doucement…', sous: message ?? 'Trop de requêtes. Patientez un peu.' };
    if (statut === 0) return { titre: 'Serveur injoignable', sous: message ?? 'Vérifiez votre connexion, puis rechargez la page.' };
    if (statut === 410) return { titre: "Ce lien n'est plus actif", sous: message ?? '' };
    return { titre: 'Lien introuvable', sous: message ?? "Ce lien n'existe pas, ou plus. Vérifiez qu'il est complet." };
  });
</script>

<section class="pub-verrou pub-fin" aria-labelledby="pub-titre">
  <span class="cadenas"><Icone nom={statut === 0 || statut === 429 ? 'horloge' : 'lien'} /></span>
  <h1 id="pub-titre">{texte.titre}</h1>
  <p>{texte.sous}</p>
</section>
