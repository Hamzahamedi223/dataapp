import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import bcrypt from 'bcryptjs';
import { openDatabase, applySchema, migrate, run, get, all } from '../electron/db';
import { changeProductSku, recordPriceChanges, createPurchaseOrder, markPurchaseOrderOrdered, receivePurchaseOrder, cancelPurchaseOrder } from '../electron/services';

let dbPath: string;
let userId: number;
let supplierId: number;
let productId: number;

beforeAll(async () => {
  dbPath = path.join(os.tmpdir(), `pos-test-purchasing-${Date.now()}.db`);
  await openDatabase(dbPath);
  applySchema(fs.readFileSync(path.join(__dirname, '..', 'shared', 'schema.sql'), 'utf8'));
  migrate();

  const hash = bcrypt.hashSync('test123', 4);
  userId = run('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)', ['tester', hash, 'Test User', 'admin']).lastInsertRowid;
  supplierId = run('INSERT INTO suppliers (name) VALUES (?)', ['Test Supplier']).lastInsertRowid;
  productId = run(
    `INSERT INTO products (sku, reference, name, selling_price, purchase_price, vat_rate, stock_qty, min_stock, status)
     VALUES ('OLD-SKU-001', 'OLD-SKU-001', 'Test Product', 10.000, 5.000, 19, 20, 5, 'active')`
  ).lastInsertRowid;
});

afterAll(() => {
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(dbPath + '.tmp', { force: true });
});

describe('Barcode/SKU change history', () => {
  it('changes the SKU and records old -> new in sku_history', () => {
    changeProductSku({ product_id: productId, new_sku: 'NEW-SKU-002', reason: 'Emballage fournisseur changé', user_id: userId });
    const product = get<{ sku: string }>('SELECT sku FROM products WHERE id = ?', [productId]);
    expect(product?.sku).toBe('NEW-SKU-002');

    const history = all<{ old_sku: string; new_sku: string; reason: string }>('SELECT * FROM sku_history WHERE product_id = ?', [productId]);
    expect(history).toHaveLength(1);
    expect(history[0].old_sku).toBe('OLD-SKU-001');
    expect(history[0].new_sku).toBe('NEW-SKU-002');
  });

  it('rejects a SKU that collides with another product', () => {
    const other = run(
      `INSERT INTO products (sku, reference, name, selling_price, vat_rate, stock_qty, min_stock, status)
       VALUES ('TAKEN-SKU', 'TAKEN-SKU', 'Other Product', 5, 19, 10, 5, 'active')`
    ).lastInsertRowid;
    expect(() => changeProductSku({ product_id: productId, new_sku: 'TAKEN-SKU', reason: 'test', user_id: userId })).toThrow(/déjà utilisé/);
    run('DELETE FROM products WHERE id = ?', [other]);
  });

  it('rejects an empty new SKU', () => {
    expect(() => changeProductSku({ product_id: productId, new_sku: '   ', reason: 'test', user_id: userId })).toThrow(/vide/);
  });

  it('old barcode remains traceable via sku_history even after the label is gone', () => {
    const traced = get<{ product_id: number }>('SELECT product_id FROM sku_history WHERE old_sku = ?', ['OLD-SKU-001']);
    expect(traced?.product_id).toBe(productId);
  });
});

describe('Price change history', () => {
  it('records a row for each changed price field, skipping unchanged ones', () => {
    recordPriceChanges({
      product_id: productId,
      before: { selling_price: 10, purchase_price: 5, promo_price: null },
      after: { selling_price: 12, purchase_price: 5, promo_price: 9 },
      user_id: userId,
    });
    const history = all<{ field: string; old_value: number | null; new_value: number | null }>(
      'SELECT field, old_value, new_value FROM price_history WHERE product_id = ? ORDER BY id',
      [productId]
    );
    expect(history).toHaveLength(2); // selling_price changed, promo_price changed; purchase_price unchanged -> skipped
    expect(history.find((h) => h.field === 'selling_price')).toMatchObject({ old_value: 10, new_value: 12 });
    expect(history.find((h) => h.field === 'promo_price')).toMatchObject({ old_value: null, new_value: 9 });
    expect(history.find((h) => h.field === 'purchase_price')).toBeUndefined();
  });
});

describe('Purchase orders: create -> order -> receive', () => {
  let poId: number;
  let lineId: number;

  it('creates a draft PO with lines snapshotting product name/sku', () => {
    const result = createPurchaseOrder({
      supplier_id: supplierId,
      notes: 'Réappro hebdo',
      lines: [{ product_id: productId, qty_ordered: 50, unit_cost: 4.5 }],
      user_id: userId,
    });
    poId = result.id;
    const po = get<{ status: string }>('SELECT status FROM purchase_orders WHERE id = ?', [poId]);
    expect(po?.status).toBe('draft');
    const line = get<{ id: number; qty_ordered: number; product_name: string }>('SELECT * FROM purchase_order_lines WHERE purchase_order_id = ?', [poId]);
    lineId = line!.id;
    expect(line?.qty_ordered).toBe(50);
    expect(line?.product_name).toBe('Test Product');
  });

  it('cannot receive a draft PO before it is marked ordered', () => {
    expect(() => receivePurchaseOrder({ po_id: poId, lines: [{ line_id: lineId, qty_received: 10 }], user_id: userId })).toThrow(
      /pas en attente/
    );
  });

  it('marks the PO as ordered', () => {
    markPurchaseOrderOrdered({ po_id: poId, user_id: userId });
    const po = get<{ status: string }>('SELECT status FROM purchase_orders WHERE id = ?', [poId]);
    expect(po?.status).toBe('ordered');
  });

  it('receiving a partial quantity increases stock and sets status partially_received', () => {
    const stockBefore = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productId])!.stock_qty;
    const result = receivePurchaseOrder({ po_id: poId, lines: [{ line_id: lineId, qty_received: 30, unit_cost: 4.5 }], user_id: userId });
    expect(result.status).toBe('partially_received');
    const stockAfter = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productId])!.stock_qty;
    expect(stockAfter).toBe(stockBefore + 30);

    const movement = get<{ type: string; qty_change: number }>('SELECT type, qty_change FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT 1', [productId]);
    expect(movement?.type).toBe('received');
    expect(movement?.qty_change).toBe(30);
  });

  it('receiving the remainder marks the PO fully received', () => {
    const result = receivePurchaseOrder({ po_id: poId, lines: [{ line_id: lineId, qty_received: 20 }], user_id: userId });
    expect(result.status).toBe('received');
    const line = get<{ qty_received: number }>('SELECT qty_received FROM purchase_order_lines WHERE id = ?', [lineId]);
    expect(line?.qty_received).toBe(50);
  });

  it('rejects receiving more than was ordered', () => {
    expect(() => receivePurchaseOrder({ po_id: poId, lines: [{ line_id: lineId, qty_received: 1 }], user_id: userId })).toThrow(/n’est pas en attente/);
  });

  it('a fully received PO cannot be cancelled', () => {
    expect(() => cancelPurchaseOrder({ po_id: poId, user_id: userId })).toThrow(/ne peut plus/);
  });

  it('a draft PO can be cancelled', () => {
    const draft = createPurchaseOrder({ supplier_id: supplierId, lines: [{ product_id: productId, qty_ordered: 5, unit_cost: 4 }], user_id: userId });
    cancelPurchaseOrder({ po_id: draft.id, user_id: userId });
    const po = get<{ status: string }>('SELECT status FROM purchase_orders WHERE id = ?', [draft.id]);
    expect(po?.status).toBe('cancelled');
  });
});
