# Refile : plan technique (phase 2)

Maquette retenue : **09 « Le Comptoir »** (`maquettes/09-comptoir/`). Le signe (feuille posée sur un comptoir, carré sarcelle) et le wordmark « Re:File » sont conservés tels quels.

Versions vérifiées sur npm le 11/12/2026.

## 1. Stack

| Couche | Choix | Pourquoi |
| --- | --- | --- |
| Serveur | Node 22, Express 5.3 (ESM) | Comme Quitus et SpotyMation. |
| Base | SQLite via better-sqlite3 13.2, mode WAL, FTS5 | FTS5 testé avec `remove_diacritics` : « noel » trouve « Noël ». |
| Mots de passe | argon2 0.45 (argon2id) | Demandé. Module natif, compilé dans l'étape `dependances` comme Quitus. |
| 2FA | otplib 13.6 (TOTP) | Secret chiffré en AES-256-GCM, clé dérivée de `SESSION_SECRET` (HKDF). |
| En-têtes, débit | helmet 9, express-rate-limit 8.7 | CSP stricte, limitation des routes publiques et de la connexion. |
| Upload | Protocole tus : @tus/server 2.4 + @tus/file-store 2.1, client tus-js-client 4.3 | Morceaux de 8 Mo (réglable) pour passer sous la limite du reverse proxy, reprise après coupure standard. |
| Miniatures | sharp 0.35 → WebP, cache disque | Binaires précompilés linux-x64. |
| Zip | archiver 8, en flux, sans compression pour les médias | Pas de fichier temporaire, zip64 au-delà de 4 Go. |
| Aperçus | pdfjs-dist 6.5, marked 18 + DOMPurify 3.5, highlight.js 11 | Chargés à la demande (import dynamique), servis par Refile, compatibles CSP. |
| E-mail | nodemailer 10 (optionnel) | Pour « refiler » à une personne sans compte. Sans SMTP, on copie le lien. |
| Front | **Svelte 5.60 + Vite 8.4**, JavaScript + JSDoc vérifié par svelte-check | Voir ci-dessous. |
| Polices | woff2 auto-hébergées via Fontsource | Voir ci-dessous. |
| Qualité | ESLint 10 + eslint-plugin-svelte, `node --test` | Tests sans dépendance, comme SpotyMation. |

**Svelte plutôt que React (SpotyMation) ou vanilla (la maquette).** La maquette fait 210 Ko de JS vanilla, et son état est partagé de partout : sélection, comptoir, toasts « Annuler », palette. Les stores et la réactivité de Svelte le portent proprement. `crossfade`, `flip` et `spring` font nativement le vol en arc vers le comptoir et l'empilement à ressort. Le code compilé est petit, ce qui aide à viser Lighthouse ≥ 90. React aurait été cohérent avec SpotyMation, mais il pèse plus lourd et n'a pas ces animations intégrées.

**Polices.** La maquette utilise Candara et Segoe UI, des polices Microsoft qui ne peuvent pas être auto-hébergées. Je propose de les remplacer :
* **Figtree Variable** (`@fontsource-variable/figtree`, licence OFL) pour l'interface et les titres. Elle est humaniste et chaleureuse, proche de l'esprit de la maquette.
* **Cascadia Mono** (`@fontsource-variable/cascadia-mono`, OFL) pour les tailles, les chemins et les raccourcis.

Les deux sont réduites au sous-ensemble latin, en woff2.

## 2. Arborescence

```
Refile/
├── src/                          serveur Express (ESM)
│   ├── serveur.js                démarrage, arrêt propre (SIGTERM → fermeture SQLite)
│   ├── app.js                    assemblage Express (testable sans écouter de port)
│   ├── config.js                 lecture et validation des variables d'environnement
│   ├── base/                     connexion SQLite, migrations/NNN-*.sql, requêtes
│   ├── securite/                 chemins.js (confinement aux racines), csrf.js, entetes.js,
│   │                             limites.js, mots-de-passe.js, totp.js, jetons.js
│   ├── services/                 droits.js, index-fichiers.js (FTS5), miniatures.js, zip.js,
│   │                             corbeille.js, purge.js, journal.js, courriel.js, televersement.js
│   └── routes/                   auth, installation, fichiers, apercus, comptoir, partages,
│                                 transferts, demandes, admin, publiques, sante
├── client/                       Svelte + Vite
│   ├── index.html                application (connexion, explorateur, comptoir, admin)
│   ├── public.html               pages publiques (téléchargement, dépôt), bundle séparé et léger
│   └── src/
│       ├── app/                  écrans : Connexion, Installation, Explorateur, Admin…
│       ├── public/               PageTelechargement, PageDepot
│       ├── composants/           Comptoir, RangeeRefiler, ListeVirtuelle, Palette, Toasts,
│       │                         MenuContextuel, Apercu, QR, Progression…
│       ├── lib/                  api.js (fetch + CSRF), raccourcis.js, glisser.js, format.js
│       └── styles/               jetons.css (couleurs, rayons, ressorts de la maquette)
├── test/                         *.test.js (node --test) : sécurité, droits, partages, uploads
├── maquettes/                    phase 1 (ignorées par la CI)
├── docs/plan-technique.md
├── Dockerfile, docker-entrypoint.sh, .dockerignore
├── docker-compose.yml            Unraid (image GHCR)  ┐ selon votre réponse sur la
├── docker-compose.dev.yml        dev local (build)    ┘ convention, voir § 6
├── .env.example, .github/workflows/publier.yml
├── README.md, CLAUDE.md
└── package.json                  un seul package (serveur + client), comme SpotyMation
```

