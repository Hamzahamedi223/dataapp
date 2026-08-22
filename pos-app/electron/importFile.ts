import fs from 'node:fs';
import path from 'node:path';
import { get, run, transaction } from './db';
import { audit } from './services';

export type ImportFormat = 'csv' | 'json';

export interface ImportPreview {
  format: ImportFormat;
  columns: string[];
  sampleRows: Record<string, any>[];
  totalRows: number;
}

/** Minimal RFC4180-ish CSV parser: handles quoted fields, embedded commas/quotes/newlines. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f.length > 0) || row.length > 1) rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

function detectFormat(filePath: string): ImportFormat {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') return 'json';
  return 'csv';
}

function readRows(filePath: string): { format: ImportFormat; rows: Record<string, any>[] } {
  const format = detectFormat(filePath);
  const text = fs.readFileSync(filePath, 'utf8');
  const rows = format === 'json' ? (JSON.parse(text) as Record<string, any>[]) : parseCsv(text);
  return { format, rows: Array.isArray(rows) ? rows : [] };
}

export function previewImportFile(filePath: string): ImportPreview {
  const { format, rows } = readRows(filePath);
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  return { format, columns, sampleRows: rows.slice(0, 20), totalRows: rows.length };
}

export interface ImportMapping {
  sku: string;
  name: string;
  reference?: string;
  selling_price?: string;
  promo_price?: string;
  purchase_price?: string;
  vat_rate?: string;
  stock_qty?: string;
  min_stock?: string;
  category?: string;
  brand?: string;
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
  totalRows: number;
}

function toNumberOrUndefined(v: any): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return isNaN(n) ? undefined : n;
}

function getOrCreateCategory(name: string): number {
  const existing = get<{ id: number }>('SELECT id FROM categories WHERE name = ? AND parent_id IS NULL', [name]);
  if (existing) return existing.id;
  return run('INSERT INTO categories (name, parent_id) VALUES (?, NULL)', [name]).lastInsertRowid;
}

function getOrCreateSupplier(brand: string): number {
  const existing = get<{ id: number }>('SELECT id FROM suppliers WHERE name = ?', [brand]);
  if (existing) return existing.id;
  return run('INSERT INTO suppliers (name, is_derived_from_brand) VALUES (?, 1)', [brand]).lastInsertRowid;
}

/**
 * Commits a mapped import: creates new products or updates existing ones
 * (matched by sku), never silently overwriting without the caller having
 * opted into `updateExisting`. Every row's outcome is tallied so nothing is
 * dropped invisibly, and the run is recorded in import_history for an audit
 * trail. Runs inside a single transaction (all-or-nothing on a hard error;
 * per-row validation issues are collected instead of aborting the run).
 */
