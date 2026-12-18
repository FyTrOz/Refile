// Rendu Markdown nettoyé (aperçu et panneau d'édition), chargé à la demande.

/**
 * HTML sûr d'un texte Markdown : marked puis DOMPurify, liens ouverts à part.
 * @param {string} texte
 * @returns {Promise<string>}
 */
export async function rendreMarkdown(texte) {
  const [{ Marked }, { default: DOMPurify }] = await Promise.all([import('marked'), import('dompurify')]);
  // Chrome signale une violation CSP (sans rien exécuter) dès qu'il analyse
  // un attribut on…=, même dans le document inerte de DOMPurify. On renomme
  // ces attributs dans le HTML brut du Markdown pour garder la console
  // propre ; DOMPurify reste la vraie barrière et retire le reste.
  const marked = new Marked({
    gfm: true,
    async: false,
    walkTokens(jeton) {
      if (jeton.type === 'html') jeton.text = jeton.text.replace(/([\s/])on([a-z]+\s*=)/gi, '$1x-on$2');
    },
  });
  DOMPurify.addHook('afterSanitizeAttributes', (noeud) => {
    if (noeud.tagName === 'A') {
      noeud.setAttribute('target', '_blank');
      noeud.setAttribute('rel', 'noopener noreferrer');
    }
  });
  try {
    return DOMPurify.sanitize(/** @type {string} */ (marked.parse(texte)), {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'form', 'input', 'button'],
    });
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes');
  }
}
