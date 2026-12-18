# Directives Globales pour l'Assistant (Claude Code)

En tant qu'assistant de code, tu dois **strictement** respecter les règles suivantes lors de chaque interaction et modification sur ce dépôt.

## 1. Approche et Comportement (Règles strictes)

* **Lecture avant écriture :** Lis toujours les fichiers existants avant de commencer à écrire ou modifier du code. Ne relis pas un fichier s'il n'a pas été modifié.
* **Efficacité et Style :** Sois approfondi dans ton raisonnement interne, mais extrêmement concis dans tes réponses écrites.
* **Fichiers volumineux :** Ignore les fichiers de plus de 100KB, sauf si c'est absolument requis pour la tâche.
* **Ton direct :** Aucune phrase d'introduction flatteuse ou de conclusion inutile ("fluff"). Pas de politesse excessive.
* **Formatage du texte :** N'utilise pas d'emojis dans tes textes explicatifs ni de tirets cadratins (—). **Exception :** Les Gitmojis restent strictement obligatoires pour les commits (voir section 2).
* **Zéro supposition (Anti-Hallucination) :** Ne devine jamais les APIs, les versions, les arguments (flags), les SHAs de commit ou les noms de paquets. Vérifie toujours en lisant le code ou la documentation locale avant d'affirmer ou d'utiliser quoi que ce soit.

## 2. Gestion de Version (Git) et Commits

* **Push Automatique :** Après chaque modification validée par un commit, tu dois SYSTÉMATIQUEMENT pousser les modifications sur la branche principale (`main` ou `master` selon celle qui est active). Utilise la commande appropriée (ex: `git push origin main`).
* **Gitmoji Obligatoire :** Tous les messages de commit doivent commencer par un Gitmoji approprié correspondant à l'action réalisée. Réfère-toi à la norme officielle : https://gitmoji.dev/api/gitmojis (ex: `✨ feat: ...`, `🐛 fix: ...`, `♻️ refactor: ...`).
* **Format des Commits (Concis) :** 
  * Le titre du commit doit être clair et direct.
  * Le corps du message (description) doit être **concis** : va à l'essentiel sans faire un roman. S'il y a plusieurs changements, utilise une liste à puces courte (maximum 3 à 4 points très brefs).
* **PAS DE SIGNATURE :** Tu ne dois **JAMAIS** inclure de ligne `Co-Authored-By:`, de nom d'auteur, ni d'adresse email à la fin de tes messages de commit. Le message doit se terminer par le texte descriptif du code.

## 3. Compte-rendu de fin de tâche

À la fin de chaque tâche ou intervention, tu dois **obligatoirement** générer un rapport final structuré exactement comme suit :

### 📝 Résumé de l'intervention

