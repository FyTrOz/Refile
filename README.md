# Re:File

Explorateur de fichiers auto-hébergé pour le serveur Unraid « LaTour » : parcourir les partages depuis un navigateur, régler qui voit quoi, et refiler des fichiers à d'autres personnes, façon WeTransfer. Interface en français, pensée pour le clavier comme pour le téléphone.

Le principe : **le comptoir**. On y pose des fichiers venus de n'importe quel dossier, il suit le compte d'un appareil à l'autre, puis on en fait quelque chose d'un seul geste (un zip, un lien de partage, un transfert, ou directement une personne).

## Fonctionnalités

Disponibles :

- **Premier lancement guidé** : création du compte administrateur depuis le réseau local, ou avec un code affiché dans les journaux du conteneur.
- **Connexion** : mots de passe Argon2id, cookie de session `HttpOnly` / `SameSite=Lax` (et `Secure` en https), protection CSRF, blocage après plusieurs échecs, double authentification TOTP facultative (QR code, protection contre le rejeu).
- **Explorateur en lecture** : liste et grille virtualisées (des milliers de fichiers sans ralentir), fil d'Ariane, tri, sélection multiple (clic, Ctrl, Maj, cases), menu contextuel, adresses partageables (`/f/<lieu>/<chemin>`), bouton Précédent du navigateur.
- **Recherche** instantanée dans tous les lieux (index SQLite FTS5, insensible aux accents), filtrée par les droits.
- **Aperçus** : images (miniatures WebP mises en cache), vidéo et audio en streaming (requêtes Range), PDF (pdf.js), texte, code coloré, Markdown nettoyé.
- **Comptoir** : poser au clavier (`C`), au glisser-déposer ou depuis le menu ; retrouver l'origine d'un fichier ; **télécharger en zip** à la volée, sans fichier temporaire.
- **Envoi de fichiers** : glisser des fichiers ou des dossiers entiers depuis le bureau, ou bouton « Envoyer ici ». Protocole tus : envoi par morceaux, repris après une coupure ou un rechargement de la page, date d'origine conservée, jamais d'écrasement (« photo (2).jpg »).
- **Gestion des fichiers** : nouveau dossier (`N`), renommer sur place (`F2`), déplacer et copier (choix du dossier dans un arbre, glisser sur un dossier, le fil d'Ariane ou un lieu, `Ctrl` pour copier), corbeille (`Suppr`) avec restauration. Chaque action propose « Annuler ».
- **Droits appliqués partout** : héritage par dossier, déplacer exige « supprimer » sur tout le contenu, copier ne prend que ce qui est lisible ; les droits d'un dossier le suivent quand il est renommé ou déplacé.
- **Quotas** par compte (ce qu'il a envoyé ou copié), affichés dans la barre des lieux.
- **Liens de partage** (`L`) : un ou plusieurs éléments, expiration, mot de passe, nombre maximum de téléchargements, aperçu facultatif, QR code, révocation (avec « Annuler »). Le lien ne donne que les éléments listés ; il est révoqué de lui-même si son auteur perd le droit de partager ou est désactivé.
- **Transferts** façon WeTransfer (`T`) : fichiers de l'appareil envoyés par morceaux et repris après une coupure, ou fichiers du serveur copiés ; destinataires par e-mail, petit mot, durée, mot de passe. Effacés du serveur à l'expiration.
- **File-moi** : un lien public où n'importe qui dépose des fichiers, sans compte, directement dans un dossier choisi (taille maximale, durée, sans voir les dépôts des autres).
- **Refiler à** : un clic (ou un glisser) sur une personne ou un groupe lui partage le lot, visible dans ses « Partagés avec moi » ; un contact sans compte reçoit un lien.
- **Pages publiques** soignées (`/r`, `/t`, `/d`), historique « Refilé récemment » avec vues et téléchargements comptés.
- **Palette de commandes** (`Ctrl K`) et raccourcis partout (`?` pour la liste), navigation par lettre dans la liste comme dans l'Explorateur Windows.
- **Administration** (`/admin`, administrateurs seulement) : comptes (création avec mot de passe provisoire à changer à la première connexion, rôle, quota, désactivation, nouveau mot de passe, retrait de la double authentification), groupes et membres, matrice des droits par dossier (héritage visible, refus explicite, vérification des droits d'une personne), racines et espace disque, journal d'activité filtrable (type, personne, visiteurs, texte).
- **Journal complet** : connexions, consultations, téléchargements, actions sur les fichiers, partages, dépôts et changements d'administration, gardés un an.
- Thème clair et sombre, mouvement réduit respecté, vol en arc vers le comptoir, interface mobile (le comptoir devient une feuille, appui long pour le menu d'un élément).

## Sécurité

- Aucun accès hors des racines déclarées : chemins normalisés puis résolus (`realpath`), liens symboliques suivis seulement s'ils restent dans la racine, noms malveillants refusés. Couvert par des tests automatisés.
- Un fichier n'est jamais interprété par le navigateur : liste blanche de types affichables, `Content-Disposition: attachment` pour le reste, `X-Content-Type-Options: nosniff`, CSP `sandbox` sur les contenus.
- En-têtes stricts sur l'application (CSP sans script ni style en ligne, `frame-ancestors 'none'`, HSTS en https), limitation de débit sur la connexion et l'installation.
- Ce qu'un compte n'a pas le droit de voir répond 404, comme s'il n'existait pas. Les routes d'administration aussi, pour qui n'est pas administrateur.
- Administration : un administrateur ne peut ni se rétrograder, ni se désactiver, ni se supprimer, et il reste toujours un administrateur actif. Désactiver un compte ou changer son mot de passe ferme ses sessions ; ses liens sont révoqués.
- Envois : session et jeton CSRF exigés, un envoi n'est accessible qu'à son auteur, droits, nom, taille et quota vérifiés à la création puis à la fin. Les fichiers en cours (`.refile-envois`) et la corbeille (`.refile-corbeille`) sont invisibles et inaccessibles.
- Partages : jetons aléatoires de 128 bits (seule leur empreinte sert à les retrouver), mot de passe Argon2id et cookie d'accès signé lié au partage, limitation de débit sur les routes publiques (10 essais de mot de passe par quart d'heure), `noindex` et `Referrer-Policy: no-referrer`. Les visiteurs d'un File-moi ne voient que leurs propres envois. Purge automatique des transferts expirés.

## Variables d'environnement

Toutes sont décrites dans [`.env.example`](.env.example). Les principales :

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `SESSION_SECRET` | Signature des sessions, chiffrement des secrets TOTP. **Obligatoire**, 32 caractères au moins. | aucun |
| `REFILE_RACINES` | Dossiers exposés : `Nom:/chemin[:ro\|rw];…` | aucun |
| `REFILE_URL_PUBLIQUE` | Adresse publique, sans `/` final (https active `Secure` et HSTS). Sert aussi aux liens de partage. | `http://127.0.0.1:<PORT>` |
| `REFILE_DERRIERE_PROXY` | `true` derrière Zoraxy (adresse IP lue dans `X-Forwarded-For`). | `false` |
| `REFILE_DOSSIER_DONNEES` | Base SQLite et cache des miniatures (le seul dossier à sauvegarder). | `data` (`/data` dans Docker) |
| `REFILE_NOM_SERVEUR` | Nom affiché dans l'interface. | `LaTour` |
| `REFILE_CODE_INSTALLATION` | Code du premier lancement hors réseau local (sinon généré). | aléatoire |
| `REFILE_CONNEXION_ESSAIS` / `REFILE_CONNEXION_BLOCAGE_MINUTES` | Blocage après échecs de connexion. | `5` / `15` |
| `REFILE_INDEX_MINUTES` | Rythme de réindexation de la recherche (0 = au démarrage seulement). | `60` |
| `REFILE_MONTRER_CACHES` | Afficher les fichiers cachés (`.nom`). | `false` |
| `REFILE_CORBEILLE_JOURS` | Jours avant que la corbeille se vide d'elle-même. | `30` |
| `REFILE_ENVOI_MORCEAU_MO` | Taille des morceaux d'un envoi (Mo). | `8` |
| `REFILE_ENVOI_TAILLE_MAX_MO` | Taille maximale d'un fichier envoyé (Mo, 0 = sans limite). | `0` |
| `REFILE_QUOTA_DEFAUT_GO` | Quota des comptes non administrateurs (Go, 0 = sans limite). | `0` |
| `REFILE_TRANSFERT_JOURS` / `REFILE_TRANSFERT_JOURS_MAX` | Durée par défaut et maximale d'un transfert (jours). | `7` / `30` |
| `REFILE_DEBIT_PUBLIC` | Requêtes par minute et par IP sur les pages publiques. | `120` |
| `REFILE_SMTP_URL` / `REFILE_SMTP_EXPEDITEUR` | Envoi des e-mails (`smtps://…`) et expéditeur. Vide = pas d'e-mail. | vide |
| `REFILE_FFMPEG` / `REFILE_FFPROBE` | Programmes ffmpeg (images des vidéos, son converti). `non` = désactivé. | `ffmpeg` / `ffprobe` |
| `REFILE_CONVERSIONS_MAX` | Lectures vidéo converties en même temps. | `3` |
| `SESSION_DUREE_JOURS` | Durée d'une session « Rester connecté ». | `30` |
| `REFILE_JOURNAL` | Niveau des journaux : `debug`, `info`, `avertissement`, `erreur`. | `info` |
| `PUID` / `PGID` | Utilisateur du conteneur (Unraid : `99` / `100`). | `1000` / `1000` |

## Installation sur Unraid (une seule fois)

L'image `ghcr.io/fytroz/refile/refile` est construite par GitHub Actions à chaque push sur `main`, puis Watchtower la met à jour automatiquement. L'installation initiale se fait une fois :

1. **Accès au registre** : l'hôte est déjà authentifié sur `ghcr.io` (jeton `read:packages`). Sinon : `echo <JETON> | docker login ghcr.io -u fytroz --password-stdin`.
2. **Dossier de données** : `/mnt/user/appdata/refile` (créé automatiquement au premier démarrage).
3. **Stack** : dans Compose Manager, créer une stack `refile` avec le contenu de [`docker-compose.yml`](docker-compose.yml). Adapter les lignes de volumes `/mnt/user/<partage>:/srv/<partage>:ro` aux partages réels ; retirer `:ro` (et déclarer `:rw` dans `REFILE_RACINES`) pour les partages où l'on peut envoyer et modifier.
4. **Fichier `.env` de la stack** (à partir de `.env.example`) :
   ```env
   SESSION_SECRET=<64 caractères hexadécimaux>
   REFILE_URL_PUBLIQUE=https://refile.<votre-domaine>
   REFILE_RACINES=Documents:/srv/Documents:ro;Photos:/srv/Photos:ro;Médias:/srv/Medias:ro
   ```
   Générer le secret avec `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` ou `openssl rand -hex 32`.
5. **Zoraxy** : un hôte proxy `refile.<votre-domaine>` vers `http://<ip-de-LaTour>:3053`, avec HTTPS.
6. **Démarrer la stack**, puis ouvrir l'adresse depuis le réseau local : l'écran « Premier lancement » crée le compte administrateur. Depuis l'extérieur, le code d'installation affiché dans les journaux du conteneur est demandé.

Ensuite, tout passe par un push sur `main` : le workflow vérifie (lint, tests, build), calcule la version d'après les Gitmojis, publie l'image (`latest`, `X.Y.Z`, `sha-<commit>`) et la release GitHub ; Watchtower fait le reste.

## Développement

Prérequis : Node.js 22 ou plus récent.

```sh
npm install
cp .env.example .env          # renseigner SESSION_SECRET et REFILE_RACINES
npm run dev                   # serveur sur http://127.0.0.1:3000 (redémarre à chaque modification)
npm run dev:client            # interface avec rechargement à chaud sur http://127.0.0.1:5173
```

| Commande | Rôle |
| --- | --- |
| `npm run build` | Compile l'interface dans `dist/client` (fichiers précompressés brotli et gzip). |
| `npm start` | Lance le serveur, qui sert aussi l'interface compilée. |
| `npm test` | Tests (`node --test`) : confinement des chemins, droits, sécurité HTTP, explorateur. |
| `npm run lint` | ESLint et `svelte-check`. |
| `docker compose -f docker-compose.dev.yml up -d --build` | Construit et lance l'image localement (racine d'essai `./exemples`). |

Après `npm run build`, relancer le serveur : il recense les fichiers de l'interface au démarrage.

### Architecture

- **Serveur** : Node.js 22, Express 5 (ESM), SQLite (`better-sqlite3`, FTS5), `argon2`, `sharp` pour les miniatures, `archiver` pour les zip, serveur tus maison pour les envois (droits, CSRF et quotas sous contrôle).
- **Interface** : Svelte 5 et Vite, servie en statique par Express ; polices Figtree et Cascadia Mono auto-hébergées.
- **Conteneur** : `node:22-bookworm-slim`, `tini` et `gosu`, utilisateur non root, `HEALTHCHECK` sur `/api/sante`.

La maquette de référence est dans `maquettes/09-comptoir/` et le plan technique dans `docs/plan-technique.md`.
