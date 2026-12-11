-- Refile : partages (lot 3) : liens, transferts, demandes File-moi.

-- Un partage a un jeton public de 128 bits. La base garde son empreinte
-- (recherche) et sa valeur chiffrée (l'auteur peut recopier le lien) : une
-- copie de la base ne suffit pas à ouvrir les liens.
--   lien      : des fichiers et dossiers du serveur, sans copie ;
--   transfert : des fichiers envoyés dans /data/transferts/<id>/, qui expirent ;
--   demande   : un dossier où n'importe qui peut déposer (File-moi).
CREATE TABLE partages (
  id                  INTEGER PRIMARY KEY,
  type                TEXT    NOT NULL CHECK (type IN ('lien', 'transfert', 'demande')),
  jeton_empreinte     TEXT    NOT NULL UNIQUE,
  jeton_chiffre       TEXT    NOT NULL,
  auteur_id           INTEGER NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  titre               TEXT,
  message             TEXT,
  cree_le             INTEGER NOT NULL,
  expire_le           INTEGER,
  hash_mdp            TEXT,
  max_telechargements INTEGER,
  telechargements     INTEGER NOT NULL DEFAULT 0,
  vues                INTEGER NOT NULL DEFAULT 0,
  apercu              INTEGER NOT NULL DEFAULT 1,
  -- Transfert en cours d'envoi : pas encore de lien utilisable.
  brouillon           INTEGER NOT NULL DEFAULT 0,
  revoque_le          INTEGER,
  motif               TEXT,
  -- Demande : dossier de destination, taille maximale d'un fichier, dépôts reçus.
  depot_racine        TEXT,
  depot_chemin        TEXT,
  depot_taille_max    INTEGER,
  depots              INTEGER NOT NULL DEFAULT 0,
  -- Transfert : fichiers effacés du disque (expiré ou révoqué).
  purge_le            INTEGER
);
CREATE INDEX partages_auteur ON partages (auteur_id, cree_le);
CREATE INDEX partages_expire ON partages (type, expire_le);

-- Lien : les éléments partagés, de dossiers différents (comptoir).
CREATE TABLE partage_elements (
  partage_id INTEGER NOT NULL REFERENCES partages (id) ON DELETE CASCADE,
  ordre      INTEGER NOT NULL,
  racine     TEXT    NOT NULL,
  chemin     TEXT    NOT NULL,
  PRIMARY KEY (partage_id, ordre)
);
CREATE INDEX partage_elements_chemin ON partage_elements (racine, chemin);

-- Transfert : les fichiers, stockés sous /data/transferts/<partage>/<id>.
CREATE TABLE transfert_fichiers (
  id         INTEGER PRIMARY KEY,
  partage_id INTEGER NOT NULL REFERENCES partages (id) ON DELETE CASCADE,
  nom        TEXT    NOT NULL,
  taille     INTEGER NOT NULL,
  modifie    INTEGER,
  ajoute_le  INTEGER NOT NULL
);
CREATE INDEX transfert_fichiers_partage ON transfert_fichiers (partage_id);

-- Destinataires par e-mail (sans compte).
CREATE TABLE destinataires (
  partage_id INTEGER NOT NULL REFERENCES partages (id) ON DELETE CASCADE,
  email      TEXT    NOT NULL,
  envoye_le  INTEGER,
  erreur     TEXT,
  PRIMARY KEY (partage_id, email)
);

-- Destinataires avec un compte : le partage apparaît dans leurs « Partagés avec moi ».
CREATE TABLE partage_comptes (
  partage_id INTEGER NOT NULL REFERENCES partages (id) ON DELETE CASCADE,
  sujet_type TEXT    NOT NULL CHECK (sujet_type IN ('utilisateur', 'groupe')),
  sujet_id   INTEGER NOT NULL,
  PRIMARY KEY (partage_id, sujet_type, sujet_id)
);
CREATE INDEX partage_comptes_sujet ON partage_comptes (sujet_type, sujet_id);

CREATE TRIGGER partage_comptes_utilisateur AFTER DELETE ON utilisateurs BEGIN
  DELETE FROM partage_comptes WHERE sujet_type = 'utilisateur' AND sujet_id = OLD.id;
END;
CREATE TRIGGER partage_comptes_groupe AFTER DELETE ON groupes BEGIN
  DELETE FROM partage_comptes WHERE sujet_type = 'groupe' AND sujet_id = OLD.id;
END;

-- Personnes sans compte de la rangée « Refiler à ».
CREATE TABLE contacts (
  utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
  email          TEXT    NOT NULL COLLATE NOCASE,
  nom            TEXT,
  dernier_usage  INTEGER NOT NULL,
  PRIMARY KEY (utilisateur_id, email)
);

-- Envois tus : vers un dossier (lot 2), un transfert, ou une demande (dépôt
-- public, dont l'auteur est un visiteur sans compte identifié par son cookie).
ALTER TABLE televersements ADD COLUMN type TEXT NOT NULL DEFAULT 'dossier';
ALTER TABLE televersements ADD COLUMN partage_id INTEGER;
ALTER TABLE televersements ADD COLUMN visiteur TEXT;

ALTER TABLE journal ADD COLUMN partage_id INTEGER;
