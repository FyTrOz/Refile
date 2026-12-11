-- Refile : schéma initial (lot 1).
-- Les dates sont des millisecondes depuis l'époque Unix.

CREATE TABLE utilisateurs (
  id                  INTEGER PRIMARY KEY,
  identifiant         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  nom                 TEXT    NOT NULL,
  email               TEXT,
  hash_mdp            TEXT    NOT NULL,
  role                TEXT    NOT NULL CHECK (role IN ('admin', 'utilisateur', 'invite')),
  totp_secret_chiffre TEXT,
  totp_actif          INTEGER NOT NULL DEFAULT 0,
  -- Dernier pas de temps TOTP accepté : un code ne sert qu'une fois.
  totp_dernier_pas    INTEGER,
  quota_octets        INTEGER,
  actif               INTEGER NOT NULL DEFAULT 1,
  cree_le             INTEGER NOT NULL,
  derniere_connexion  INTEGER
);

-- Le cookie contient un jeton aléatoire ; la base n'en garde que l'empreinte.
CREATE TABLE sessions (
  id_hash        TEXT    PRIMARY KEY,
  utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  cree_le        INTEGER NOT NULL,
  expire_le      INTEGER NOT NULL,
  persistante    INTEGER NOT NULL DEFAULT 0,
  ip             TEXT,
  agent          TEXT
);
CREATE INDEX sessions_utilisateur ON sessions (utilisateur_id);

-- Échecs de connexion par identifiant (le débit par adresse IP est limité en mémoire).
CREATE TABLE tentatives (
  cle           TEXT    PRIMARY KEY,
  echecs        INTEGER NOT NULL,
  premiere      INTEGER NOT NULL,
  bloque_jusqua INTEGER
);

CREATE TABLE groupes (
  id          INTEGER PRIMARY KEY,
  nom         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT,
  couleur     INTEGER
);

CREATE TABLE membres (
  groupe_id      INTEGER NOT NULL REFERENCES groupes (id) ON DELETE CASCADE,
  utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  PRIMARY KEY (groupe_id, utilisateur_id)
);

-- Règle de droits sur un dossier ; elle vaut pour tout son sous-arbre
-- jusqu'à ce qu'une règle plus profonde la remplace.
CREATE TABLE droits (
  id         INTEGER PRIMARY KEY,
  racine     TEXT    NOT NULL,
  chemin     TEXT    NOT NULL,
  sujet_type TEXT    NOT NULL CHECK (sujet_type IN ('utilisateur', 'groupe')),
  sujet_id   INTEGER NOT NULL,
  lire       INTEGER NOT NULL DEFAULT 0,
  ecrire     INTEGER NOT NULL DEFAULT 0,
  supprimer  INTEGER NOT NULL DEFAULT 0,
  partager   INTEGER NOT NULL DEFAULT 0,
  UNIQUE (racine, chemin, sujet_type, sujet_id)
);
CREATE INDEX droits_sujet ON droits (sujet_type, sujet_id);

CREATE TRIGGER droits_utilisateur_supprime AFTER DELETE ON utilisateurs BEGIN
  DELETE FROM droits WHERE sujet_type = 'utilisateur' AND sujet_id = OLD.id;
END;
CREATE TRIGGER droits_groupe_supprime AFTER DELETE ON groupes BEGIN
  DELETE FROM droits WHERE sujet_type = 'groupe' AND sujet_id = OLD.id;
END;

-- Le comptoir suit l'utilisateur d'un appareil à l'autre.
CREATE TABLE comptoir (
  utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  racine         TEXT    NOT NULL,
  chemin         TEXT    NOT NULL,
  ajoute_le      INTEGER NOT NULL,
  PRIMARY KEY (utilisateur_id, racine, chemin)
);

-- Index des noms de fichiers pour la recherche. « generation » marque le
-- dernier parcours qui a vu l'entrée : les autres sont supprimées ensuite.
CREATE TABLE index_fichiers (
  id         INTEGER PRIMARY KEY,
  racine     TEXT    NOT NULL,
  chemin     TEXT    NOT NULL,
  nom        TEXT    NOT NULL,
  dossier    INTEGER NOT NULL,
  taille     INTEGER,
  modifie    INTEGER,
  generation INTEGER NOT NULL,
  UNIQUE (racine, chemin)
);
CREATE INDEX index_fichiers_generation ON index_fichiers (racine, generation);

CREATE VIRTUAL TABLE index_recherche USING fts5 (
  nom, chemin,
  content = 'index_fichiers', content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2'
);

-- Le nom et le chemin d'une ligne ne changent jamais (le chemin est la clé) :
-- seules les insertions et suppressions touchent l'index plein texte.
CREATE TRIGGER index_fichiers_ai AFTER INSERT ON index_fichiers BEGIN
  INSERT INTO index_recherche (rowid, nom, chemin) VALUES (NEW.id, NEW.nom, NEW.chemin);
END;
CREATE TRIGGER index_fichiers_ad AFTER DELETE ON index_fichiers BEGIN
  INSERT INTO index_recherche (index_recherche, rowid, nom, chemin) VALUES ('delete', OLD.id, OLD.nom, OLD.chemin);
END;

-- Journal d'activité : qui a consulté, téléchargé ou partagé quoi.
CREATE TABLE journal (
  id             INTEGER PRIMARY KEY,
  quand          INTEGER NOT NULL,
  utilisateur_id INTEGER,
  ip             TEXT,
  action         TEXT    NOT NULL,
  racine         TEXT,
  chemin         TEXT,
  detail         TEXT
);
CREATE INDEX journal_quand ON journal (quand);
CREATE INDEX journal_utilisateur ON journal (utilisateur_id, quand);

CREATE TABLE parametres (
  cle    TEXT PRIMARY KEY,
  valeur TEXT
);
