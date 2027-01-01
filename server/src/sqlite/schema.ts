import type { DatabaseSync } from "node:sqlite";

/** What brings the database from each version to the next one. Released entries never change: a new
 * version of Listly adds one at the end. */
const MIGRATIONS = [
  `
  CREATE TABLE products (
    id TEXT PRIMARY KEY,
    listly_id TEXT,
    title TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    price_cents INTEGER,
    condition TEXT,
    brand TEXT,
    category TEXT,
    color TEXT,
    size TEXT,
    material TEXT,
    notes TEXT,
    sale_price_cents INTEGER,
    sale_sold_at TEXT,
    sale_platform TEXT,
    sale_sold_by TEXT,
    claim_by TEXT,
    claim_since TEXT,
    claim_platform TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    trashed INTEGER NOT NULL DEFAULT 0
  ) STRICT;

  CREATE TABLE listings (
    product_id TEXT NOT NULL REFERENCES products (id),
    platform TEXT NOT NULL,
    title TEXT,
    description TEXT,
    category_path TEXT,
    price_type TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    external_url TEXT,
    error TEXT,
    posted_at TEXT,
    PRIMARY KEY (product_id, platform)
  ) STRICT;

  CREATE TABLE photos (
    name TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products (id),
    position INTEGER NOT NULL,
    UNIQUE (product_id, position)
  ) STRICT;
  `,
];

/** Must run before anything else touches the file, so that a newer one stays as it is. */
export function refuseNewer(db: DatabaseSync): void {
  if (versionOf(db) > MIGRATIONS.length) {
    throw new Error("Your products were saved by a newer version of Listly. Download the latest version to open them.");
  }
}

/** Needs a transaction that locks out a second Listly. */
export function migrate(db: DatabaseSync): void {
  refuseNewer(db);
  for (const migration of MIGRATIONS.slice(versionOf(db))) db.exec(migration);
  db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
}

function versionOf(db: DatabaseSync): number {
  return Number(db.prepare("PRAGMA user_version").get()!.user_version);
}
