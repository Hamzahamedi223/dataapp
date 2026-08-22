import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';

let SQL: SqlJsStatic;
let db: Database;
let dbFilePath: string;

function resolveWasmPath(): string {
  // sql.js ships its wasm binary alongside the package; resolve it robustly
  // whether we're running from source (ts-node/dev) or from dist-electron.
  const candidates = [
    path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(__dirname, '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not locate sql-wasm.wasm. Checked: ' + candidates.join(', '));
}

export async function openDatabase(filePath: string): Promise<Database> {
  dbFilePath = filePath;
  if (!SQL) {
    const wasmPath = resolveWasmPath();
    SQL = await initSqlJs({ locateFile: () => wasmPath });
  }
  if (fs.existsSync(filePath)) {
    const buf = fs.readFileSync(filePath);
    db = new SQL.Database(buf);
  } else {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    db = new SQL.Database();
  }
  db.run('PRAGMA foreign_keys = ON;');
  return db;
}

export function getDb(): Database {
  if (!db) throw new Error('Database not initialized. Call openDatabase() first.');
  return db;
}

/**
 * Persist the in-memory DB to disk atomically: write to a temp file, fsync,
 * then rename over the real file. This bounds the crash-unsafe window to the
 * rename syscall itself (effectively atomic on the same filesystem), so a
 * completed sale that has been persisted survives a crash immediately after.
 */
export function persist(): void {
  const data = db.export();
  const buffer = Buffer.from(data);
  const tmpPath = dbFilePath + '.tmp';
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeSync(fd, buffer);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, dbFilePath);
}

export function backupTo(destPath: string): void {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(dbFilePath, destPath);
}

export function all<T = any>(sql: string, params: any[] = []): T[] {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function get<T = any>(sql: string, params: any[] = []): T | undefined {
  const rows = all<T>(sql, params);
  return rows[0];
}

export function run(sql: string, params: any[] = []): { lastInsertRowid: number; changes: number } {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    stmt.step();
  } finally {
    stmt.free();
  }
  const lastId = get<{ id: number }>('SELECT last_insert_rowid() AS id')?.id ?? 0;
  const changes = db.getRowsModified();
  return { lastInsertRowid: lastId, changes };
}

/**
 * Runs fn inside a SQL transaction. On success, commits and persists to disk
 * (the DB is never left "committed in memory but not on disk" across the
 * boundary the caller sees). On error, rolls back and re-throws — no partial
 * writes are ever persisted.
 */
export function transaction<T>(fn: () => T): T {
  db.run('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.run('COMMIT');
    persist();
    return result;
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
}

export function applySchema(schemaSql: string): void {
  db.run(schemaSql);
}

/**
 * Older imports stored product_images.local_path as an absolute dev-machine
 * path (e.g. "C:\Users\...\bio_images\x.webp"), which only ever resolves on
 * the machine that ran the import. Rewrites those to a path relative to the
 * "<category>_images" folder (e.g. "bio_images/x.webp") so images keep
 * working once the app is installed anywhere else.
 */
function migrateImagePathsToRelative(): void {
  const rows = all<{ id: number; local_path: string }>(
    "SELECT id, local_path FROM product_images WHERE local_path LIKE '%:%' OR local_path LIKE '/%'"
  );
  for (const r of rows) {
    const normalized = r.local_path.replace(/\\/g, '/');
    const match = normalized.match(/([^/]+_images\/.+)$/);
    if (match) run('UPDATE product_images SET local_path = ? WHERE id = ?', [match[1], r.id]);
  }
}

/**
 * Idempotent forward-only migration for columns/tables added after the
 * initial schema was applied to a real (already-populated) database.
 * CREATE TABLE IF NOT EXISTS in schema.sql doesn't retrofit columns onto an
 * existing table, so new columns are added here via PRAGMA-checked ALTER
 * TABLE. Safe to call on every boot.
 */
export function migrate(): void {
  const productCols = all<{ name: string }>('PRAGMA table_info(products)').map((r) => r.name);
  if (!productCols.includes('is_weighted')) {
    db.run('ALTER TABLE products ADD COLUMN is_weighted INTEGER NOT NULL DEFAULT 0');
  }
  if (!productCols.includes('unit_label')) {
    db.run("ALTER TABLE products ADD COLUMN unit_label TEXT NOT NULL DEFAULT 'unité'");
  }
  if (!productCols.includes('qr_data')) {
    db.run('ALTER TABLE products ADD COLUMN qr_data TEXT');
  }
  migrateImagePathsToRelative();

  db.run(`CREATE TABLE IF NOT EXISTS import_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    source_format TEXT NOT NULL,
    total_rows INTEGER NOT NULL DEFAULT 0,
    created_count INTEGER NOT NULL DEFAULT 0,
    updated_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    errors TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.run('CREATE INDEX IF NOT EXISTS idx_import_history_created ON import_history(created_at)');

  db.run(`CREATE TABLE IF NOT EXISTS sku_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    old_sku TEXT NOT NULL,
    new_sku TEXT NOT NULL,
    reason TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.run('CREATE INDEX IF NOT EXISTS idx_sku_history_product ON sku_history(product_id)');

  db.run(`CREATE TABLE IF NOT EXISTS price_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    field TEXT NOT NULL CHECK(field IN ('selling_price','purchase_price','promo_price')),
    old_value REAL,
    new_value REAL,
    user_id INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.run('CREATE INDEX IF NOT EXISTS idx_price_history_product ON price_history(product_id)');

  db.run(`CREATE TABLE IF NOT EXISTS purchase_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    po_number TEXT NOT NULL UNIQUE,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','ordered','partially_received','received','cancelled')),
    notes TEXT,
    user_id INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    ordered_at TEXT,
    received_at TEXT
  )`);
  db.run('CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier ON purchase_orders(supplier_id)');
  db.run('CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status)');

  db.run(`CREATE TABLE IF NOT EXISTS purchase_order_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    product_name TEXT NOT NULL,
    sku TEXT NOT NULL,
    qty_ordered REAL NOT NULL,
    qty_received REAL NOT NULL DEFAULT 0,
    unit_cost REAL NOT NULL DEFAULT 0
  )`);
  db.run('CREATE INDEX IF NOT EXISTS idx_po_lines_po ON purchase_order_lines(purchase_order_id)');
}
