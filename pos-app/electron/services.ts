import { all, get, run, transaction } from './db';
import { computeCartTotals, computeLine, computePaymentSummary, applyPromotionsToLines, round2 } from '../shared/calc';
import type { CartLine, CompleteSaleInput, CreateRefundInput, Promotion } from '../shared/types';

/** Promotions that are active right now (date-window aware). */
export function getActivePromotions(): Promotion[] {
  return all<Promotion>(
    `SELECT * FROM promotions WHERE active = 1
     AND (starts_at IS NULL OR starts_at <= datetime('now'))
     AND (ends_at IS NULL OR ends_at >= datetime('now'))`
  );
}

/**
 * Single source of truth for cart pricing, used by both the live preview
 * (sales:previewTotals) and the authoritative checkout (completeSale) so the
 * total the cashier sees is always what gets charged. Never trusts
 * client-supplied price/VAT/category — always re-reads from the DB.
 * Applies, in order: per-line manual discount -> best-matching automatic
 * promotion -> customer loyalty discount (as an additional overall %).
 */
export function resolveCartPricing(input: {
  lines: CartLine[];
  overall_discount_pct?: number;
  customer_id?: number | null;
}) {
  const authoritative: CartLine[] = input.lines.map((l) => {
    const product = get<{
      selling_price: number;
      promo_price: number | null;
      vat_rate: number;
      stock_qty: number;
      name: string;
      sku: string;
      primary_category_id: number | null;
      is_weighted: number;
      unit_label: string;
    }>(
      'SELECT selling_price, promo_price, vat_rate, stock_qty, name, sku, primary_category_id, is_weighted, unit_label FROM products WHERE id = ?',
      [l.product_id]
    );
    if (!product) throw new Error(`Produit introuvable (id ${l.product_id}).`);
    const unitPrice = product.promo_price ?? product.selling_price;
    return {
      ...l,
      name: product.name,
      sku: product.sku,
      unit_price: unitPrice,
      vat_rate: product.vat_rate,
      primary_category_id: product.primary_category_id,
      is_weighted: product.is_weighted,
      unit_label: product.unit_label,
    };
  });

  const promotions = getActivePromotions();
  const withPromotions = applyPromotionsToLines(authoritative, promotions);

  let overallDiscountPct = input.overall_discount_pct ?? 0;
  if (input.customer_id) {
    const customer = get<{ discount_rate: number }>('SELECT discount_rate FROM customers WHERE id = ?', [input.customer_id]);
    if (customer && customer.discount_rate > 0) {
      overallDiscountPct = Math.min(95, overallDiscountPct + customer.discount_rate);
    }
  }

  const totals = computeCartTotals(withPromotions, overallDiscountPct);
  return { lines: withPromotions, totals, overallDiscountPct };
}

export function audit(userId: number | null, action: string, entityType: string | null, entityId: number | null, details?: unknown) {
  run('INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)', [
    userId,
    action,
    entityType,
    entityId,
    details ? JSON.stringify(details) : null,
  ]);
}

export function nextSaleNumber(): string {
  const today = new Date();
  const ymd = today.toISOString().slice(0, 10).replace(/-/g, '');
  const countToday = get<{ c: number }>('SELECT COUNT(*) as c FROM sales WHERE sale_number LIKE ?', [`S${ymd}-%`])!.c;
  return `S${ymd}-${String(countToday + 1).padStart(4, '0')}`;
}

export function nextRefundNumber(): string {
  const today = new Date();
  const ymd = today.toISOString().slice(0, 10).replace(/-/g, '');
  const countToday = get<{ c: number }>('SELECT COUNT(*) as c FROM refunds WHERE refund_number LIKE ?', [`R${ymd}-%`])!.c;
  return `R${ymd}-${String(countToday + 1).padStart(4, '0')}`;
}

export function getSaleWithLines(saleId: number) {
  const sale = get('SELECT * FROM sales WHERE id = ?', [saleId]);
  const lines = all('SELECT * FROM sale_lines WHERE sale_id = ?', [saleId]);
  const payments = all('SELECT * FROM payments WHERE sale_id = ?', [saleId]);
  return { sale, lines, payments };
}

/**
 * Completes a sale atomically: re-fetches authoritative price/VAT/stock from
 * the DB (never trusts client-supplied price), validates stock and payment
 * coverage, writes the sale/lines/payments, deducts stock with an audit
 * trail, and is idempotent via idempotency_key (safe to retry after a crash
 * or network hiccup without creating a duplicate sale).
 */
