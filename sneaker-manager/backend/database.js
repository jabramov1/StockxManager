const Database = require('better-sqlite3');
const path = require('path');

let db;

function getDb() {
  if (!db) {
    const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'sneakers.db');
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initDatabase() {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      sku           TEXT NOT NULL UNIQUE,
      name          TEXT NOT NULL,
      brand         TEXT,
      colorway      TEXT,
      size          TEXT NOT NULL,
      size_type     TEXT DEFAULT 'US',
      condition     TEXT DEFAULT 'new_no_defects',
      quantity      INTEGER DEFAULT 1,
      cost_price    REAL,
      notes         TEXT,
      image_url     TEXT,
      created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS platform_listings (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id          INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      platform            TEXT NOT NULL,
      platform_listing_id TEXT,
      platform_item_id    TEXT,
      status              TEXT DEFAULT 'active',
      ask_price           REAL,
      listed_at           DATETIME DEFAULT CURRENT_TIMESTAMP,
      sold_at             DATETIME,
      sold_price          REAL,
      error_message       TEXT,
      UNIQUE(product_id, platform)
    );

    CREATE TABLE IF NOT EXISTS sync_log (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      run_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
      platform     TEXT,
      action       TEXT,
      product_id   INTEGER REFERENCES products(id),
      status       TEXT,
      message      TEXT,
      details      TEXT
    );

    CREATE TABLE IF NOT EXISTS platform_credentials (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      platform         TEXT NOT NULL UNIQUE,
      access_token     TEXT,
      refresh_token    TEXT,
      token_expires_at DATETIME,
      extra_data       TEXT,
      connected        INTEGER DEFAULT 0,
      last_checked_at  DATETIME
    );

    CREATE TABLE IF NOT EXISTS pending_actions (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      action         TEXT NOT NULL,
      product_id     INTEGER REFERENCES products(id),
      platform       TEXT NOT NULL,
      payload        TEXT,
      attempts       INTEGER DEFAULT 0,
      max_attempts   INTEGER DEFAULT 5,
      next_retry_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_error     TEXT
    );

    CREATE TABLE IF NOT EXISTS config (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    INSERT OR IGNORE INTO config VALUES ('sync_interval_minutes', '5');
    INSERT OR IGNORE INTO config VALUES ('auto_delist_on_sale', 'true');
    INSERT OR IGNORE INTO config VALUES ('reprice_buffer_dollars', '1');
  `);

  // SQLite doesn't support ON UPDATE CURRENT_TIMESTAMP — use a trigger
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS update_products_timestamp
      AFTER UPDATE ON products
      FOR EACH ROW
    BEGIN
      UPDATE products SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
    END;
  `);

  // Migrations — add columns to existing DBs if they don't exist yet
  const productCols = db.prepare("PRAGMA table_info(products)").all().map(c => c.name);
  if (!productCols.includes('quantity')) {
    db.exec("ALTER TABLE products ADD COLUMN quantity INTEGER DEFAULT 1");
    console.log('Migration: added quantity column to products');
  }

  console.log('Database initialized');
}

function getConfig(key) {
  const row = getDb().prepare('SELECT value FROM config WHERE key = ?').get(key);
  return row ? row.value : null;
}

function setConfig(key, value) {
  getDb().prepare('INSERT OR REPLACE INTO config VALUES (?, ?)').run(key, value);
}

module.exports = { getDb, initDatabase, getConfig, setConfig };
