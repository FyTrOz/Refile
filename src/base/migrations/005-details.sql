-- Refile : panneau de détails (qui a consulté un fichier ou un dossier).
CREATE INDEX journal_chemin ON journal (racine, chemin, quand);
