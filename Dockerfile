# =============================================================================
# Refile : image de production (amd64).
#
# Trois étapes :
#   1. interface : compile l'interface Svelte avec Vite (fichiers précompressés) ;
#   2. dependances : installe les dépendances du serveur (better-sqlite3,
#      argon2 et sharp sont natifs, compilés ici si aucun binaire n'existe) ;
#   3. image finale : Node + serveur + interface compilée, sans outils de build.
# =============================================================================

# --- Étape 1 : interface ------------------------------------------------------
FROM node:22-bookworm-slim AS interface

WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts : cette étape n'a besoin que de Vite et Svelte, inutile de
# compiler ici les modules natifs du serveur.
RUN npm ci --ignore-scripts --no-audit --no-fund

COPY vite.config.js svelte.config.js ./
COPY client ./client
# L'interface partage la table des types de fichiers avec le serveur.
COPY src/commun ./src/commun
RUN npm run build


# --- Étape 2 : dépendances du serveur ------------------------------------------
FROM node:22-bookworm-slim AS dependances

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund


# --- Étape 3 : image finale -----------------------------------------------------
FROM node:22-bookworm-slim

# tini : vrai PID 1, les signaux d'arrêt arrivent au serveur (fermeture propre
# de SQLite). gosu : le point d'entrée abandonne root après avoir ajusté /data.
# ffmpeg : images des vidéos et son converti pour le navigateur.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini gosu ca-certificates ffmpeg \
 && rm -rf /var/lib/apt/lists/*

# Version affichée dans l'interface, fournie par le workflow de publication.
ARG REFILE_VERSION=dev

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    REFILE_DOSSIER_DONNEES=/data \
    REFILE_VERSION=${REFILE_VERSION} \
    PUID=1000 \
    PGID=1000

WORKDIR /app

COPY --from=dependances /app/node_modules ./node_modules
COPY --from=interface /app/dist ./dist
COPY package.json ./
COPY src ./src
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# chmod explicite : le bit d'exécution se perd parfois avec un clone Windows.
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
 && mkdir -p /data /srv \
 && chown -R node:node /data /app

VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=60s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/sante').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "src/serveur.js"]
