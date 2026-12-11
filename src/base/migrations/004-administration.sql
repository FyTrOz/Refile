-- Refile : administration (lot 4).

-- Mot de passe donné par un administrateur : à remplacer à la première connexion.
ALTER TABLE utilisateurs ADD COLUMN mdp_provisoire INTEGER NOT NULL DEFAULT 0;

-- Journal filtrable par type d'action et par personne.
CREATE INDEX journal_action ON journal (action, quand);
CREATE INDEX journal_partage ON journal (partage_id);
