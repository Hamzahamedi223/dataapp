import { ipcMain } from 'electron';
import bcrypt from 'bcryptjs';
import { all, get, run, transaction, backupTo } from './db';
import { computeCartTotals, computeLine, round2 } from '../shared/calc';
import type { CartLine, CompleteSaleInput, CreateRefundInput, UserRole } from '../shared/types';
import { hasPermission, LARGE_DISCOUNT_THRESHOLD_PCT } from '../shared/types';
import {
  audit,
  completeSale,
  createRefund,
  closeSession,
  adjustStock,
  computeExpectedCash,
  getSaleWithLines,
  nextSaleNumber,
  resolveCartPricing,
  getActivePromotions,
  changeProductSku,
  recordPriceChanges,
  createPurchaseOrder,
  markPurchaseOrderOrdered,
  cancelPurchaseOrder,
  receivePurchaseOrder,
  type PurchaseOrderLineInput,
} from './services';
import { previewImportFile, commitImport, type ImportMapping } from './importFile';

function requireRole(userId: number, permission: Parameters<typeof hasPermission>[1]) {
  const user = get<{ role: UserRole; active: number }>('SELECT role, active FROM users WHERE id = ?', [userId]);
  if (!user || !user.active) throw new Error('Utilisateur invalide ou désactivé.');
  if (!hasPermission(user.role, permission)) {
    throw new Error(`Permission refusée: ${permission} requiert un rôle supérieur.`);
  }
  return user;
}