export function completeSale(input: CompleteSaleInput & { overall_discount_pct?: number }) {
  const existing = get<{ id: number }>('SELECT id FROM sales WHERE idempotency_key = ?', [input.idempotency_key]);
  if (existing) return getSaleWithLines(existing.id);

  if (input.lines.length === 0) throw new Error('Le panier est vide.');

  return transaction(() => {
    const { lines: authoritative, totals } = resolveCartPricing({
      lines: input.lines,
      overall_discount_pct: input.overall_discount_pct,
      customer_id: input.customer_id,
    });
    for (const line of authoritative) {
      const stock = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [line.product_id])!.stock_qty;
      if (stock < line.qty) {
        throw new Error(`Stock insuffisant pour ${line.name} (disponible: ${stock}, demandé: ${line.qty}).`);
      }
    }

    const paySummary = computePaymentSummary(input.payments, totals.grandTotal);
    if (!paySummary.isFullyPaid) {
      throw new Error(`Paiement incomplet: reste ${paySummary.remaining.toFixed(3)}.`);
    }

    const saleNumber = nextSaleNumber();
    const { lastInsertRowid: saleId } = run(
      `INSERT INTO sales (sale_number, session_id, user_id, customer_id, register_id, status,
        subtotal, discount_total, vat_total, grand_total, completed_at, idempotency_key)
       VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, datetime('now'), ?)`,
      [
        saleNumber,
        input.session_id,
        input.user_id,
        input.customer_id ?? null,
        input.register_id,
        totals.subtotal,
        totals.discountTotal,
        totals.vatTotal,
        totals.grandTotal,
        input.idempotency_key,
      ]
    );

    for (const line of authoritative) {
      const { discount: totalDiscount, net, vatAmount } = computeLine(line);

      run(
        `INSERT INTO sale_lines (sale_id, product_id, product_name, sku, qty, unit_price, line_discount_pct,
          line_discount_amount, vat_rate, vat_amount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [saleId, line.product_id, line.name, line.sku, line.qty, line.unit_price, line.line_discount_pct, totalDiscount, line.vat_rate, vatAmount, net]
      );

      const newStock = round2(get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [line.product_id])!.stock_qty - line.qty);
      run("UPDATE products SET stock_qty = ?, updated_at = datetime('now') WHERE id = ?", [newStock, line.product_id]);
      run(
        `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, reference_id, user_id)
         VALUES (?, 'sale', ?, ?, 'sale', ?, ?)`,
        [line.product_id, -line.qty, newStock, saleId, input.user_id]
      );
    }

    for (const p of input.payments) {
      const received = p.method === 'cash' ? p.amount_received ?? p.amount : null;
      const change = p.method === 'cash' ? round2((received ?? p.amount) - p.amount) : null;
      run(`INSERT INTO payments (sale_id, method, amount, amount_received, change_given) VALUES (?, ?, ?, ?, ?)`, [
        saleId,
        p.method,
        p.amount,
        received,
        change,
      ]);
    }

    audit(input.user_id, 'sale.complete', 'sale', saleId, { sale_number: saleNumber, grand_total: totals.grandTotal });
    return getSaleWithLines(saleId);
  });
}

export function createRefund(input: CreateRefundInput) {
  return transaction(() => {
    const sale = get<{ status: string }>('SELECT status FROM sales WHERE id = ?', [input.sale_id]);
    if (!sale || !['completed', 'partially_refunded'].includes(sale.status)) {
      throw new Error('Cette vente ne peut pas être remboursée.');
    }
    let totalAmount = 0;
    const refundNumber = nextRefundNumber();
    const { lastInsertRowid: refundId } = run(
      `INSERT INTO refunds (sale_id, refund_number, user_id, session_id, reason, total_amount) VALUES (?, ?, ?, ?, ?, 0)`,
      [input.sale_id, refundNumber, input.user_id, input.session_id, input.reason]
    );

    for (const rl of input.lines) {
      const saleLine = get<{ product_id: number; qty: number; returned_qty: number; line_total: number }>(
        'SELECT product_id, qty, returned_qty, line_total FROM sale_lines WHERE id = ?',
        [rl.sale_line_id]
      );
      if (!saleLine) throw new Error('Ligne de vente introuvable.');
      const remaining = round2(saleLine.qty - saleLine.returned_qty);
      if (rl.qty > remaining) throw new Error(`Quantité de retour excessive (max ${remaining}).`);
      const unitNet = saleLine.qty > 0 ? saleLine.line_total / saleLine.qty : 0;
      const amount = round2(unitNet * rl.qty);
      totalAmount = round2(totalAmount + amount);

      run('INSERT INTO refund_lines (refund_id, sale_line_id, product_id, qty, amount) VALUES (?, ?, ?, ?, ?)', [
        refundId,
        rl.sale_line_id,
        saleLine.product_id,
        rl.qty,
        amount,
      ]);
      run('UPDATE sale_lines SET returned_qty = returned_qty + ? WHERE id = ?', [rl.qty, rl.sale_line_id]);

      const newStock = round2(get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [saleLine.product_id])!.stock_qty + rl.qty);
      run("UPDATE products SET stock_qty = ?, updated_at = datetime('now') WHERE id = ?", [newStock, saleLine.product_id]);
      run(
        `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, reference_id, user_id)
         VALUES (?, 'refund', ?, ?, 'refund', ?, ?)`,
        [saleLine.product_id, rl.qty, newStock, refundId, input.user_id]
      );
    }

    run('UPDATE refunds SET total_amount = ? WHERE id = ?', [totalAmount, refundId]);

    const allLines = all<{ qty: number; returned_qty: number }>('SELECT qty, returned_qty FROM sale_lines WHERE sale_id = ?', [input.sale_id]);
    const fullyReturned = allLines.every((l) => l.returned_qty >= l.qty);
    run('UPDATE sales SET status = ? WHERE id = ?', [fullyReturned ? 'refunded' : 'partially_refunded', input.sale_id]);

    if (totalAmount > 0) {
      run(`INSERT INTO cash_movements (session_id, type, amount, reason, user_id) VALUES (?, 'cash_out', ?, ?, ?)`, [
        input.session_id,
        totalAmount,
        `Remboursement ${refundNumber}`,
        input.user_id,
      ]);
    }

    audit(input.user_id, 'refund.create', 'refund', refundId, { refund_number: refundNumber, total_amount: totalAmount });
    return { id: refundId, refund_number: refundNumber, total_amount: totalAmount };
  });
}

export function computeExpectedCash(sessionId: number): number {
  const session = get<{ opening_amount: number }>('SELECT opening_amount FROM cash_sessions WHERE id = ?', [sessionId])!;
  const cashSales = get<{ s: number }>(
    `SELECT COALESCE(SUM(p.amount), 0) as s FROM payments p JOIN sales s ON s.id = p.sale_id
     WHERE s.session_id = ? AND p.method = 'cash' AND s.status != 'cancelled'`,
    [sessionId]
  )!.s;
  const cashIn = get<{ s: number }>("SELECT COALESCE(SUM(amount), 0) as s FROM cash_movements WHERE session_id = ? AND type = 'cash_in'", [sessionId])!.s;
  const cashOut = get<{ s: number }>("SELECT COALESCE(SUM(amount), 0) as s FROM cash_movements WHERE session_id = ? AND type = 'cash_out'", [sessionId])!.s;
  return round2(session.opening_amount + cashSales + cashIn - cashOut);
}

export function closeSession(input: { session_id: number; actual_cash: number; user_id: number; notes?: string }) {
  return transaction(() => {
    const expected = computeExpectedCash(input.session_id);
    const diff = round2(input.actual_cash - expected);
    run(
      `UPDATE cash_sessions SET status = 'closed', closed_at = datetime('now'), expected_cash = ?, actual_cash = ?, cash_difference = ?, notes = ? WHERE id = ?`,
      [expected, input.actual_cash, diff, input.notes ?? null, input.session_id]
    );
    audit(input.user_id, 'cash.session.close', 'cash_session', input.session_id, { expected, actual: input.actual_cash, diff });
    return { expected, actual: input.actual_cash, diff };
  });
}

/**
 * Changes a product's barcode/SKU without ever losing the old value: the
 * change is written to sku_history first, so a label printed under the old
 * code can still be traced back to this product later.
 */
export function changeProductSku(input: { product_id: number; new_sku: string; reason: string; user_id: number }) {
  const newSku = input.new_sku.trim();
  if (!newSku) throw new Error('Le nouveau code-barres ne peut pas être vide.');
  return transaction(() => {
    const product = get<{ sku: string }>('SELECT sku FROM products WHERE id = ?', [input.product_id]);
    if (!product) throw new Error('Produit introuvable.');
    if (product.sku === newSku) throw new Error('Le nouveau code-barres est identique à l’actuel.');
    const clash = get<{ id: number }>('SELECT id FROM products WHERE sku = ? AND id != ?', [newSku, input.product_id]);
    if (clash) throw new Error(`Le code-barres "${newSku}" est déjà utilisé par un autre produit.`);

    run("UPDATE products SET sku = ?, updated_at = datetime('now') WHERE id = ?", [newSku, input.product_id]);
    run('INSERT INTO sku_history (product_id, old_sku, new_sku, reason, user_id) VALUES (?, ?, ?, ?, ?)', [
      input.product_id,
      product.sku,
      newSku,
      input.reason || null,
      input.user_id,
    ]);
    audit(input.user_id, 'product.sku.change', 'product', input.product_id, { old_sku: product.sku, new_sku: newSku, reason: input.reason });
    return { sku: newSku };
  });
}

/**
 * Logs one row per changed price field (selling/purchase/promo) so "who
 * changed this price and when" is always answerable. Called from the
 * products:update IPC handler before the UPDATE is applied.
 */
export function recordPriceChanges(input: {
  product_id: number;
  before: { selling_price: number; purchase_price: number | null; promo_price: number | null };
  after: Partial<{ selling_price: number; purchase_price: number | null; promo_price: number | null }>;
  user_id: number;
}) {
  const fields: Array<'selling_price' | 'purchase_price' | 'promo_price'> = ['selling_price', 'purchase_price', 'promo_price'];
  for (const f of fields) {
    if (!(f in input.after)) continue;
    const oldValue = input.before[f];
    const newValue = input.after[f] ?? null;
    if (oldValue === newValue) continue;
    run('INSERT INTO price_history (product_id, field, old_value, new_value, user_id) VALUES (?, ?, ?, ?, ?)', [
      input.product_id,
      f,
      oldValue,
      newValue,
      input.user_id,
    ]);
  }
}

export function nextPoNumber(): string {
  const today = new Date();
  const ymd = today.toISOString().slice(0, 10).replace(/-/g, '');
  const countToday = get<{ c: number }>('SELECT COUNT(*) as c FROM purchase_orders WHERE po_number LIKE ?', [`PO${ymd}-%`])!.c;
  return `PO${ymd}-${String(countToday + 1).padStart(4, '0')}`;
}

export interface PurchaseOrderLineInput {
  product_id: number;
  qty_ordered: number;
  unit_cost: number;
}

export function createPurchaseOrder(input: { supplier_id: number; notes?: string; lines: PurchaseOrderLineInput[]; user_id: number }) {
  if (input.lines.length === 0) throw new Error('La commande doit contenir au moins une ligne.');
  return transaction(() => {
    const poNumber = nextPoNumber();
    const { lastInsertRowid: poId } = run(
      `INSERT INTO purchase_orders (po_number, supplier_id, status, notes, user_id) VALUES (?, ?, 'draft', ?, ?)`,
      [poNumber, input.supplier_id, input.notes ?? null, input.user_id]
    );
    for (const line of input.lines) {
      const product = get<{ name: string; sku: string }>('SELECT name, sku FROM products WHERE id = ?', [line.product_id]);
      if (!product) throw new Error(`Produit introuvable (id ${line.product_id}).`);
      run(
        `INSERT INTO purchase_order_lines (purchase_order_id, product_id, product_name, sku, qty_ordered, unit_cost) VALUES (?, ?, ?, ?, ?, ?)`,
        [poId, line.product_id, product.name, product.sku, line.qty_ordered, line.unit_cost]
      );
    }
    audit(input.user_id, 'purchase_order.create', 'purchase_order', poId, { po_number: poNumber, supplier_id: input.supplier_id });
    return { id: poId, po_number: poNumber };
  });
}

export function markPurchaseOrderOrdered(input: { po_id: number; user_id: number }) {
  return transaction(() => {
    const po = get<{ status: string }>('SELECT status FROM purchase_orders WHERE id = ?', [input.po_id]);
    if (!po) throw new Error('Commande introuvable.');
    if (po.status !== 'draft') throw new Error('Seule une commande "brouillon" peut être passée en "commandée".');
    run("UPDATE purchase_orders SET status = 'ordered', ordered_at = datetime('now') WHERE id = ?", [input.po_id]);
    audit(input.user_id, 'purchase_order.order', 'purchase_order', input.po_id);
  });
}

export function cancelPurchaseOrder(input: { po_id: number; user_id: number }) {
  return transaction(() => {
    const po = get<{ status: string }>('SELECT status FROM purchase_orders WHERE id = ?', [input.po_id]);
    if (!po) throw new Error('Commande introuvable.');
    if (['received', 'cancelled'].includes(po.status)) throw new Error('Cette commande ne peut plus être annulée.');
    run("UPDATE purchase_orders SET status = 'cancelled' WHERE id = ?", [input.po_id]);
    audit(input.user_id, 'purchase_order.cancel', 'purchase_order', input.po_id);
  });
}

/**
 * Receiving a delivery: for each line, the quantity actually received (which
 * may differ from what was ordered) is added to stock (type 'received', so
 * it's distinguishable in the movement history from a manual adjustment),
 * and — if a unit cost was given — the product's purchase_price is updated
 * (going through recordPriceChanges so that's logged too). The PO's status
 * becomes 'received' once every line's received qty meets its ordered qty,
 * otherwise 'partially_received'.
 */
export function receivePurchaseOrder(input: {
  po_id: number;
  lines: Array<{ line_id: number; qty_received: number; unit_cost?: number }>;
  user_id: number;
}) {
  return transaction(() => {
    const po = get<{ status: string }>('SELECT status FROM purchase_orders WHERE id = ?', [input.po_id]);
    if (!po) throw new Error('Commande introuvable.');
    if (!['ordered', 'partially_received'].includes(po.status)) {
      throw new Error('Cette commande n’est pas en attente de réception.');
    }

    for (const l of input.lines) {
      if (l.qty_received <= 0) continue;
      const line = get<{ product_id: number; qty_ordered: number; qty_received: number }>(
        'SELECT product_id, qty_ordered, qty_received FROM purchase_order_lines WHERE id = ? AND purchase_order_id = ?',
        [l.line_id, input.po_id]
      );
      if (!line) throw new Error('Ligne de commande introuvable.');
      const newLineReceived = round2(line.qty_received + l.qty_received);
      if (newLineReceived > line.qty_ordered + 0.001) {
        throw new Error(`Quantité reçue excessive pour cette ligne (commandé: ${line.qty_ordered}).`);
      }
      run('UPDATE purchase_order_lines SET qty_received = ? WHERE id = ?', [newLineReceived, l.line_id]);

      const product = get<{ stock_qty: number; purchase_price: number | null }>(
        'SELECT stock_qty, purchase_price FROM products WHERE id = ?',
        [line.product_id]
      )!;
      const newStock = round2(product.stock_qty + l.qty_received);
      run("UPDATE products SET stock_qty = ?, stock_estimated = 0, updated_at = datetime('now') WHERE id = ?", [newStock, line.product_id]);
      run(
        `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, reference_id, user_id, notes)
         VALUES (?, 'received', ?, ?, 'purchase_order', ?, ?, ?)`,
        [line.product_id, l.qty_received, newStock, input.po_id, input.user_id, `Réception ${input.po_id}`]
      );

      if (l.unit_cost != null && l.unit_cost !== product.purchase_price) {
        recordPriceChanges({
          product_id: line.product_id,
          before: { selling_price: 0, purchase_price: product.purchase_price, promo_price: null },
          after: { purchase_price: l.unit_cost },
          user_id: input.user_id,
        });
        run("UPDATE products SET purchase_price = ?, updated_at = datetime('now') WHERE id = ?", [l.unit_cost, line.product_id]);
      }
    }

    const allLines = all<{ qty_ordered: number; qty_received: number }>('SELECT qty_ordered, qty_received FROM purchase_order_lines WHERE purchase_order_id = ?', [
      input.po_id,
    ]);
    const fullyReceived = allLines.every((l) => l.qty_received >= l.qty_ordered - 0.001);
    const newStatus = fullyReceived ? 'received' : 'partially_received';
    run(`UPDATE purchase_orders SET status = ?, received_at = CASE WHEN ? = 'received' THEN datetime('now') ELSE received_at END WHERE id = ?`, [
      newStatus,
      newStatus,
      input.po_id,
    ]);
    audit(input.user_id, 'purchase_order.receive', 'purchase_order', input.po_id, { lines: input.lines, new_status: newStatus });
    return { status: newStatus };
  });
}

export function adjustStock(input: { product_id: number; delta: number; reason: string; user_id: number }) {
  return transaction(() => {
    const product = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [input.product_id]);
    if (!product) throw new Error('Produit introuvable.');
    const newQty = round2(product.stock_qty + input.delta);
    if (newQty < 0) throw new Error('Le stock ne peut pas être négatif.');
    run("UPDATE products SET stock_qty = ?, stock_estimated = 0, updated_at = datetime('now') WHERE id = ?", [newQty, input.product_id]);
    run(
      `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, user_id, notes)
       VALUES (?, 'adjustment', ?, ?, 'manual', ?, ?)`,
      [input.product_id, input.delta, newQty, input.user_id, input.reason]
    );
    audit(input.user_id, 'stock.adjust', 'product', input.product_id, { delta: input.delta, reason: input.reason });
    return { stock_qty: newQty };
  });
}
