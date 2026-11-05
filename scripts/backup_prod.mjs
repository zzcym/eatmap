import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('/opt/eatmap/data/eatmap.db');
db.exec("VACUUM INTO '/opt/eatmap/backups/eatmap-2026-11-06-before-maplibre.db'");
console.log('backup done');