export function registerIpcHandlers() {
  // ---------- AUTH ----------
  ipcMain.handle('auth:login', (_e, username: string, password: string) => {
    const user = get<{ id: number; username: string; password_hash: string; full_name: string; role: UserRole; active: number }>(
      'SELECT id, username, password_hash, full_name, role, active FROM users WHERE username = ?',
      [username]
    );
    if (!user || !user.active) throw new Error('Identifiants invalides.');
    const ok = bcrypt.compareSync(password, user.password_hash);
    if (!ok) throw new Error('Identifiants invalides.');
    audit(user.id, 'auth.login', 'user', user.id);
    return { id: user.id, username: user.username, full_name: user.full_name, role: user.role };
  });

  ipcMain.handle('users:list', () => all('SELECT id, username, full_name, role, active FROM users ORDER BY full_name'));

  ipcMain.handle('users:create', (_e, actorId: number, input: { username: string; password: string; full_name: string; role: UserRole }) => {
    requireRole(actorId, 'user.manage');
    const hash = bcrypt.hashSync(input.password, 10);
    const { lastInsertRowid } = run('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)', [
      input.username,
      hash,
      input.full_name,
      input.role,
    ]);
    audit(actorId, 'user.create', 'user', lastInsertRowid, { username: input.username, role: input.role });
    return { id: lastInsertRowid };
  });

  ipcMain.handle('users:setActive', (_e, actorId: number, userId: number, active: boolean) => {
    requireRole(actorId, 'user.manage');
    run('UPDATE users SET active = ? WHERE id = ?', [active ? 1 : 0, userId]);
    audit(actorId, 'user.setActive', 'user', userId, { active });
  });

  function userHasHistory(userId: number): boolean {
    const tables = ['sales', 'cash_sessions', 'refunds', 'cash_movements', 'stock_movements'];
    return tables.some((t) => get<{ c: number }>(`SELECT COUNT(*) as c FROM ${t} WHERE user_id = ?`, [userId])!.c > 0);
  }

  ipcMain.handle('users:delete', (_e, actorId: number, userId: number) => {
    requireRole(actorId, 'user.manage');
    if (actorId === userId) throw new Error('Vous ne pouvez pas supprimer votre propre compte.');
    if (userHasHistory(userId)) {
      throw new Error('Impossible de supprimer : cet utilisateur a un historique (ventes, sessions de caisse...). Désactivez-le à la place.');
    }
    const target = get<{ role: UserRole; active: number }>('SELECT role, active FROM users WHERE id = ?', [userId]);
    if (target?.role === 'admin' && target.active) {
      const activeAdmins = get<{ c: number }>("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND active = 1")!.c;
      if (activeAdmins <= 1) throw new Error('Impossible de supprimer le dernier administrateur actif.');
    }
    return transaction(() => {
      run('UPDATE audit_logs SET user_id = NULL WHERE user_id = ?', [userId]);
      run('DELETE FROM users WHERE id = ?', [userId]);
      audit(actorId, 'user.delete', 'user', userId);
    });
  });

  ipcMain.handle('users:resetPassword', (_e, actorId: number, userId: number, newPassword: string) => {
    requireRole(actorId, 'user.manage');
    const hash = bcrypt.hashSync(newPassword, 10);
    run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, userId]);
    audit(actorId, 'user.resetPassword', 'user', userId);
  });

  // ---------- PRODUCTS ----------
  // Local images were downloaded to disk earlier; serve them through the
  // pos-img:// protocol (registered in main.ts) so they render offline and
  // without relative-path/CORS issues. Falls back to the original remote URL
  // if no local copy exists.
  function toDisplayImageUrl(localPath: string | null, remoteUrl: string | null): string | null {
    if (localPath) return 'pos-img://' + encodeURIComponent(localPath);
    return remoteUrl;
  }
  function withDisplayImage<T extends { primary_local_path?: string | null; primary_url?: string | null }>(row: T) {
    return { ...row, display_image_url: toDisplayImageUrl(row.primary_local_path ?? null, row.primary_url ?? null) };
  }
  const PRIMARY_IMAGE_SUBQUERY = `
    (SELECT local_path FROM product_images pi WHERE pi.product_id = p.id ORDER BY position LIMIT 1) as primary_local_path,
    (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY position LIMIT 1) as primary_url`;

  ipcMain.handle('products:getByBarcode', (_e, sku: string) => {
    const row = get<any>(`SELECT p.*, ${PRIMARY_IMAGE_SUBQUERY} FROM products p WHERE p.sku = ? AND p.status != 'discontinued'`, [sku]);
    return row ? withDisplayImage(row) : row;
  });

  ipcMain.handle(
    'products:search',
    (_e, opts: { query?: string; categoryId?: number; status?: string; limit?: number; offset?: number }) => {
      const limit = Math.min(opts.limit ?? 50, 200);
      const offset = opts.offset ?? 0;
      const clauses: string[] = [];
      const params: any[] = [];
      if (opts.query) {
        clauses.push('(p.name LIKE ? OR p.sku LIKE ? OR p.reference LIKE ? OR p.brand LIKE ?)');
        const q = `%${opts.query}%`;
        params.push(q, q, q, q);
      }
      if (opts.categoryId) {
        clauses.push('EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id = ?)');
        params.push(opts.categoryId);
      }
      if (opts.status) {
        clauses.push('p.status = ?');
        params.push(opts.status);
      } else {
        clauses.push("p.status != 'discontinued'");
      }
      const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
      const rows = all<any>(
        `SELECT p.*, c.name as category_name, ${PRIMARY_IMAGE_SUBQUERY} FROM products p
         LEFT JOIN categories c ON c.id = p.primary_category_id
         ${where} ORDER BY p.name LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      );
      const total = get<{ c: number }>(`SELECT COUNT(*) as c FROM products p ${where}`, params)!.c;
      return { rows: rows.map(withDisplayImage), total };
    }
  );

  ipcMain.handle('products:get', (_e, id: number) => {
    const product = get('SELECT * FROM products WHERE id = ?', [id]);
    const images = all<{ url: string; local_path: string | null; position: number }>(
      'SELECT * FROM product_images WHERE product_id = ? ORDER BY position',
      [id]
    ).map((img) => ({ ...img, display_url: toDisplayImageUrl(img.local_path, img.url) }));
    const categories = all(
      `SELECT c.* FROM categories c
       JOIN product_categories pc ON pc.category_id = c.id
       WHERE pc.product_id = ?`,
      [id]
    );
    return { product, images, categories };
  });

  ipcMain.handle('categories:list', () => all('SELECT * FROM categories ORDER BY parent_id IS NOT NULL, name'));

  // Tile view for browsing: one level at a time (department, then its
  // subcategories — the real catalog is exactly two levels deep, verified
  // against the live data). Each tile carries a product count (including
  // products tagged only via a child category, so a department's count
  // isn't just its own direct tags) and a representative product image, so
  // the UI can render an image grid instead of a bare text list.
  ipcMain.handle('categories:browse', (_e, parentId: number | null) => {
    const rows = all<{ id: number; name: string }>(
      `SELECT id, name FROM categories WHERE ${parentId == null ? 'parent_id IS NULL' : 'parent_id = ?'} ORDER BY name`,
      parentId == null ? [] : [parentId]
    );
    return rows.map((c) => {
      const countRow = get<{ c: number }>(
        `SELECT COUNT(DISTINCT pc.product_id) as c FROM product_categories pc
         WHERE pc.category_id = ? OR pc.category_id IN (SELECT id FROM categories WHERE parent_id = ?)`,
        [c.id, c.id]
      );
      const childCountRow = get<{ c: number }>('SELECT COUNT(*) as c FROM categories WHERE parent_id = ?', [c.id]);
      const imgRow = get<{ local_path: string | null; url: string | null }>(
        `SELECT pi.local_path, pi.url FROM product_categories pc
         JOIN product_images pi ON pi.product_id = pc.product_id AND pi.position = 0
         WHERE pc.category_id = ? OR pc.category_id IN (SELECT id FROM categories WHERE parent_id = ?)
         LIMIT 1`,
        [c.id, c.id]
      );
      return {
        id: c.id,
        name: c.name,
        product_count: countRow?.c ?? 0,
        child_count: childCountRow?.c ?? 0,
        display_image_url: toDisplayImageUrl(imgRow?.local_path ?? null, imgRow?.url ?? null),
      };
    });
  });

  ipcMain.handle('products:create', (_e, actorId: number, input: Record<string, any>) => {
    requireRole(actorId, 'product.price.change');
    const existingSku = get('SELECT id FROM products WHERE sku = ?', [input.sku]);
    if (existingSku) throw new Error(`Un produit avec le code-barres/SKU "${input.sku}" existe déjà.`);
    const { lastInsertRowid } = run(
      `INSERT INTO products (sku, reference, name, description, selling_price, promo_price, purchase_price,
        vat_rate, stock_qty, min_stock, status, primary_category_id, supplier_id, brand, is_weighted, unit_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.sku,
        input.reference ?? input.sku,
        input.name,
        input.description ?? null,
        input.selling_price ?? 0,
        input.promo_price ?? null,
        input.purchase_price ?? null,
        input.vat_rate ?? 19,
        input.stock_qty ?? 0,
        input.min_stock ?? 5,
        input.status ?? 'active',
        input.primary_category_id ?? null,
        input.supplier_id ?? null,
        input.brand ?? null,
        input.is_weighted ? 1 : 0,
        input.unit_label ?? 'unité',
      ]
    );
    if (input.stock_qty) {
      run(
        `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, user_id, notes)
         VALUES (?, 'adjustment', ?, ?, 'manual', ?, 'Stock initial à la création du produit')`,
        [lastInsertRowid, input.stock_qty, input.stock_qty, actorId]
      );
    }
    audit(actorId, 'product.create', 'product', lastInsertRowid, input);
    return { id: lastInsertRowid };
  });

  ipcMain.handle('products:update', (_e, actorId: number, id: number, input: Record<string, any>) => {
    const before = get<{ selling_price: number; promo_price: number | null; purchase_price: number | null }>(
      'SELECT selling_price, promo_price, purchase_price FROM products WHERE id = ?',
      [id]
    );
    const priceChanged =
      before &&
      (('selling_price' in input && input.selling_price !== before.selling_price) ||
        ('promo_price' in input && input.promo_price !== before.promo_price) ||
        ('purchase_price' in input && input.purchase_price !== before.purchase_price));
    if (priceChanged) requireRole(actorId, 'product.price.change');
    if (before && priceChanged) {
      recordPriceChanges({ product_id: id, before, after: input, user_id: actorId });
    }

    const fields = [
      'name',
      'description',
      'selling_price',
      'promo_price',
      'purchase_price',
      'vat_rate',
      'min_stock',
      'status',
      'primary_category_id',
      'supplier_id',
      'brand',
      'reference',
      'is_weighted',
      'unit_label',
      'qr_data',
    ];
    const sets: string[] = [];
    const params: any[] = [];
    for (const f of fields) {
      if (f in input) {
        sets.push(`${f} = ?`);
        params.push(input[f]);
      }
    }
    sets.push("updated_at = datetime('now')");
    params.push(id);
    run(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`, params);
    audit(actorId, 'product.update', 'product', id, input);
  });

  ipcMain.handle('products:changeSku', (_e, actorId: number, productId: number, newSku: string, reason: string) => {
    requireRole(actorId, 'product.sku.change');
    return changeProductSku({ product_id: productId, new_sku: newSku, reason, user_id: actorId });
  });

  ipcMain.handle('products:skuHistory', (_e, productId: number) =>
    all(
      `SELECT h.*, u.full_name as user_name FROM sku_history h LEFT JOIN users u ON u.id = h.user_id
       WHERE h.product_id = ? ORDER BY h.created_at DESC`,
      [productId]
    )
  );

  ipcMain.handle('products:priceHistory', (_e, productId: number) =>
    all(
      `SELECT h.*, u.full_name as user_name FROM price_history h LEFT JOIN users u ON u.id = h.user_id
       WHERE h.product_id = ? ORDER BY h.created_at DESC`,
      [productId]
    )
  );

  ipcMain.handle('products:delete', (_e, actorId: number, id: number) => {
    requireRole(actorId, 'product.delete');
    const saleCount = get<{ c: number }>('SELECT COUNT(*) as c FROM sale_lines WHERE product_id = ?', [id])!.c;
    if (saleCount > 0) {
      throw new Error('Impossible de supprimer : ce produit a des ventes enregistrées. Passez-le en "Arrêté" à la place.');
    }
    return transaction(() => {
      run('DELETE FROM product_images WHERE product_id = ?', [id]);
      run('DELETE FROM product_categories WHERE product_id = ?', [id]);
      run('DELETE FROM stock_movements WHERE product_id = ?', [id]);
      run('DELETE FROM promotions WHERE product_id = ?', [id]);
      run('DELETE FROM products WHERE id = ?', [id]);
      audit(actorId, 'product.delete', 'product', id);
    });
  });

  // ---------- CART / SALES ----------
  ipcMain.handle(
    'sales:previewTotals',
    (_e, lines: CartLine[], overallDiscountPct: number, actorId?: number, customerId?: number | null) => {
      if (overallDiscountPct > LARGE_DISCOUNT_THRESHOLD_PCT && actorId) {
        requireRole(actorId, 'sale.discount.large');
      }
      return resolveCartPricing({ lines, overall_discount_pct: overallDiscountPct, customer_id: customerId });
    }
  );

  ipcMain.handle('sales:complete', (_e, input: CompleteSaleInput & { overall_discount_pct?: number }) => {
    const overallDiscountPct = input.overall_discount_pct ?? 0;
    if (overallDiscountPct > LARGE_DISCOUNT_THRESHOLD_PCT) {
      requireRole(input.user_id, 'sale.discount.large');
    }
    const anyLineLargeDiscount = input.lines.some((l) => l.line_discount_pct > LARGE_DISCOUNT_THRESHOLD_PCT);
    if (anyLineLargeDiscount) requireRole(input.user_id, 'sale.discount.large');
    return completeSale(input);
  });

  ipcMain.handle('sales:suspend', (_e, input: { lines: CartLine[]; user_id: number; session_id: number; register_id: number; customer_id?: number | null; note?: string }) => {
    return transaction(() => {
      const totals = computeCartTotals(input.lines, 0);
      const saleNumber = nextSaleNumber();
      const { lastInsertRowid: saleId } = run(
        `INSERT INTO sales (sale_number, session_id, user_id, customer_id, register_id, status, subtotal, discount_total, vat_total, grand_total)
         VALUES (?, ?, ?, ?, ?, 'suspended', ?, ?, ?, ?)`,
        [saleNumber, input.session_id, input.user_id, input.customer_id ?? null, input.register_id, totals.subtotal, totals.discountTotal, totals.vatTotal, totals.grandTotal]
      );
      for (const line of input.lines) {
        const { discount: totalDiscount, net, vatAmount } = computeLine(line);
        run(
          `INSERT INTO sale_lines (sale_id, product_id, product_name, sku, qty, unit_price, line_discount_pct, line_discount_amount, vat_rate, vat_amount, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [saleId, line.product_id, line.name, line.sku, line.qty, line.unit_price, line.line_discount_pct, totalDiscount, line.vat_rate, vatAmount, net]
        );
      }
      audit(input.user_id, 'sale.suspend', 'sale', saleId, { sale_number: saleNumber });
      return { id: saleId, sale_number: saleNumber };
    });
  });

  ipcMain.handle('sales:listSuspended', (_e, registerId: number) =>
    all("SELECT * FROM sales WHERE status = 'suspended' AND register_id = ? ORDER BY created_at DESC", [registerId])
  );

  ipcMain.handle('sales:resume', (_e, saleId: number, actorId: number) => {
    return transaction(() => {
      const sale = get<{ status: string }>('SELECT status FROM sales WHERE id = ?', [saleId]);
      if (!sale || sale.status !== 'suspended') throw new Error('Vente suspendue introuvable.');
      const lines = all('SELECT * FROM sale_lines WHERE sale_id = ?', [saleId]);
      run('DELETE FROM sale_lines WHERE sale_id = ?', [saleId]);
      run('DELETE FROM sales WHERE id = ?', [saleId]);
      audit(actorId, 'sale.resume', 'sale', saleId);
      return lines;
    });
  });

  ipcMain.handle('sales:cancelSuspended', (_e, saleId: number, actorId: number) => {
    requireRole(actorId, 'sale.cancel');
    transaction(() => {
      run("UPDATE sales SET status = 'cancelled' WHERE id = ? AND status = 'suspended'", [saleId]);
      audit(actorId, 'sale.cancel', 'sale', saleId);
    });
  });

  ipcMain.handle('sales:get', (_e, saleId: number) => getSaleWithLines(saleId));

  ipcMain.handle('sales:list', (_e, opts: { from?: string; to?: string; userId?: number; query?: string; limit?: number }) => {
    const clauses: string[] = [];
    const params: any[] = [];
    if (opts.from) {
      clauses.push('created_at >= ?');
      params.push(opts.from);
    }
    if (opts.to) {
      clauses.push('created_at <= ?');
      params.push(opts.to);
    }
    if (opts.userId) {
      clauses.push('user_id = ?');
      params.push(opts.userId);
    }
    if (opts.query) {
      clauses.push('sale_number LIKE ?');
      params.push(`%${opts.query}%`);
    }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
    return all(`SELECT * FROM sales ${where} ORDER BY created_at DESC LIMIT ?`, [...params, opts.limit ?? 200]);
  });

  // ---------- REFUNDS ----------
  ipcMain.handle('refunds:create', (_e, input: CreateRefundInput) => {
    requireRole(input.user_id, 'sale.refund');
    return createRefund(input);
  });

  // ---------- CASH REGISTER ----------
  ipcMain.handle('cash:currentSession', (_e, registerId: number) =>
    get("SELECT * FROM cash_sessions WHERE register_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1", [registerId])
  );

  ipcMain.handle('registers:list', () => all('SELECT * FROM registers ORDER BY name'));

  ipcMain.handle('cash:openSession', (_e, input: { register_id: number; user_id: number; opening_amount: number }) => {
    const open = get('SELECT id FROM cash_sessions WHERE register_id = ? AND status = \'open\'', [input.register_id]);
    if (open) throw new Error('Une session est déjà ouverte sur cette caisse.');
    return transaction(() => {
      const { lastInsertRowid } = run(
        `INSERT INTO cash_sessions (register_id, user_id, opening_amount, status) VALUES (?, ?, ?, 'open')`,
        [input.register_id, input.user_id, input.opening_amount]
      );
      audit(input.user_id, 'cash.session.open', 'cash_session', lastInsertRowid, { opening_amount: input.opening_amount });
      return { id: lastInsertRowid };
    });
  });

  ipcMain.handle('cash:movement', (_e, input: { session_id: number; type: 'cash_in' | 'cash_out'; amount: number; reason: string; user_id: number }) => {
    requireRole(input.user_id, 'cash.movement');
    return transaction(() => {
      const { lastInsertRowid } = run('INSERT INTO cash_movements (session_id, type, amount, reason, user_id) VALUES (?, ?, ?, ?, ?)', [
        input.session_id,
        input.type,
        input.amount,
        input.reason,
        input.user_id,
      ]);
      audit(input.user_id, `cash.${input.type}`, 'cash_movement', lastInsertRowid, input);
      return { id: lastInsertRowid };
    });
  });

  ipcMain.handle('cash:expected', (_e, sessionId: number) => computeExpectedCash(sessionId));

  ipcMain.handle('cash:closeSession', (_e, input: { session_id: number; actual_cash: number; user_id: number; notes?: string }) => closeSession(input));

  ipcMain.handle('cash:sessionReport', (_e, sessionId: number) => {
    const session = get('SELECT * FROM cash_sessions WHERE id = ?', [sessionId]);
    const sales = all("SELECT * FROM sales WHERE session_id = ? AND status != 'cancelled'", [sessionId]);
    const movements = all('SELECT * FROM cash_movements WHERE session_id = ?', [sessionId]);
    const byMethod = all(
      `SELECT p.method, COALESCE(SUM(p.amount),0) as total FROM payments p JOIN sales s ON s.id = p.sale_id
       WHERE s.session_id = ? AND s.status != 'cancelled' GROUP BY p.method`,
      [sessionId]
    );
    return { session, sales, movements, byMethod };
  });

  // ---------- INVENTORY ----------
  ipcMain.handle('inventory:adjust', (_e, input: { product_id: number; delta: number; reason: string; user_id: number }) => {
    requireRole(input.user_id, 'stock.adjust');
    return adjustStock(input);
  });

  ipcMain.handle('inventory:count', (_e, input: { product_id: number; counted_qty: number; user_id: number }) => {
    requireRole(input.user_id, 'stock.adjust');
    return transaction(() => {
      const product = get<{ stock_qty: number }>('SELECT stock_qty FROM products WHERE id = ?', [input.product_id]);
      if (!product) throw new Error('Produit introuvable.');
      const delta = round2(input.counted_qty - product.stock_qty);
      run('UPDATE products SET stock_qty = ?, stock_estimated = 0, updated_at = datetime(\'now\') WHERE id = ?', [input.counted_qty, input.product_id]);
      run(
        `INSERT INTO stock_movements (product_id, type, qty_change, qty_after, reference_type, user_id, notes)
         VALUES (?, 'count', ?, ?, 'manual', ?, 'Inventaire physique')`,
        [input.product_id, delta, input.counted_qty, input.user_id]
      );
      audit(input.user_id, 'stock.count', 'product', input.product_id, { counted_qty: input.counted_qty, delta });
      return { stock_qty: input.counted_qty };
    });
  });

  ipcMain.handle('inventory:movements', (_e, productId: number, limit = 100) =>
    all('SELECT * FROM stock_movements WHERE product_id = ? ORDER BY created_at DESC LIMIT ?', [productId, limit])
  );

  ipcMain.handle('inventory:lowStock', () =>
    all("SELECT * FROM products WHERE stock_qty <= min_stock AND stock_qty > 0 AND status = 'active' ORDER BY stock_qty ASC")
  );

  ipcMain.handle('inventory:outOfStock', () => all("SELECT * FROM products WHERE stock_qty <= 0 AND status = 'active' ORDER BY name"));

  // ---------- PURCHASE ORDERS ----------
  ipcMain.handle('purchaseOrders:list', (_e, status?: string) => {
    const where = status ? 'WHERE po.status = ?' : '';
    const params = status ? [status] : [];
    return all(
      `SELECT po.*, s.name as supplier_name,
              (SELECT COUNT(*) FROM purchase_order_lines l WHERE l.purchase_order_id = po.id) as line_count
       FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
       ${where} ORDER BY po.created_at DESC`,
      params
    );
  });

  ipcMain.handle('purchaseOrders:get', (_e, id: number) => {
    const po = get('SELECT po.*, s.name as supplier_name FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id WHERE po.id = ?', [id]);
    const lines = all('SELECT * FROM purchase_order_lines WHERE purchase_order_id = ? ORDER BY id', [id]);
    return { po, lines };
  });

  ipcMain.handle(
    'purchaseOrders:create',
    (_e, actorId: number, input: { supplier_id: number; notes?: string; lines: PurchaseOrderLineInput[] }) => {
      requireRole(actorId, 'purchase.manage');
      return createPurchaseOrder({ ...input, user_id: actorId });
    }
  );

  ipcMain.handle('purchaseOrders:markOrdered', (_e, actorId: number, poId: number) => {
    requireRole(actorId, 'purchase.manage');
    return markPurchaseOrderOrdered({ po_id: poId, user_id: actorId });
  });

  ipcMain.handle('purchaseOrders:cancel', (_e, actorId: number, poId: number) => {
    requireRole(actorId, 'purchase.manage');
    return cancelPurchaseOrder({ po_id: poId, user_id: actorId });
  });

  ipcMain.handle(
    'purchaseOrders:receive',
    (_e, actorId: number, poId: number, lines: Array<{ line_id: number; qty_received: number; unit_cost?: number }>) => {
      requireRole(actorId, 'purchase.manage');
      return receivePurchaseOrder({ po_id: poId, lines, user_id: actorId });
    }
  );

  // ---------- SUPPLIERS / CUSTOMERS ----------
  ipcMain.handle('suppliers:list', () => all('SELECT * FROM suppliers ORDER BY name'));
  ipcMain.handle('suppliers:products', (_e, supplierId: number) => all('SELECT * FROM products WHERE supplier_id = ? ORDER BY name', [supplierId]));

  ipcMain.handle('suppliers:create', (_e, actorId: number, input: Record<string, any>) => {
    requireRole(actorId, 'supplier.manage');
    const { lastInsertRowid } = run(
      'INSERT INTO suppliers (name, contact_name, phone, email, address, notes, is_derived_from_brand) VALUES (?, ?, ?, ?, ?, ?, 0)',
      [input.name, input.contact_name ?? null, input.phone ?? null, input.email ?? null, input.address ?? null, input.notes ?? null]
    );
    audit(actorId, 'supplier.create', 'supplier', lastInsertRowid, input);
    return { id: lastInsertRowid };
  });

  ipcMain.handle('suppliers:update', (_e, actorId: number, id: number, input: Record<string, any>) => {
    requireRole(actorId, 'supplier.manage');
    const fields = ['name', 'contact_name', 'phone', 'email', 'address', 'notes'];
    const sets: string[] = [];
    const params: any[] = [];
    for (const f of fields) {
      if (f in input) {
        sets.push(`${f} = ?`);
        params.push(input[f]);
      }
    }
    sets.push("updated_at = datetime('now')");
    params.push(id);
    run(`UPDATE suppliers SET ${sets.join(', ')} WHERE id = ?`, params);
    audit(actorId, 'supplier.update', 'supplier', id, input);
  });

  ipcMain.handle('suppliers:delete', (_e, actorId: number, id: number) => {
    requireRole(actorId, 'supplier.manage');
    const productCount = get<{ c: number }>('SELECT COUNT(*) as c FROM products WHERE supplier_id = ?', [id])!.c;
    if (productCount > 0) {
      throw new Error(`Impossible de supprimer : ${productCount} produit(s) utilisent ce fournisseur. Réaffectez-les d'abord.`);
    }
    run('DELETE FROM suppliers WHERE id = ?', [id]);
    audit(actorId, 'supplier.delete', 'supplier', id);
  });

  ipcMain.handle('customers:list', (_e, query?: string) => {
    if (query) {
      const q = `%${query}%`;
      return all('SELECT * FROM customers WHERE full_name LIKE ? OR phone LIKE ? ORDER BY full_name', [q, q]);
    }
    return all('SELECT * FROM customers ORDER BY full_name');
  });
  ipcMain.handle('customers:create', (_e, input: Record<string, any>) => {
    const { lastInsertRowid } = run('INSERT INTO customers (full_name, phone, email, address, discount_rate, notes) VALUES (?, ?, ?, ?, ?, ?)', [
      input.full_name,
      input.phone ?? null,
      input.email ?? null,
      input.address ?? null,
      input.discount_rate ?? 0,
      input.notes ?? null,
    ]);
    return { id: lastInsertRowid };
  });
  ipcMain.handle('customers:update', (_e, actorId: number, id: number, input: Record<string, any>) => {
    const fields = ['full_name', 'phone', 'email', 'address', 'discount_rate', 'notes'];
    const sets: string[] = [];
    const params: any[] = [];
    for (const f of fields) {
      if (f in input) {
        sets.push(`${f} = ?`);
        params.push(input[f]);
      }
    }
    if (sets.length === 0) return;
    params.push(id);
    run(`UPDATE customers SET ${sets.join(', ')} WHERE id = ?`, params);
    audit(actorId, 'customer.update', 'customer', id, input);
  });
  ipcMain.handle('customers:history', (_e, customerId: number) => all('SELECT * FROM sales WHERE customer_id = ? ORDER BY created_at DESC', [customerId]));

  // ---------- REPORTS ----------
  ipcMain.handle('reports:salesSummary', (_e, from: string, to: string) => {
    const summary = get(
      `SELECT COUNT(*) as transactions, COALESCE(SUM(grand_total),0) as revenue, COALESCE(SUM(discount_total),0) as discounts,
              COALESCE(SUM(vat_total),0) as vat, COALESCE(AVG(grand_total),0) as avg_basket
       FROM sales WHERE created_at BETWEEN ? AND ? AND status IN ('completed','partially_refunded')`,
      [from, to]
    );
    const byPaymentMethod = all(
      `SELECT p.method, COALESCE(SUM(p.amount),0) as total FROM payments p JOIN sales s ON s.id = p.sale_id
       WHERE s.created_at BETWEEN ? AND ? AND s.status != 'cancelled' GROUP BY p.method`,
      [from, to]
    );
    const byCashier = all(
      `SELECT u.full_name, COUNT(*) as transactions, COALESCE(SUM(s.grand_total),0) as revenue
       FROM sales s JOIN users u ON u.id = s.user_id
       WHERE s.created_at BETWEEN ? AND ? AND s.status IN ('completed','partially_refunded')
       GROUP BY u.id ORDER BY revenue DESC`,
      [from, to]
    );
    const refunds = get(
      `SELECT COUNT(*) as count, COALESCE(SUM(total_amount),0) as total FROM refunds WHERE created_at BETWEEN ? AND ?`,
      [from, to]
    );
    return { summary, byPaymentMethod, byCashier, refunds };
  });

  ipcMain.handle('reports:byProduct', (_e, from: string, to: string, limit = 50) =>
    all(
      `SELECT sl.sku, sl.product_name, SUM(sl.qty) as qty_sold, SUM(sl.line_total) as revenue,
              p.purchase_price, p.selling_price
       FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id
       LEFT JOIN products p ON p.id = sl.product_id
       WHERE s.created_at BETWEEN ? AND ? AND s.status IN ('completed','partially_refunded')
       GROUP BY sl.product_id ORDER BY revenue DESC LIMIT ?`,
      [from, to, limit]
    )
  );

  ipcMain.handle('reports:byCategory', (_e, from: string, to: string) =>
    all(
      `SELECT c.name as category, SUM(sl.line_total) as revenue, SUM(sl.qty) as qty_sold
       FROM sale_lines sl
       JOIN sales s ON s.id = sl.sale_id
       JOIN products p ON p.id = sl.product_id
       LEFT JOIN categories c ON c.id = p.primary_category_id
       WHERE s.created_at BETWEEN ? AND ? AND s.status IN ('completed','partially_refunded')
       GROUP BY c.id ORDER BY revenue DESC`,
      [from, to]
    )
  );

  ipcMain.handle('reports:stockValue', () =>
    get(
      `SELECT COALESCE(SUM(stock_qty * selling_price),0) as retail_value,
              COALESCE(SUM(stock_qty * purchase_price),0) as cost_value,
              COUNT(*) as product_count, COALESCE(SUM(stock_qty),0) as total_units
       FROM products WHERE status = 'active'`
    )
  );

  ipcMain.handle('reports:auditLog', (_e, limit = 200, actorId?: number) => {
    if (actorId) requireRole(actorId, 'audit.view');
    return all(
      `SELECT al.*, u.full_name as user_name FROM audit_logs al LEFT JOIN users u ON u.id = al.user_id
       ORDER BY al.created_at DESC LIMIT ?`,
      [limit]
    );
  });

  ipcMain.handle('reports:byHour', (_e, from: string, to: string) =>
    all(
      `SELECT CAST(strftime('%H', created_at) AS INTEGER) as hour, COUNT(*) as transactions, COALESCE(SUM(grand_total),0) as revenue
       FROM sales WHERE created_at BETWEEN ? AND ? AND status IN ('completed','partially_refunded')
       GROUP BY hour ORDER BY hour`,
      [from, to]
    )
  );

  ipcMain.handle('reports:byDay', (_e, from: string, to: string) =>
    all(
      `SELECT date(created_at) as day, COUNT(*) as transactions, COALESCE(SUM(grand_total),0) as revenue
       FROM sales WHERE created_at BETWEEN ? AND ? AND status IN ('completed','partially_refunded')
       GROUP BY day ORDER BY day`,
      [from, to]
    )
  );

  // ---------- PROMOTIONS ----------
  ipcMain.handle('promotions:listActive', () => getActivePromotions());
  ipcMain.handle('promotions:list', () => all('SELECT * FROM promotions ORDER BY active DESC, id DESC'));
  ipcMain.handle('promotions:create', (_e, actorId: number, input: Record<string, any>) => {
    requireRole(actorId, 'promotion.manage');
    const { lastInsertRowid } = run(
      `INSERT INTO promotions (name, type, value, buy_qty, get_qty, product_id, category_id, starts_at, ends_at, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.name,
        input.type,
        input.value ?? null,
        input.buy_qty ?? null,
        input.get_qty ?? null,
        input.product_id ?? null,
        input.category_id ?? null,
        input.starts_at ?? null,
        input.ends_at ?? null,
        input.active ?? 1,
      ]
    );
    audit(actorId, 'promotion.create', 'promotion', lastInsertRowid, input);
    return { id: lastInsertRowid };
  });
  ipcMain.handle('promotions:update', (_e, actorId: number, id: number, input: Record<string, any>) => {
    requireRole(actorId, 'promotion.manage');
    const fields = ['name', 'type', 'value', 'buy_qty', 'get_qty', 'product_id', 'category_id', 'starts_at', 'ends_at', 'active'];
    const sets: string[] = [];
    const params: any[] = [];
    for (const f of fields) {
      if (f in input) {
        sets.push(`${f} = ?`);
        params.push(input[f]);
      }
    }
    if (sets.length === 0) return;
    params.push(id);
    run(`UPDATE promotions SET ${sets.join(', ')} WHERE id = ?`, params);
    audit(actorId, 'promotion.update', 'promotion', id, input);
  });
  ipcMain.handle('promotions:delete', (_e, actorId: number, id: number) => {
    requireRole(actorId, 'promotion.manage');
    run('DELETE FROM promotions WHERE id = ?', [id]);
    audit(actorId, 'promotion.delete', 'promotion', id);
  });

  // ---------- SETTINGS / REGISTERS / BACKUP ----------
  ipcMain.handle('settings:get', () => {
    const rows = all<{ key: string; value: string }>('SELECT key, value FROM settings');
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  });
  ipcMain.handle('settings:set', (_e, actorId: number, key: string, value: string) => {
    requireRole(actorId, 'settings.manage');
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
    audit(actorId, 'settings.update', 'settings', null, { key, value });
  });
  ipcMain.handle('registers:create', (_e, actorId: number, name: string) => {
    requireRole(actorId, 'settings.manage');
    const { lastInsertRowid } = run('INSERT INTO registers (name) VALUES (?)', [name]);
    audit(actorId, 'register.create', 'register', lastInsertRowid, { name });
    return { id: lastInsertRowid };
  });
  ipcMain.handle('backup:create', (_e, actorId: number, destPath: string) => {
    requireRole(actorId, 'settings.manage');
    backupTo(destPath);
    audit(actorId, 'backup.create', 'settings', null, { path: destPath });
    return { path: destPath };
  });

  // ---------- PRODUCT IMPORT ----------
  ipcMain.handle('import:preview', (_e, actorId: number, filePath: string) => {
    requireRole(actorId, 'product.import');
    return previewImportFile(filePath);
  });
  ipcMain.handle(
    'import:commit',
    (_e, actorId: number, input: { filePath: string; mapping: ImportMapping; updateExisting: boolean; defaultVatRate: number }) => {
      requireRole(actorId, 'product.import');
      return commitImport({ ...input, userId: actorId });
    }
  );
  ipcMain.handle('import:history', (_e, actorId: number, limit = 50) => {
    requireRole(actorId, 'product.import');
    return all(
      `SELECT ih.*, u.full_name as user_name FROM import_history ih LEFT JOIN users u ON u.id = ih.user_id
       ORDER BY ih.created_at DESC LIMIT ?`,
      [limit]
    );
  });
}
