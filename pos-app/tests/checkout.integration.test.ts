import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import bcrypt from 'bcryptjs';
import { openDatabase, applySchema, migrate, run, get, all } from '../electron/db';
import { completeSale, createRefund, closeSession, adjustStock, computeExpectedCash, resolveCartPricing } from '../electron/services';

let dbPath: string;
let userId: number;
let registerId: number;
let sessionId: number;
let productA: number; // in stock, no discount
let productB: number; // in stock, with VAT 7%

beforeAll(async () => {
  dbPath = path.join(os.tmpdir(), `pos-test-${Date.now()}.db`);
  await openDatabase(dbPath);
  applySchema(fs.readFileSync(path.join(__dirname, '..', 'shared', 'schema.sql'), 'utf8'));
  migrate();

  const hash = bcrypt.hashSync('test123', 4);
  userId = run('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)', ['tester', hash, 'Test User', 'admin']).lastInsertRowid;
  registerId = run('INSERT INTO registers (name) VALUES (?)', ['Test Register']).lastInsertRowid;

  productA = run(
    `INSERT INTO products (sku, reference, name, selling_price, vat_rate, stock_qty, min_stock, status)
     VALUES ('SKU-A', 'SKU-A', 'Barcode Test Product A', 10.000, 19, 20, 5, 'active')`
  ).lastInsertRowid;
  productB = run(
    `INSERT INTO products (sku, reference, name, selling_price, promo_price, vat_rate, stock_qty, min_stock, status)
     VALUES ('SKU-B', 'SKU-B', 'Barcode Test Product B', 15.000, 12.000, 7, 3, 5, 'active')`
  ).lastInsertRowid;

  const session = run('INSERT INTO cash_sessions (register_id, user_id, opening_amount, status) VALUES (?, ?, ?, ?)', [
    registerId,
    userId,
    100,
    'open',
  ]);
  sessionId = session.lastInsertRowid;
});

afterAll(() => {
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(dbPath + '.tmp', { force: true });
});

