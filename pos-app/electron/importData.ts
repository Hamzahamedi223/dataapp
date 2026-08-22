import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { openDatabase, applySchema, migrate, run, get, all, transaction, persist } from './db';

// Compiled to dist-electron/electron/importData.js, so pos-app root is two
// levels up, and the original scraping project root (with bio.json etc.) is three.
const DATA_ROOT = path.join(__dirname, '..', '..', '..');
const DB_PATH = path.join(__dirname, '..', '..', 'data', 'pos.db');

const SOURCE_FILES: { file: string; department: string }[] = [
  { file: 'bio.json', department: 'Bio, Sans Gluten et Diététique' },
  { file: 'drinks.json', department: 'Boissons' },
  { file: 'marche.json', department: 'Marché (Frais)' },
  { file: 'milk.json', department: 'Produits Laitiers' },
  { file: 'netoyage.json', department: 'Nettoyage & Entretien' },
  { file: 'sale.json', department: 'Épicerie Salée' },
  { file: 'sucre.json', department: 'Épicerie Sucrée' },
  { file: 'surgeles.json', department: 'Surgelés' },
];

const DEFAULT_VAT_RATE = 19; // Tunisia standard rate; source data had no per-product VAT field.
const ESTIMATED_INITIAL_STOCK = 40; // source only had IN_STOCK/OUT_OF_STOCK, no quantity.

interface SourceItem {
  name: string;
  description?: string;
  link: string;
  image?: string;
  sku?: string;
  price?: number | null;
  discount_price?: number | null;
  discount_amount?: number | null;
  currency?: string;
  stock_status?: string;
  brand?: string | null;
  rating?: number | null;
  categories?: string[];
  images?: string[];
  full_description?: string;
}

// Stored relative to DATA_ROOT (e.g. "bio_images/6191534802254-1.webp"), never
// as an absolute path — an absolute dev-machine path would break on every
// other machine the app is installed on.
function imageLocalPath(categoryFolder: string, url: string): string | null {
  const fname = url.split('/').pop()?.split('?')[0];
  if (!fname) return null;
  const relative = path.join(`${categoryFolder}_images`, fname);
  return fs.existsSync(path.join(DATA_ROOT, relative)) ? relative.replace(/\\/g, '/') : null;
}

function slugCategoryFolder(file: string): string {
  return file.replace('.json', '');
}