export function commitImport(input: {
  filePath: string;
  mapping: ImportMapping;
  updateExisting: boolean;
  defaultVatRate: number;
  userId: number;
}): ImportResult {
  const { format, rows } = readRows(input.filePath);
  const result: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [], totalRows: rows.length };

  transaction(() => {
    rows.forEach((row, idx) => {
      const sku = String(row[input.mapping.sku] ?? '').trim();
      const name = String(row[input.mapping.name] ?? '').trim();
      if (!sku) {
        result.errors.push({ row: idx + 2, message: 'SKU/code-barres manquant.' });
        return;
      }
      if (!name) {
        result.errors.push({ row: idx + 2, message: 'Nom du produit manquant.' });
        return;
      }
      const sellingPrice = input.mapping.selling_price ? toNumberOrUndefined(row[input.mapping.selling_price]) : undefined;
      const promoPrice = input.mapping.promo_price ? toNumberOrUndefined(row[input.mapping.promo_price]) : undefined;
      const purchasePrice = input.mapping.purchase_price ? toNumberOrUndefined(row[input.mapping.purchase_price]) : undefined;
      const vatRate = input.mapping.vat_rate ? toNumberOrUndefined(row[input.mapping.vat_rate]) : undefined;
      const stockQty = input.mapping.stock_qty ? toNumberOrUndefined(row[input.mapping.stock_qty]) : undefined;
      const minStock = input.mapping.min_stock ? toNumberOrUndefined(row[input.mapping.min_stock]) : undefined;
      const reference = input.mapping.reference ? String(row[input.mapping.reference] ?? '').trim() || sku : sku;
      const categoryName = input.mapping.category ? String(row[input.mapping.category] ?? '').trim() : '';
      const brand = input.mapping.brand ? String(row[input.mapping.brand] ?? '').trim() : '';

      if (vatRate !== undefined && (vatRate < 0 || vatRate > 100)) {
        result.errors.push({ row: idx + 2, message: `TVA invalide (${vatRate}).` });
        return;
      }
      if (sellingPrice !== undefined && sellingPrice < 0) {
        result.errors.push({ row: idx + 2, message: `Prix de vente invalide (${sellingPrice}).` });
        return;
      }

      const categoryId = categoryName ? getOrCreateCategory(categoryName) : null;
      const supplierId = brand ? getOrCreateSupplier(brand) : null;

      const existing = get<{ id: number }>('SELECT id FROM products WHERE sku = ?', [sku]);
      if (existing) {
        if (!input.updateExisting) {
          result.skipped++;
          return;
        }
        const sets: string[] = ["updated_at = datetime('now')"];
        const params: any[] = [];
        const setField = (col: string, val: any) => {
          if (val === undefined) return;
          sets.unshift(`${col} = ?`);
          params.unshift(val);
        };
        setField('name', name);
        setField('reference', reference);
        setField('selling_price', sellingPrice);
        setField('promo_price', promoPrice);
        setField('purchase_price', purchasePrice);
        setField('vat_rate', vatRate ?? input.defaultVatRate);
        setField('min_stock', minStock);
        if (categoryId) setField('primary_category_id', categoryId);
        if (supplierId) setField('supplier_id', supplierId);
        if (brand) setField('brand', brand);
        params.push(existing.id);
        run(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`, params);
        if (stockQty !== undefined) {
          const current = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [existing.id])!.stock_qty;
          const delta = stockQty - current;
          if (delta !== 0) {
            run("UPDATE products SET stock_qty = ?, stock_estimated = 0 WHERE id = ?", [stockQty, existing.id]);
            run(
              `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, user_id, notes)
               VALUES (?, 'adjustment', ?, ?, 'import', ?, 'Mise à jour stock via import')`,
              [existing.id, delta, stockQty, input.userId]
            );
          }
        }
        result.updated++;
      } else {
        const status = sellingPrice === undefined ? 'needs_price' : 'active';
        const { lastInsertRowid: productId } = run(
          `INSERT INTO products (sku, reference, name, selling_price, promo_price, purchase_price, vat_rate, stock_qty, min_stock, status, primary_category_id, supplier_id, brand)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sku,
            reference,
            name,
            sellingPrice ?? 0,
            promoPrice ?? null,
            purchasePrice ?? null,
            vatRate ?? input.defaultVatRate,
            stockQty ?? 0,
            minStock ?? 5,
            status,
            categoryId,
            supplierId,
            brand || null,
          ]
        );
        if (categoryId) run('INSERT OR IGNORE INTO product_categories (product_id, category_id) VALUES (?, ?)', [productId, categoryId]);
        if (stockQty) {
          run(
            `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, user_id, notes)
             VALUES (?, 'initial_import', ?, ?, 'import', ?, 'Stock initial via import produit')`,
            [productId, stockQty, stockQty, input.userId]
          );
        }
        result.created++;
      }
    });

    const { lastInsertRowid: historyId } = run(
      `INSERT INTO import_history (filename, source_format, total_rows, created_count, updated_count, skipped_count, error_count, errors, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        path.basename(input.filePath),
        format,
        result.totalRows,
        result.created,
        result.updated,
        result.skipped,
        result.errors.length,
        JSON.stringify(result.errors.slice(0, 200)),
        input.userId,
      ]
    );
    audit(input.userId, 'product.import', 'import_history', historyId, {
      filename: path.basename(input.filePath),
      created: result.created,
      updated: result.updated,
      skipped: result.skipped,
      errors: result.errors.length,
    });
  });

  return result;
}
