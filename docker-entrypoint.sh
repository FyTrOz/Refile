#!/bin/sh
# =============================================================================
# Refile : point d'entrée du conteneur.
#
# Le volume /data appartient à l'utilisateur de l'hôte (root sur un Docker
# classique, nobody:users sur Unraid). Ce script démarre en root, ajuste une
# fois le propriétaire du dossier de données, puis abandonne les privilèges
# avant de lancer Node.
#
# Les partages montés sous /srv ne sont jamais modifiés ici : Refile les lit
# avec les droits de PUID:PGID (99:100 sur Unraid, propriétaire des partages).
# =============================================================================

set -e

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
DONNEES="${REFILE_DOSSIER_DONNEES:-/data}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DONNEES"

  # Le chown récursif ne sert qu'au premier démarrage ou si PUID/PGID changent.
  TEMOIN="$DONNEES/.proprietaire"
  if [ "$(cat "$TEMOIN" 2>/dev/null)" != "$PUID:$PGID" ]; then
    echo "Refile : attribution de $DONNEES à $PUID:$PGID..."
    chown -R "$PUID:$PGID" "$DONNEES"
    echo "$PUID:$PGID" > "$TEMOIN"
    chown "$PUID:$PGID" "$TEMOIN"
  fi

  exec gosu "$PUID:$PGID" "$@"
fi

# Déjà lancé sans privilèges (docker run --user ...) : rien à ajuster.
exec "$@"