Données dans `/data` : `refile.db`, `miniatures/`, `transferts/<id>/`, `televersements/` (morceaux tus en cours).
La corbeille d'une racine est un dossier caché `.refile-corbeille/` à sa racine. Supprimer devient un simple renommage sur le même disque : instantané, et restaurable.

## 3. Schéma de la base

```sql
utilisateurs (id, identifiant UNIQUE, nom, email, hash_mdp, role CHECK(role IN ('admin','utilisateur','invite')),
              totp_secret_chiffre, totp_actif, quota_octets NULL, actif, cree_le, derniere_connexion)
sessions     (id_hash PK, utilisateur_id → utilisateurs, cree_le, expire_le, ip, agent, totp_valide)
tentatives   (cle PK /* ip ou identifiant */, nombre, premiere, bloque_jusqua)
groupes      (id, nom UNIQUE, description, couleur)
membres      (groupe_id → groupes, utilisateur_id → utilisateurs, PK(groupe_id, utilisateur_id))
droits       (id, racine, chemin, sujet_type CHECK IN ('utilisateur','groupe'), sujet_id,
              lire, ecrire, supprimer, partager, UNIQUE(racine, chemin, sujet_type, sujet_id))

partages     (id, jeton UNIQUE /* 128 bits base64url */, type CHECK IN ('lien','transfert','depot'),
              titre, message, auteur_id, cree_le, expire_le NULL, hash_mdp NULL,
              max_telechargements NULL, telechargements, vues, revoque_le NULL,
              -- dépôt (File-moi) :
              depot_racine, depot_chemin, depot_taille_max)
partage_elements (partage_id → partages, ordre, racine, chemin)          -- lien : fichiers et dossiers du serveur, de dossiers différents (comptoir)
transfert_fichiers (id, partage_id → partages, nom, taille, stockage, tus_id, termine)
destinataires (partage_id → partages, email, envoye_le, ouvert_le)

comptoir     (utilisateur_id, racine, chemin, ajoute_le, PK(utilisateur_id, racine, chemin))   -- le comptoir suit l'utilisateur d'un appareil à l'autre
contacts     (utilisateur_id, email, nom, dernier_usage)                                    -- personnes sans compte de la rangée « Refiler à »
corbeille    (id, racine, chemin_origine, chemin_corbeille, taille, supprime_par, supprime_le)
index_fichiers   (racine, chemin, nom, parent, type, taille, modifie, PK(racine, chemin))
index_recherche  USING fts5(nom, chemin, content='index_fichiers', tokenize='unicode61 remove_diacritics 2')
journal      (id, quand, utilisateur_id NULL, ip, action, racine, chemin, partage_id NULL, detail_json)
parametres   (cle PK, valeur)                                                               -- installation terminée, version du schéma
```

L'usage du quota est calculé à partir de `transfert_fichiers` et des uploads de l'utilisateur dans les racines, consignés dans `journal`.

## 4. Modèle de droits

1. **Racines.** Elles sont déclarées par variable, par exemple :
   ```
   REFILE_RACINES=Documents:/srv/documents:rw;Photos:/srv/photos:rw;Médias:/srv/medias:ro
   ```
   Une racine `ro` plafonne `écrire` et `supprimer` à faux pour tout le monde, admin compris. En plus, le compose la monte en `:ro` (double barrière).
2. **Admin** : tous les droits, plus l'administration.
3. **Règle applicable** : la règle la plus proche du chemin l'emporte (chemin le plus long). Une règle sur `/photos` vaut pour tout le sous-arbre, sauf si une règle plus profonde la remplace. L'interface affiche « hérité de /photos ».
4. **Au même niveau** : une règle sur l'utilisateur prime sur celles de ses groupes. Entre plusieurs groupes, les droits s'additionnent (OU).
5. **Cohérence** : `partager`, `écrire` et `supprimer` impliquent `lire`, et l'interface le garantit.
6. **Traversée** : un dossier sans droit `lire` reste visible en lecture de nom seulement s'il mène à un sous-dossier autorisé. On peut ainsi descendre jusqu'à `/photos/2026/Noël en famille`.
7. **Rôles** :
   * `utilisateur` : agit selon ses règles et peut créer des liens, des transferts et des demandes dans la limite de son quota.
   * `invite` : n'agit que selon ses règles. Il ne crée ni lien public, ni transfert, ni demande, et ne voit pas la rangée « Refiler à ».