describe('Full checkout: barcode scan -> cart -> payment -> stock update', () => {
  it('looks up a product by barcode (sku) like the scanner input would', () => {
    const product = get<{ id: number; name: string; stock_qty: number }>('SELECT id, name, stock_qty FROM products WHERE sku = ?', ['SKU-A']);
    expect(product?.id).toBe(productA);
    expect(product?.stock_qty).toBe(20);
  });

  it('rejects a sale with insufficient stock', () => {
    expect(() =>
      completeSale({
        lines: [{ product_id: productA, sku: 'SKU-A', name: 'A', qty: 999, unit_price: 10, vat_rate: 19, line_discount_pct: 0, line_discount_amount: 0, stock_qty: 20 }],
        payments: [{ method: 'cash', amount: 9990, amount_received: 9990 }],
        session_id: sessionId,
        user_id: userId,
        register_id: registerId,
        idempotency_key: 'test-insufficient-stock',
      })
    ).toThrow(/Stock insuffisant/);
  });

  it('rejects a sale with incomplete payment', () => {
    expect(() =>
      completeSale({
        lines: [{ product_id: productA, sku: 'SKU-A', name: 'A', qty: 1, unit_price: 10, vat_rate: 19, line_discount_pct: 0, line_discount_amount: 0, stock_qty: 20 }],
        payments: [{ method: 'cash', amount: 5, amount_received: 5 }],
        session_id: sessionId,
        user_id: userId,
        register_id: registerId,
        idempotency_key: 'test-incomplete-payment',
      })
    ).toThrow(/Paiement incomplet/);
  });

  let saleId: number;
  const idempotencyKey = 'test-real-checkout-001';

  it('completes a real sale: 2x product A + 1x product B (promo price), cash payment with change', () => {
    const result = completeSale({
      lines: [
        { product_id: productA, sku: 'SKU-A', name: 'A', qty: 2, unit_price: 10, vat_rate: 19, line_discount_pct: 0, line_discount_amount: 0, stock_qty: 20 },
        { product_id: productB, sku: 'SKU-B', name: 'B', qty: 1, unit_price: 15, vat_rate: 7, line_discount_pct: 10, line_discount_amount: 0, stock_qty: 3 },
      ],
      payments: [{ method: 'cash', amount: 30.8, amount_received: 40 }],
      session_id: sessionId,
      user_id: userId,
      register_id: registerId,
      idempotency_key: idempotencyKey,
    });

    saleId = result.sale.id;
    // 2x10 (product A, no discount) + 1x12 (product B: promo price 12, 10% line discount -> 10.8) = 20 + 10.8 = 30.8
    expect(result.sale.grand_total).toBeCloseTo(30.8, 2);
    expect(result.sale.status).toBe('completed');
    expect(result.payments[0].change_given).toBeCloseTo(9.2, 2);
  });

  it('deducted stock for both products and logged stock_movements', () => {
    const a = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productA]);
    const b = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productB]);
    expect(a?.stock_qty).toBe(18); // 20 - 2
    expect(b?.stock_qty).toBe(2); // 3 - 1

    const movements = all<{ type: string; qty_change: number }>('SELECT type, qty_change FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT 1', [productA]);
    expect(movements[0].type).toBe('sale');
    expect(movements[0].qty_change).toBe(-2);
  });

  it('is idempotent: replaying the same idempotency_key does not double-charge or double-deduct stock', () => {
    const before = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productA])!.stock_qty;
    const replay = completeSale({
      lines: [{ product_id: productA, sku: 'SKU-A', name: 'A', qty: 2, unit_price: 10, vat_rate: 19, line_discount_pct: 0, line_discount_amount: 0, stock_qty: 20 }],
      payments: [{ method: 'cash', amount: 100, amount_received: 100 }],
      session_id: sessionId,
      user_id: userId,
      register_id: registerId,
      idempotency_key: idempotencyKey, // same key as the earlier real sale
    });
    const after = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productA])!.stock_qty;
    expect(replay.sale.id).toBe(saleId); // returned the original sale, not a new one
    expect(after).toBe(before); // stock untouched by the replay
    const count = get<{ c: number }>('SELECT COUNT(*) as c FROM sales WHERE idempotency_key = ?', [idempotencyKey])!.c;
    expect(count).toBe(1);
  });

  it('refunds one unit of product A and restores stock', () => {
    const saleLine = get<{ id: number }>('SELECT id FROM sale_lines WHERE sale_id = ? AND product_id = ?', [saleId, productA])!;
    const stockBefore = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productA])!.stock_qty;

    const refund = createRefund({
      sale_id: saleId,
      lines: [{ sale_line_id: saleLine.id, qty: 1 }],
      reason: 'Client changed mind',
      user_id: userId,
      session_id: sessionId,
    });

    const stockAfter = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productA])!.stock_qty;
    expect(stockAfter).toBe(stockBefore + 1);
    expect(refund.total_amount).toBeCloseTo(10, 2);

    const sale = get<{ status: string }>('SELECT status FROM sales WHERE id = ?', [saleId]);
    expect(sale?.status).toBe('partially_refunded');

    const cashOut = get<{ amount: number }>("SELECT amount FROM cash_movements WHERE session_id = ? AND type = 'cash_out' ORDER BY id DESC LIMIT 1", [sessionId]);
    expect(cashOut?.amount).toBeCloseTo(10, 2);
  });

  it('rejects refunding more than was purchased', () => {
    const saleLine = get<{ id: number }>('SELECT id FROM sale_lines WHERE sale_id = ? AND product_id = ?', [saleId, productA])!;
    expect(() =>
      createRefund({ sale_id: saleId, lines: [{ sale_line_id: saleLine.id, qty: 100 }], reason: 'test', user_id: userId, session_id: sessionId })
    ).toThrow(/excessive/);
  });

  it('manual stock adjustment is logged and reflected', () => {
    const before = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productB])!.stock_qty;
    adjustStock({ product_id: productB, delta: 5, reason: 'Réception fournisseur', user_id: userId });
    const after = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [productB])!.stock_qty;
    expect(after).toBe(before + 5);
  });

  it('rejects a stock adjustment that would go negative', () => {
    expect(() => adjustStock({ product_id: productB, delta: -99999, reason: 'oops', user_id: userId })).toThrow(/négatif/);
  });

  it('cash session close computes expected cash from opening + cash sales - cash refunds', () => {
    const expected = computeExpectedCash(sessionId);
    // opening 100 + cash sale 30.8 - cash refund 10 = 120.8
    expect(expected).toBeCloseTo(120.8, 2);

    const result = closeSession({ session_id: sessionId, actual_cash: 120.8, user_id: userId });
    expect(result.diff).toBeCloseTo(0, 2);

    const session = get<{ status: string }>('SELECT status FROM cash_sessions WHERE id = ?', [sessionId]);
    expect(session?.status).toBe('closed');
  });

  it('flags a cash discrepancy when actual counted cash differs from expected', () => {
    const session2 = run('INSERT INTO cash_sessions (register_id, user_id, opening_amount, status) VALUES (?, ?, ?, ?)', [registerId, userId, 50, 'open']);
    const result = closeSession({ session_id: session2.lastInsertRowid, actual_cash: 45, user_id: userId });
    expect(result.expected).toBe(50);
    expect(result.diff).toBe(-5);
  });

  it('writes an audit log entry for every sensitive operation', () => {
    const actions = all<{ action: string }>('SELECT action FROM audit_logs ORDER BY id').map((r) => r.action);
    expect(actions).toContain('sale.complete');
    expect(actions).toContain('refund.create');
    expect(actions).toContain('stock.adjust');
    expect(actions).toContain('cash.session.close');
  });
});

