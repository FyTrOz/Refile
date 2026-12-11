// =============================================================================
// Refile : e-mail facultatif (nodemailer), pour refiler à une personne sans
// compte. Sans REFILE_SMTP_URL, rien n'est envoyé : l'interface propose de
// copier le lien. Messages en texte brut : rien à interpréter chez le
// destinataire, et rien à échapper.
//
// REFILE_SMTP_URL=json: est réservé aux tests (message gardé en mémoire).
// =============================================================================

import { journal } from '../journal.js';

const log = journal('courriel');

export function creerCourriel({ config }) {
  const { url, expediteur } = config.smtp;
  let transport = null;
  /** Derniers messages du transport de test. */
  const envoyes = [];

  async function obtenirTransport() {
    if (transport) return transport;
    const { createTransport } = await import('nodemailer');
    transport = url === 'json:' ? createTransport({ jsonTransport: true }) : createTransport(url);
    return transport;
  }

  const actif = Boolean(url);

  /** Envoie un message texte. Renvoie null, ou le message d'erreur. */
  async function envoyer({ a, sujet, texte, repondreA }) {
    if (!actif) return 'E-mail non configuré.';
    try {
      const t = await obtenirTransport();
      const info = await t.sendMail({
        from: expediteur || `Refile <refile@${new URL(config.urlPublique).hostname}>`,
        to: a,
        replyTo: repondreA || undefined,
        subject: sujet,
        text: texte,
      });
      if (url === 'json:') {
        envoyes.push(JSON.parse(info.message));
        if (envoyes.length > 20) envoyes.shift();
      }
      return null;
    } catch (erreur) {
      log.avertissement(`envoi à ${a} impossible`, erreur);
      return erreur.message ?? 'Envoi impossible.';
    }
  }

  return { actif, envoyer, envoyes };
}