async function main() {
  const forceReimport = process.argv.includes('--force');

  console.log('Opening database at', DB_PATH);
  await openDatabase(DB_PATH);

  const schemaPath = path.join(__dirname, '..', '..', 'shared', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  applySchema(schemaSql);
  migrate();
  persist();

  const existingCount = get<{ c: number }>('SELECT COUNT(*) as c FROM products')?.c ?? 0;
  if (existingCount > 0 && !forceReimport) {
    console.log(`Products already imported (${existingCount} rows). Skipping import to protect live data.`);
    console.log('Run with --force to wipe and re-import (DESTROYS sales/stock history).');
    seedCoreAppData();
    return;
  }

  if (forceReimport && existingCount > 0) {
    console.log('--force passed: wiping product-related tables for a clean re-import.');
    transaction(() => {
      for (const t of [
        'product_images',
        'product_categories',
        'sale_lines',
        'refund_lines',
        'stock_movements',
        'payments',
        'refunds',
        'sales',
        'promotions',
        'products',
        'categories',
        'suppliers',
      ]) {
        run(`DELETE FROM ${t}`);
      }
    });
  }

  console.log('Reading source JSON files...');
  const bySku = new Map<string, { item: SourceItem; department: string; categoryFolder: string; rawCategories: Set<string> }>();
  let totalRows = 0;
  let noSkuRows = 0;

  for (const { file, department } of SOURCE_FILES) {
    const filePath = path.join(DATA_ROOT, file);
    if (!fs.existsSync(filePath)) {
      console.warn(`  ! Missing source file: ${file}, skipping`);
      continue;
    }
    const items: SourceItem[] = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    totalRows += items.length;
    const categoryFolder = slugCategoryFolder(file);
    for (const item of items) {
      if (!item.sku) {
        noSkuRows++;
        continue; // the 214 items the scraper couldn't price; imported separately below
      }
      const existing = bySku.get(item.sku);
      if (existing) {
        // Same product appears in multiple category files — merge category tags.
        (item.categories ?? []).forEach((c) => existing.rawCategories.add(c));
      } else {
        bySku.set(item.sku, {
          item,
          department,
          categoryFolder,
          rawCategories: new Set(item.categories ?? []),
        });
      }
    }
  }

  console.log(`  ${totalRows} total source rows, ${bySku.size} unique SKUs, ${noSkuRows} rows without a resolved price/SKU`);

  transaction(() => {
    // Department (top-level) categories — one per source file, a real partition
    // that exists in the data, not an invented hierarchy.
    const deptIdByDept = new Map<string, number>();
    for (const { department } of SOURCE_FILES) {
      if (deptIdByDept.has(department)) continue;
      // NB: SQLite's UNIQUE(name, parent_id) never matches on NULL parent_id,
      // so ON CONFLICT can't dedupe top-level rows — check explicitly instead.
      const existingRow = get<{ id: number }>('SELECT id FROM categories WHERE name = ? AND parent_id IS NULL', [department]);
      const id = existingRow ? existingRow.id : run('INSERT INTO categories (name, parent_id) VALUES (?, NULL)', [department]).lastInsertRowid;
      deptIdByDept.set(department, id);
    }

    // Flat tag categories from the real `categories` arrays, nested under their department.
    const tagCategoryId = new Map<string, number>(); // key: `${deptId}::${name}`
    function getOrCreateTagCategory(deptId: number, name: string): number {
      const key = `${deptId}::${name}`;
      const cached = tagCategoryId.get(key);
      if (cached) return cached;
      const existingRow = get<{ id: number }>('SELECT id FROM categories WHERE name = ? AND parent_id = ?', [name, deptId]);
      let id: number;
      if (existingRow) {
        id = existingRow.id;
      } else {
        const { lastInsertRowid } = run('INSERT INTO categories (name, parent_id) VALUES (?, ?)', [name, deptId]);
        id = lastInsertRowid;
      }
      tagCategoryId.set(key, id);
      return id;
    }

    // Suppliers derived from the real `brand` field.
    const supplierIdByBrand = new Map<string, number>();
    function getOrCreateSupplier(brand: string): number {
      const cached = supplierIdByBrand.get(brand);
      if (cached) return cached;
      const existingRow = get<{ id: number }>('SELECT id FROM suppliers WHERE name = ?', [brand]);
      let id: number;
      if (existingRow) {
        id = existingRow.id;
      } else {
        const { lastInsertRowid } = run(
          'INSERT INTO suppliers (name, is_derived_from_brand) VALUES (?, 1)',
          [brand]
        );
        id = lastInsertRowid;
      }
      supplierIdByBrand.set(brand, id);
      return id;
    }

    let imported = 0;
    let importedNoPrice = 0;

    for (const { item, department, categoryFolder, rawCategories } of bySku.values()) {
      const deptId = deptIdByDept.get(department)!;
      const supplierId = item.brand ? getOrCreateSupplier(item.brand) : null;
      const sellingPrice = item.price ?? 0;
      const promoPrice = item.discount_price ?? null;
      const status = 'active';
      const stockQty = ESTIMATED_INITIAL_STOCK;

      const { lastInsertRowid: productId } = run(
        `INSERT INTO products
          (sku, reference, name, description, full_description, primary_category_id, supplier_id, brand,
           selling_price, promo_price, purchase_price, vat_rate, stock_qty, stock_estimated, min_stock,
           status, image_url, rating, source_link)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?, ?, ?, ?, ?)`,
        [
          item.sku,
          item.sku,
          item.name,
          item.description ?? null,
          item.full_description ?? null,
          deptId,
          supplierId,
          item.brand ?? null,
          sellingPrice,
          promoPrice,
          DEFAULT_VAT_RATE,
          stockQty,
          Math.max(5, Math.round(stockQty * 0.15)),
          status,
          item.image ?? null,
          item.rating ?? null,
          item.link,
        ]
      );

      run('INSERT INTO product_categories (product_id, category_id) VALUES (?, ?)', [productId, deptId]);
      for (const cat of rawCategories) {
        const catId = getOrCreateTagCategory(deptId, cat);
        run('INSERT OR IGNORE INTO product_categories (product_id, category_id) VALUES (?, ?)', [productId, catId]);
      }

      const images = item.images && item.images.length ? item.images : item.image ? [item.image] : [];
      images.forEach((url, i) => {
        const localPath = imageLocalPath(categoryFolder, url);
        run('INSERT INTO product_images (product_id, url, local_path, position) VALUES (?, ?, ?, ?)', [
          productId,
          url,
          localPath,
          i,
        ]);
      });

      run(
        `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, notes)
         VALUES (?, 'initial_import', ?, ?, 'import', 'Estimated initial stock seeded from source IN_STOCK flag — perform a real inventory count to confirm.')`,
        [productId, stockQty, stockQty]
      );

      imported++;
    }

    // The 214 rows the scraper never resolved a price for: import as
    // needs_price so they're visible/manageable, not silently dropped.
    for (const { file, department } of SOURCE_FILES) {
      const filePath = path.join(DATA_ROOT, file);
      if (!fs.existsSync(filePath)) continue;
      const items: SourceItem[] = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const deptId = deptIdByDept.get(department)!;
      for (const item of items) {
        if (item.sku) continue;
        // Use the link's trailing slug as a stable pseudo-SKU so these rows
        // are still uniquely addressable and re-import-safe.
        const pseudoSku = 'NOPRICE-' + item.link.split('/').pop()!.replace('.html', '');
        const already = get('SELECT id FROM products WHERE sku = ?', [pseudoSku]);
        if (already) continue;
        run(
          `INSERT INTO products
            (sku, reference, name, description, full_description, primary_category_id, supplier_id, brand,
             selling_price, promo_price, purchase_price, vat_rate, stock_qty, stock_estimated, min_stock,
             status, image_url, rating, source_link)
           VALUES (?, ?, ?, ?, NULL, ?, NULL, ?, 0, NULL, NULL, ?, 0, 0, 5, 'needs_price', ?, NULL, ?)`,
          [pseudoSku, pseudoSku, item.name, item.description ?? null, deptId, item.brand ?? null, DEFAULT_VAT_RATE, item.image ?? null, item.link]
        );
        importedNoPrice++;
      }
    }

    console.log(`  Imported ${imported} priced products, ${importedNoPrice} needs-price products.`);
  });

  seedCoreAppData();
  console.log('Import complete.');
}

function seedCoreAppData() {
  transaction(() => {
    const registerExists = get('SELECT id FROM registers LIMIT 1');
    if (!registerExists) {
      run('INSERT INTO registers (name) VALUES (?)', ['Caisse 1']);
    }

    const userCount = get<{ c: number }>('SELECT COUNT(*) as c FROM users')?.c ?? 0;
    if (userCount === 0) {
      const seedUsers: { username: string; password: string; full_name: string; role: string }[] = [
        { username: 'admin', password: 'admin123', full_name: 'Administrateur', role: 'admin' },
        { username: 'manager', password: 'manager123', full_name: 'Responsable', role: 'manager' },
        { username: 'cashier', password: 'cashier123', full_name: 'Caissier', role: 'cashier' },
      ];
      for (const u of seedUsers) {
        const hash = bcrypt.hashSync(u.password, 10);
        run('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)', [
          u.username,
          hash,
          u.full_name,
          u.role,
        ]);
      }
      console.log('  Seeded default users: admin/admin123, manager/manager123, cashier/cashier123 — change these passwords.');
    }

    const settingsDefaults: Record<string, string> = {
      store_name: 'Mon Supermarché',
      store_address: '',
      store_phone: '',
      currency: 'TND',
      default_vat_rate: String(DEFAULT_VAT_RATE),
      low_stock_default_threshold: '5',
      receipt_footer: 'Merci de votre visite !',
    };
    for (const [key, value] of Object.entries(settingsDefaults)) {
      run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [key, value]);
    }
  });
}

main()
  .then(() => {
    console.log('Done.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Import failed:', err);
    process.exit(1);
  });