describe('Automatic promotions and customer loyalty pricing', () => {
  let promoProductId: number;
  let weightedProductId: number;
  let customerId: number;
  let session2Id: number;

  beforeAll(() => {
    promoProductId = run(
      `INSERT INTO products (sku, reference, name, selling_price, vat_rate, stock_qty, min_stock, status)
       VALUES ('SKU-PROMO', 'SKU-PROMO', 'Promo Product', 20.000, 19, 50, 5, 'active')`
    ).lastInsertRowid;
    weightedProductId = run(
      `INSERT INTO products (sku, reference, name, selling_price, vat_rate, stock_qty, min_stock, status, is_weighted, unit_label)
       VALUES ('SKU-KG', 'SKU-KG', 'Tomates', 3.000, 7, 100, 5, 'active', 1, 'kg')`
    ).lastInsertRowid;
    customerId = run('INSERT INTO customers (full_name, discount_rate) VALUES (?, ?)', ['Loyal Customer', 15]).lastInsertRowid;
    session2Id = run('INSERT INTO cash_sessions (register_id, user_id, opening_amount, status) VALUES (?, ?, ?, ?)', [
      registerId,
      userId,
      0,
      'open',
    ]).lastInsertRowid;
  });

  it('resolveCartPricing applies the best matching active promotion to a line', () => {
    run(`INSERT INTO promotions (name, type, value, product_id, active) VALUES ('20% off promo product', 'percentage', 20, ?, 1)`, [promoProductId]);
    const { lines, totals } = resolveCartPricing({
      lines: [{ product_id: promoProductId, sku: 'SKU-PROMO', name: '', qty: 2, unit_price: 0, vat_rate: 0, line_discount_pct: 0, line_discount_amount: 0, stock_qty: 0 }],
    });
    expect(lines[0].promo_discount_amount).toBeCloseTo(8, 2); // 20% of 40
    expect(totals.discountTotal).toBeCloseTo(8, 2);
    expect(totals.grandTotal).toBeCloseTo(32, 2);
  });

  it('ignores an expired promotion', () => {
    run(
      `INSERT INTO promotions (name, type, value, product_id, active, ends_at) VALUES ('Expired', 'fixed', 100, ?, 1, '2000-01-01')`,
      [weightedProductId]
    );
    const { lines } = resolveCartPricing({
      lines: [{ product_id: weightedProductId, sku: 'SKU-KG', name: '', qty: 1, unit_price: 0, vat_rate: 0, line_discount_pct: 0, line_discount_amount: 0, stock_qty: 0 }],
    });
    expect(lines[0].promo_discount_amount).toBe(0);
  });

  it('completeSale auto-applies the promotion and records the discounted total', () => {
    const result = completeSale({
      lines: [{ product_id: promoProductId, sku: 'SKU-PROMO', name: '', qty: 1, unit_price: 0, vat_rate: 0, line_discount_pct: 0, line_discount_amount: 0, stock_qty: 0 }],
      payments: [{ method: 'cash', amount: 16, amount_received: 16 }],
      session_id: session2Id,
      user_id: userId,
      register_id: registerId,
      idempotency_key: 'test-promo-checkout',
    });
    // 20 - 20% = 16
    expect(result.sale.grand_total).toBeCloseTo(16, 2);
  });

  it('completeSale applies a customer loyalty discount on top of the item price', () => {
    const result = completeSale({
      lines: [{ product_id: weightedProductId, sku: 'SKU-KG', name: '', qty: 2.5, unit_price: 0, vat_rate: 0, line_discount_pct: 0, line_discount_amount: 0, stock_qty: 0 }],
      payments: [{ method: 'cash', amount: 6.375, amount_received: 6.375 }],
      customer_id: customerId,
      session_id: session2Id,
      user_id: userId,
      register_id: registerId,
      idempotency_key: 'test-loyalty-checkout',
    });
    // 2.5kg x 3.000 = 7.5, minus 15% loyalty discount = 6.375
    expect(result.sale.grand_total).toBeCloseTo(6.375, 2);
    expect(result.sale.customer_id).toBe(customerId);
  });

  it('deducts fractional (weighted) stock correctly', () => {
    const p = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [weightedProductId]);
    expect(p?.stock_qty).toBeCloseTo(97.5, 2); // 100 - 2.5kg
  });
});
