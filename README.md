# Re:File

Explorateur de fichiers auto-hébergé pour le serveur Unraid « LaTour » : parcourir les partages depuis un navigateur, régler qui voit quoi, et refiler des fichiers à d'autres personnes, façon WeTransfer. Interface en français, pensée pour le clavier comme pour le téléphone.

Le principe : **le comptoir**. On y pose des fichiers venus de n'importe quel dossier, il suit le compte d'un appareil à l'autre, puis on en fait quelque chose d'un seul geste (aujourd'hui : un zip ; bientôt : un lien de partage ou un transfert).

## Fonctionnalités

Disponibles (version 0.1) :

- **Premier lancement guidé** : création du compte administrateur depuis le réseau local, ou avec un code affiché dans les journaux du conteneur.
- **Connexion** : mots de passe Argon2id, cookie de session `HttpOnly` / `SameSite=Lax` (et `Secure` en https), protection CSRF, blocage après plusieurs échecs, double authentification TOTP facultative (QR code, protection contre le rejeu).
- **Explorateur en lecture** : liste et grille virtualisées (des milliers de fichiers sans ralentir), fil d'Ariane, tri, sélection multiple (clic, Ctrl, Maj, cases), menu contextuel, adresses partageables (`/f/<lieu>/<chemin>`), bouton Précédent du navigateur.
- **Recherche** instantanée dans tous les lieux (index SQLite FTS5, insensible aux accents), filtrée par les droits.
- **Aperçus** : images (miniatures WebP mises en cache), vidéo et audio en streaming (requêtes Range), PDF (pdf.js), texte, code coloré, Markdown nettoyé.
- **Comptoir** : poser au clavier (`C`), au glisser-déposer ou depuis le menu ; retrouver l'origine d'un fichier ; **télécharger en zip** à la volée, sans fichier temporaire.
- **Palette de commandes** (`Ctrl K`) et raccourcis partout (`?` pour la liste).
- Thème clair et sombre, mouvement réduit respecté, interface mobile (le comptoir devient une feuille).

Prévu ensuite : envoi de fichiers et gestion (lot 2), liens de partage, transferts et dépôts publics (lot 3), administration des comptes, groupes et droits par dossier (lot 4).

## Sécurité

- Aucun accès hors des racines déclarées : chemins normalisés puis résolus (`realpath`), liens symboliques suivis seulement s'ils restent dans la racine, noms malveillants refusés. Couvert par des tests automatisés.
- Un fichier n'est jamais interprété par le navigateur : liste blanche de types affichables, `Content-Disposition: attachment` pour le reste, `X-Content-Type-Options: nosniff`, CSP `sandbox` sur les contenus.
- En-têtes stricts sur l'application (CSP sans script ni style en ligne, `frame-ancestors 'none'`, HSTS en https), limitation de débit sur la connexion et l'installation.
- Ce qu'un compte n'a pas le droit de voir répond 404, comme s'il n'existait pas.

## Variables d'environnement

Toutes sont décrites dans [`.env.example`](.env.example). Les principales :

| Variable | Rôle | Défaut |
| --- | --- | --- |
| `SESSION_SECRET` | Signature des sessions, chiffrement des secrets TOTP. **Obligatoire**, 32 caractères au moins. | aucun |
| `REFILE_RACINES` | Dossiers exposés : `Nom:/chemin[:ro\|rw];…` | aucun |
| `REFILE_URL_PUBLIQUE` | Adresse publique, sans `/` final (https active `Secure` et HSTS). | `http://127.0.0.1:3000` |
| `REFILE_DERRIERE_PROXY` | `true` derrière Zoraxy (adresse IP lue dans `X-Forwarded-For`). | `false` |
| `REFILE_DOSSIER_DONNEES` | Base SQLite et cache des miniatures (le seul dossier à sauvegarder). | `data` (`/data` dans Docker) |
| `REFILE_NOM_SERVEUR` | Nom affiché dans l'interface. | `LaTour` |
| `REFILE_CODE_INSTALLATION` | Code du premier lancement hors réseau local (sinon généré). | aléatoire |
| `REFILE_CONNEXION_ESSAIS` / `REFILE_CONNEXION_BLOCAGE_MINUTES` | Blocage après échecs de connexion. | `5` / `15` |
| `REFILE_INDEX_MINUTES` | Rythme de réindexation de la recherche (0 = au démarrage seulement). | `60` |
| `REFILE_MONTRER_CACHES` | Afficher les fichiers cachés (`.nom`). | `false` |
| `SESSION_DUREE_JOURS` | Durée d'une session « Rester connecté ». | `30` |
| `REFILE_JOURNAL` | Niveau des journaux : `debug`, `info`, `avertissement`, `erreur`. | `info` |
| `PUID` / `PGID` | Utilisateur du conteneur (Unraid : `99` / `100`). | `1000` / `1000` |

## Installation sur Unraid (une seule fois)

L'image `ghcr.io/fytroz/refile/refile` est construite par GitHub Actions à chaque push sur `main`, puis Watchtower la met à jour automatiquement. L'installation initiale se fait une fois :

1. **Accès au registre** : l'hôte est déjà authentifié sur `ghcr.io` (jeton `read:packages`). Sinon : `echo <JETON> | docker login ghcr.io -u fytroz --password-stdin`.
2. **Dossier de données** : `/mnt/user/appdata/refile` (créé automatiquement au premier démarrage).
3. **Stack** : dans Compose Manager, créer une stack `refile` avec le contenu de [`docker-compose.yml`](docker-compose.yml). Adapter les lignes de volumes `/mnt/user/<partage>:/srv/<partage>:ro` aux partages réels.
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

- **Serveur** : Node.js 22, Express 5 (ESM), SQLite (`better-sqlite3`, FTS5), `argon2`, `sharp` pour les miniatures, `archiver` pour les zip.
- **Interface** : Svelte 5 et Vite, servie en statique par Express ; polices Figtree et Cascadia Mono auto-hébergées.
- **Conteneur** : `node:22-bookworm-slim`, `tini` et `gosu`, utilisateur non root, `HEALTHCHECK` sur `/api/sante`.

La maquette de référence est dans `maquettes/09-comptoir/` et le plan technique dans `docs/plan-technique.md`.
