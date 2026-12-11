-- Refile : actions sur les fichiers (lot 2) : corbeille, envois tus, quotas.

-- Un élément mis à la corbeille est déplacé dans .refile-corbeille/<id>/<nom>
-- à la racine de sa racine : même disque, donc instantané et restaurable.
-- chemin_origine est son chemin réel dans la racine au moment de la suppression.
CREATE TABLE corbeille (
  id             INTEGER PRIMARY KEY,
  racine         TEXT    NOT NULL,
  chemin_origine TEXT    NOT NULL,
  nom            TEXT    NOT NULL,
  dossier        INTEGER NOT NULL,
  taille         INTEGER,
  supprime_par   INTEGER REFERENCES utilisateurs (id) ON DELETE SET NULL,
  supprime_le    INTEGER NOT NULL
);
CREATE INDEX corbeille_quand ON corbeille (supprime_le);

-- Envois en cours (protocole tus) : les morceaux reçus s'ajoutent à
-- .refile-envois/<id>.part de la racine de destination.
CREATE TABLE televersements (
  id             TEXT    PRIMARY KEY,
  utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  racine         TEXT    NOT NULL,
  dossier        TEXT    NOT NULL,
  nom            TEXT    NOT NULL,
  taille         INTEGER NOT NULL,
  recu           INTEGER NOT NULL DEFAULT 0,
  modifie        INTEGER,
  cree_le        INTEGER NOT NULL,
  maj_le         INTEGER NOT NULL
);
CREATE INDEX televersements_utilisateur ON televersements (utilisateur_id);

-- Ce que chaque utilisateur a ajouté sur le serveur (envois et copies), pour
-- le quota. Le chemin suit les renommages et déplacements faits dans Refile ;
-- les lignes disparaissent quand l'élément est supprimé définitivement, ou
-- quand le parcours d'indexation ne le retrouve plus.
CREATE TABLE envois (
  id             INTEGER PRIMARY KEY,
  utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  racine         TEXT    NOT NULL,
  chemin         TEXT    NOT NULL,
  taille         INTEGER NOT NULL,
  quand          INTEGER NOT NULL
);
CREATE INDEX envois_utilisateur ON envois (utilisateur_id);
CREATE INDEX envois_chemin ON envois (racine, chemin);