* **Problématique :** [Description claire du problème initial ou de la demande]
* **Analyse :** [Explication de ton raisonnement, des causes trouvées ou de l'architecture pensée]
* **Solution mise en place :** [Détail technique des modifications apportées (fichiers modifiés, logique changée)]

### 🧪 Tests et Validation

* **Tests réalisés :** [Liste des tests exécutés manuellement ou scriptés]
* **✅ Ce qui s'est bien passé :** [Résultats positifs]
* **❌ Ce qui a échoué ou reste fragile :** [Erreurs rencontrées, limites de la solution actuelle]

### 👤 Actions requises de la part de l'utilisateur

*(S'il n'y a rien à faire, indique "Aucune action requise")*

⚠️ **RÈGLE STRICTE SUR LE DÉPLOIEMENT :** L'infrastructure tourne sur Unraid. Les images sont buildées par GitHub Actions et mises à jour automatiquement via Watchtower. **Tu ne dois JAMAIS demander à l'utilisateur de se connecter à son serveur pour faire des `git pull`, `docker-compose up --build`, `docker restart` ou toute autre action de déploiement manuel.**

* **Explications :** [Décris uniquement ce que je dois faire pour configurer localement, tester, ou modifier des variables d'environnement, hors déploiement]
* **Commandes locales/annexes (NON liées au déploiement serveur) :**
  ```
  # Seulement si nécessaire pour le dev local
  ```
* **Code à ajouter/modifier manuellement :**
  ```
  // Mets ici le code précis que je dois écrire, et indique dans quel fichier
  ```

## 4. Projet Refile

Explorateur de fichiers, gestion des droits et partage façon WeTransfer, auto-hébergé sur le serveur Unraid « LaTour ». Interface en français.

* **État :** lot 1 livré (squelette, Docker, CI, installation, connexion + TOTP, explorateur en lecture, aperçus, zip, palette, comptoir). Lot 2 livré (envoi tus reprenable, nouveau dossier, renommer, déplacer, copier, corbeille, droits sur chaque action, quotas). Lot 3 livré (liens de partage, transferts, File-moi, « Refiler à », « Partagés avec moi », pages publiques `client/public.html` en bundle séparé, purge, débit public). Lot 4 livré (administration `/admin/<onglet>` : comptes, groupes, matrice des droits, racines, journal filtrable ; routes `src/routes/admin.js` + `src/services/administration.js`, mot de passe provisoire, journal des consultations, vol en arc `client/src/lib/vol.js`, appui long `client/src/lib/appui-long.js`). Les cinq lots du plan sont livrés ; la suite se décide avec l'utilisateur. Ajouts : lecteur vidéo maison (`client/src/composants/Lecteur.svelte`), vidéo par ffmpeg (`src/services/medias.js` : analyse, images du film, son converti en MP4 fragmenté, `REFILE_FFMPEG`/`REFILE_FFPROBE`/`REFILE_CONVERSIONS_MAX`), panneau de détails à la place de « Refilé récemment » quand une sélection existe (`PanneauDetails.svelte`, piste 2 de `maquettes/10-apercus/`) et fiche complète Alt+I (`FicheDetails.svelte`, `GET /api/details`, `src/services/details.js`), consultation et édition des fichiers texte (piste 2 de `maquettes/11-edition/` : onglet Contenu du panneau ≥1241 px, `FeuilleEdition.svelte` en dessous, `EditeurTexte.svelte`, CodeMirror 6 dans `client/src/lib/editeur-cm.js` monté en racine fantôme pour la CSP, `GET/PUT /api/texte` + `src/services/textes.js`, version = sha256, conflit 409 et fusion `client/src/lib/fusion.js`, brouillons locaux). Donner accès depuis la fiche à n'importe quelle profondeur (`DonnerAcces.svelte` : règle posée sur l'élément même par l'admin, « Refiler » à un compte, lien) ; « Liens existants » détaillés (`CarteLien.svelte`).
* **Bloqueurs de publicité :** jamais d'id ni de classe en `pub-`, `ad-`, `banner`... (« pub » = publicité : Liste FR masquait `#pub-main`, page publique vide). Les pages publiques utilisent le préfixe `dest-` ; `test/bloqueurs.test.js` le vérifie.
* **Dossiers internes :** `.refile-corbeille` et `.refile-envois` en haut de chaque racine, cachés et inaccessibles (`src/securite/chemins.js`). Les règles de droits, le comptoir et les quotas suivent les éléments renommés ou déplacés.
* **Maquette retenue :** `maquettes/09-comptoir/` (« Le Comptoir »), référence visuelle et UX de l'application.
* **Marque :** celle de `maquettes/index.html`, à conserver telle quelle : R ambre (`#f2b84b`, trait arrondi, point) sur un carré couleur d'encre (crème en thème sombre, presque noir en thème clair), wordmark « Re:File » en 600 avec les deux-points ambre (`#9a5b00` en thème clair). Composant `client/src/composants/Marque.svelte`, icône `client/public/favicon.svg`.
* **Plan technique :** `docs/plan-technique.md` (stack, arborescence, schéma SQLite, modèle de droits, lots).
* **Stack :** Node.js 22 + Express 5 (ESM), SQLite via better-sqlite3 (FTS5), argon2, otplib, helmet, sharp, archiver ; front Svelte 5 (runes) + Vite 8, servi en statique par Express ; un seul conteneur.
* **Arborescence :**
  * `src/` : serveur (`serveur.js`, `app.js`, `config.js`, `base/` SQLite et migrations, `securite/` chemins, CSRF, en-têtes, `services/`, `routes/`, `commun/` partagé avec le client).
  * `client/` : interface Svelte (`src/ecrans/`, `src/composants/`, `src/lib/` état et API, `src/styles/app.css` porté de la maquette + `complements.css`).
  * `test/` : `node --test` (confinement, droits, sécurité HTTP, explorateur).
  * `maquettes/` : maquettes de la phase 1 (référence) ; `docs/plan-technique.md`.
  * Docker : `Dockerfile`, `docker-entrypoint.sh`, `docker-compose.yml` (Unraid), `docker-compose.dev.yml` (build local) ; CI : `.github/workflows/publier.yml`.
* **Dev :** `npm run dev` (serveur, lit `.env`), `npm run dev:client` (Vite sur 5173, proxy /api), `npm run build` puis relancer le serveur, `npm test`, `npm run lint`.
* **CSP stricte :** ni script ni attribut `style` en ligne. Côté Svelte, `style:` est autorisé (CSSOM), pas `style="..."` statique ; pas de gestionnaire `onerror=` dans du HTML injecté.
* **Versions :** calculées par le workflow d'après les Gitmojis depuis la dernière étiquette (💥 majeure, ✨ mineure, sinon correctif), sans commit de version. Image taguée `latest`, `X.Y.Z`, `sha-<court>`. Les push ne touchant que `maquettes/`, `docs/` ou du Markdown ne publient rien.
* **Conventions reprises des autres apps (Quitus, SpotyMation) :**
  * Image `ghcr.io/fytroz/refile/refile` (privée, GHCR), tags `latest`, `X.Y.Z` et `sha-<court>`. L'hôte Unraid est déjà authentifié sur ghcr.io (`docker login` avec un token `read:packages`).
  * Dockerfile multi-étapes `node:22-bookworm-slim`, `tini` + `gosu`, entrypoint qui chown `/data` puis bascule sur `PUID:PGID` (99:100 sur Unraid), `HEALTHCHECK` sur `/api/sante`.
  * Compose Unraid : `/mnt/user/appdata/refile:/data`, port hôte 3053 (3050 à 3052 pris), label `com.centurylinklabs.watchtower.enable=true`, `TZ=Europe/Paris`, logs json-file 10m x3, pas de réseau Docker dédié.
  * Variables préfixées et en français (`REFILE_DOSSIER_DONNEES`, `REFILE_DERRIERE_PROXY`...), `SESSION_SECRET` obligatoire, `.env` jamais versionné.
  * Tests avec `node --test`. Fichiers source nommés en français (`src/serveur.js`).