8. **Partages** : un lien donne accès en lecture aux seuls éléments listés, même si les droits de l'auteur changent ensuite. Le lien est révoqué automatiquement si l'auteur perd `partager` ou est désactivé.
9. **Confinement des chemins** (couvert par les tests) :
   * le chemin est normalisé ;
   * `realpath` est appliqué, puis le résultat doit commencer par le `realpath` de la racine ;
   * un lien symbolique qui sort de la racine est refusé ;
   * les noms contenant `/`, `\`, `..`, NUL ou des caractères de contrôle, ou réservés Windows, sont refusés ;
   * aucun chemin absolu n'est accepté venant du client (seulement `racine` + chemin relatif).

## 5. Découpage en lots

Chaque lot se termine par des commits poussés et un rapport.

| Lot | Contenu |
| --- | --- |
| **1. Socle** | Squelette serveur et client, configuration, migrations. Dockerfile, entrypoint, compose, `.env.example`, workflow de publication, README. Assistant de premier lancement (compte admin). Connexion : argon2, cookie de session httpOnly, Secure et SameSite=Lax, CSRF, limitation des tentatives, TOTP optionnel. En-têtes et CSP. Explorateur en **lecture seule** : liste et grille virtualisées, fil d'Ariane, tri, recherche FTS5, sélection multiple, menu contextuel, aperçus (images et miniatures, vidéo et audio en Range, PDF, texte, code, markdown), zip en flux. Palette Ctrl+K et raccourcis. Comptoir avec « Télécharger en zip ». Tests de confinement. |
| **2. Fichiers et droits** | Renommer, déplacer, copier, nouveau dossier, corbeille avec « Annuler ». Upload dans un dossier par tus (glisser depuis le bureau). Moteur de droits avec héritage, appliqué à chaque route. Quotas. Comptoir : déplacer et copier. Tests des droits. |
| **3. Partages et transferts** | Liens de partage (un ou plusieurs éléments, expiration, mot de passe, nombre maximum de téléchargements, révocation, QR). Transferts façon WeTransfer (tus, reprise). Demandes « File-moi ». Rangée « Refiler à » (utilisateurs, groupes, e-mail optionnel). Pages publiques. Purge automatique. Compteurs. Limitation de débit des routes publiques. Tests des jetons et des pages publiques. |
| **4. Admin et finitions** | Administration (utilisateurs, groupes, matrice des droits, racines, journal filtrable). Journal d'activité complet. Animations de la maquette (vol en arc, ressorts, View Transitions), `prefers-reduced-motion`, états vides. Mobile (feuille du comptoir, appui long). Mesures Lighthouse sur l'explorateur et la page publique. |

## 6. Divergences entre le prompt et vos conventions

À trancher avant le lot 1. Ma recommandation est en gras.

1. **Versionnage.**
   * Vos apps : `#minor` ou `#major` dans le message, `npm version`, puis un commit « Version X [skip ci] » repoussé sur `main`.
   * Le prompt : version calculée à partir des Gitmojis depuis le dernier tag (💥 / `:boom:` = majeure, ✨ / `:sparkles:` = mineure, sinon correctif), tag et Release.
   * **Je recommande le prompt, sans commit de version** : la version vit dans le tag et est injectée dans l'image au build (`REFILE_VERSION`). Pas de commit robot sur `main`.
2. **Fichiers compose.**
   * Vos apps : `docker-compose.yml` construit en local, `docker-compose.unraid.yml` tire l'image.
   * Le prompt : `docker-compose.yml` pour Unraid, `docker-compose.dev.yml` pour le dev.
   * **Je recommande le prompt** (c'est votre demande la plus récente).
3. **Tags d'image.**
   * Vos apps : `latest` et `X.Y.Z`.
   * Le prompt : en plus `sha-<court>` et un cache de build (`type=gha`).
   * **J'ajoute les deux**, sans effet sur Watchtower.
4. **Noms des variables.**
   * Le prompt : `PUBLIC_URL`.
   * Vos apps : variables préfixées et en français.
   * **Je recommande `REFILE_URL_PUBLIQUE`**, et `SESSION_SECRET` garde son nom comme ailleurs.

Le reste suit vos conventions sans conflit :
* image privée `ghcr.io/fytroz/refile/refile` ;
* label Watchtower ;
* PUID/PGID 99/100 via `gosu` ;
* port 3053 ;
* volume `/mnt/user/appdata/refile:/data` ;
* `REFILE_DERRIERE_PROXY=1` pour Zoraxy.

Watchtower tirera l'image privée avec le même `docker login ghcr.io` que Quitus et SpotyMation, à condition que ce jeton ait `read:packages` sur tous vos paquets. C'est le cas d'un jeton classique.
