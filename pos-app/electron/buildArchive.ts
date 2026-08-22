import fs from 'node:fs';
import path from 'node:path';
import { encryptBuffer } from './crypto';

// Compiled to dist-electron/electron/buildArchive.js: pos-app root is two
// levels up, the scraping project root (bio_images/ etc.) is three up.
const DATA_ROOT = path.join(__dirname, '..', '..', '..');
const DB_PATH = path.join(__dirname, '..', '..', 'data', 'pos.db');
const OUT_PATH = path.join(__dirname, '..', '..', 'resources', 'catalog.enc');

const IMAGE_FOLDERS = ['bio_images', 'drinks_images', 'marche_images', 'milk_images', 'netoyage_images', 'sale_images', 'sucre_images', 'surgeles_images'];

interface IndexEntry {
  path: string;
  offset: number;
  length: number;
}

function walk(dir: string, base: string, out: string[]) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
}

function main() {
  if (!fs.existsSync(DB_PATH)) {
    throw new Error(`${DB_PATH} not found — run "npm run import-data" first.`);
  }

  const relativePaths: string[] = ['pos.db'];
  for (const folder of IMAGE_FOLDERS) {
    const dir = path.join(DATA_ROOT, folder);
    if (!fs.existsSync(dir)) continue;
    walk(dir, DATA_ROOT, relativePaths);
  }

  console.log(`Encrypting ${relativePaths.length} files (${relativePaths.length - 1} images + pos.db)…`);

  const index: IndexEntry[] = [];
  const blobs: Buffer[] = [];
  let offset = 0;

  for (const rel of relativePaths) {
    const abs = rel === 'pos.db' ? DB_PATH : path.join(DATA_ROOT, rel);
    const enc = encryptBuffer(fs.readFileSync(abs));
    index.push({ path: rel, offset, length: enc.length });
    blobs.push(enc);
    offset += enc.length;
  }

  const indexBuf = Buffer.from(JSON.stringify({ entries: index }), 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(indexBuf.length, 0);

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, Buffer.concat([lenBuf, indexBuf, ...blobs]));
  console.log(`Wrote ${OUT_PATH} (${(fs.statSync(OUT_PATH).size / 1024 / 1024).toFixed(1)} MB)`);
}

main();
