// =============================================================================
// Refile : connexion SQLite et migrations.
//
// Les migrations sont les fichiers base/migrations/NNN-*.sql, appliquées dans
// l'ordre. PRAGMA user_version retient la dernière appliquée.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

import { journal } from '../journal.js';

const log = journal('base');
const DOSSIER_MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/** Ouvre (ou crée) la base et applique les migrations manquantes. `:memory:` pour les tests. */
export function ouvrirBase(chemin) {
  if (chemin !== ':memory:') fs.mkdirSync(path.dirname(chemin), { recursive: true });
  const db = new Database(chemin);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrer(db);
  return db;
}

function migrer(db) {
  const actuelle = db.pragma('user_version', { simple: true });
  const fichiers = fs
    .readdirSync(DOSSIER_MIGRATIONS)
    .filter((f) => /^\d{3}-.+\.sql$/.test(f))
    .sort();
  for (const fichier of fichiers) {
    const numero = Number.parseInt(fichier.slice(0, 3), 10);
    if (numero <= actuelle) continue;
    const sql = fs.readFileSync(path.join(DOSSIER_MIGRATIONS, fichier), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${numero}`);
    })();
    log.info(`migration ${fichier} appliquée`);
  }
}

export function lireParametre(db, cle) {
  return db.prepare('SELECT valeur FROM parametres WHERE cle = ?').get(cle)?.valeur ?? null;
}

export function ecrireParametre(db, cle, valeur) {
  db.prepare('INSERT INTO parametres (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur').run(cle, valeur);
}
