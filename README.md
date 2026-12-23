# Re:File

Vos fichiers dans le navigateur, et un moyen simple de les refiler aux autres, façon WeTransfer. Auto-hébergé, en français, un seul conteneur Docker.

![Explorateur et comptoir](docs/captures/explorateur.webp)

## Comment ça marche

1. **Posez** des fichiers sur le comptoir, en bas de l'écran, depuis n'importe quel dossier.
2. **Refilez-les** : un lien, un transfert qui s'efface tout seul, ou directement une personne qui a un compte.
3. **L'autre télécharge**, sans compte ni application.

| Créer un lien : durée, mot de passe, QR code | Ce que voit le destinataire |
| --- | --- |
| ![Création d'un lien](docs/captures/lien.webp) | ![Page publique](docs/captures/public.webp) |

| Qui a le droit de faire quoi, dossier par dossier | Lire et modifier ses fichiers texte |
| --- | --- |
| ![Matrice des droits](docs/captures/droits.webp) | ![Lecture d'un fichier Markdown](docs/captures/texte.webp) |

Et aussi : envoi repris après une coupure, aperçus (photos, vidéos, PDF), recherche, corbeille, quotas, double authentification, journal d'activité, thème sombre, version téléphone, et **File-moi**, un lien où les autres déposent leurs fichiers chez vous.

## Installer

Il faut Docker avec Compose, sur une machine x86-64 (pas de Raspberry Pi).

1. Récupérer les deux fichiers :

   ```sh
   mkdir refile && cd refile
   curl -O https://raw.githubusercontent.com/FyTrOz/Refile/main/docker-compose.yml
   curl -o .env https://raw.githubusercontent.com/FyTrOz/Refile/main/.env.example
   ```

2. Dans `.env`, remplir les trois réglages obligatoires :

   | Réglage | Valeur |
   | --- | --- |
   | `SESSION_SECRET` | le résultat de `openssl rand -hex 32` |
   | `REFILE_URL_PUBLIQUE` | l'adresse où vous ouvrirez Refile |
   | `REFILE_RACINES` | les dossiers à montrer : `Nom:/srv/Dossier:rw`, séparés par `;` |

3. Dans `docker-compose.yml`, adapter les `volumes` (les chemins fournis sont ceux d'Unraid) et, hors Unraid, `PUID` / `PGID`.

4. Lancer `docker compose up -d`, ouvrir `http://<ip-du-serveur>:3053` et créer le compte administrateur. Hors du réseau local, un code est demandé : il est dans `docker logs refile`.

**À savoir**

- `ro` = lecture seule, `rw` = on peut aussi envoyer, renommer et supprimer. À régler au même endroit dans `.env` et dans les `volumes`.
- Pour l'ouvrir sur Internet, passer par un reverse proxy en HTTPS vers le port 3053. Sans proxy, mettre `REFILE_DERRIERE_PROXY` à `"false"`.
- À sauvegarder : le dossier monté sur `/data` et le fichier `.env`.
- Mise à jour : automatique avec Watchtower, sinon `docker compose pull && docker compose up -d`.
- Les autres réglages (e-mail, quotas, durées) sont expliqués dans [`.env.example`](.env.example).

## Essayer ou développer

```sh
docker compose -f docker-compose.dev.yml up --build   # essai sur http://127.0.0.1:3000, sans rien configurer
```

Sans Docker, avec Node.js 22 : copier `.env.example` en `.env` et le remplir, puis `npm install`, `npm run build` et `npm start`. En développement, `npm run dev` et `npm run dev:client` rechargent à chaud ; `npm test` et `npm run lint` avant de pousser.
