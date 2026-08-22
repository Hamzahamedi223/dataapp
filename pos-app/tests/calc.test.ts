import { describe, it, expect } from 'vitest';
import { computeCartTotals, computePaymentSummary, computeLine, computeBestPromotionForLine, applyPromotionsToLines, round2 } from '../shared/calc';
import type { CartLine, PaymentInput, Promotion } from '../shared/types';

function promo(overrides: Partial<Promotion> = {}): Promotion {
  return {
    id: 1,
    name: 'Test promo',
    type: 'percentage',
    value: null,
    buy_qty: null,
    get_qty: null,
    product_id: null,
    category_id: null,
    starts_at: null,
    ends_at: null,
    active: 1,
    ...overrides,
  };
}

function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    product_id: 1,
    sku: '123',
    name: 'Test product',
    qty: 1,
    unit_price: 10,
    vat_rate: 19,
    line_discount_pct: 0,
    line_discount_amount: 0,
    stock_qty: 100,
    ...overrides,
  };
}

describe('computeLine', () => {
  it('computes gross, discount and VAT (VAT-inclusive pricing)', () => {
    const l = line({ qty: 2, unit_price: 10, vat_rate: 19 });
    const r = computeLine(l);
    expect(r.gross).toBe(20);
    expect(r.discount).toBe(0);
    expect(r.net).toBe(20);
    // VAT backed out of a VAT-inclusive price: 20 - 20/1.19 = 3.19
    expect(r.vatAmount).toBeCloseTo(3.19, 2);
  });

  it('applies percentage + fixed line discount together', () => {
    const l = line({ qty: 1, unit_price: 100, line_discount_pct: 10, line_discount_amount: 5 });
    const r = computeLine(l);
    expect(r.gross).toBe(100);
    expect(r.discount).toBe(15); // 10% of 100 + 5
    expect(r.net).toBe(85);
  });

  it('never produces a negative net total', () => {
    const l = line({ qty: 1, unit_price: 10, line_discount_amount: 50 });
    const r = computeLine(l);
    expect(r.net).toBe(0);
  });
});

describe('computeCartTotals', () => {
  it('sums multiple lines correctly', () => {
    const lines = [line({ product_id: 1, qty: 2, unit_price: 5 }), line({ product_id: 2, qty: 1, unit_price: 20, vat_rate: 7 })];
    const totals = computeCartTotals(lines);
    expect(totals.subtotal).toBe(30);
    expect(totals.grandTotal).toBe(30);
    expect(totals.vatTotal).toBeGreaterThan(0);
  });

  it('applies an overall cart discount and reduces VAT proportionally', () => {
    const lines = [line({ qty: 1, unit_price: 100, vat_rate: 19 })];
    const noDiscount = computeCartTotals(lines, 0);
    const withDiscount = computeCartTotals(lines, 10); // 10% off
    expect(withDiscount.grandTotal).toBe(round2(noDiscount.grandTotal * 0.9));
    expect(withDiscount.vatTotal).toBeLessThan(noDiscount.vatTotal);
  });

  it('handles an empty cart', () => {
    const totals = computeCartTotals([]);
    expect(totals).toEqual({ subtotal: 0, discountTotal: 0, vatTotal: 0, grandTotal: 0 });
  });
});

describe('computeBestPromotionForLine', () => {
  const base = { product_id: 1, unit_price: 10, qty: 3, primary_category_id: 5 };

  it('applies a percentage promotion matched by product_id', () => {
    const result = computeBestPromotionForLine(base, [promo({ type: 'percentage', value: 10, product_id: 1 })]);
    expect(result.amount).toBe(3); // 10% of 30
    expect(result.label).toBe('Test promo');
  });

  it('applies a fixed amount-off-per-unit promotion', () => {
    const result = computeBestPromotionForLine(base, [promo({ type: 'fixed', value: 2, product_id: 1 })]);
    expect(result.amount).toBe(6); // 2 per unit x 3
  });

  it('applies a fixed_price promotion (promo price per unit)', () => {
    const result = computeBestPromotionForLine(base, [promo({ type: 'fixed_price', value: 8, product_id: 1 })]);
    expect(result.amount).toBe(6); // (10-8) x 3
  });

  it('applies a quantity_price promotion only for full groups', () => {
    // "3 for 25" instead of 3x10=30 -> discount 5 per full group of 3
    const line = { ...base, qty: 4 };
    const result = computeBestPromotionForLine(line, [promo({ type: 'quantity_price', buy_qty: 3, value: 25, product_id: 1 })]);
    expect(result.amount).toBe(5); // only 1 full group of 3 within qty=4
  });

  it('applies a buy_x_get_y promotion, including a partial trailing group', () => {
    // buy 2 get 1 free; qty=5 -> 1 full group (free=1) + remainder 2 (no extra free, remainder <= buy_qty)
    const result = computeBestPromotionForLine({ ...base, qty: 5 }, [promo({ type: 'buy_x_get_y', buy_qty: 2, get_qty: 1, product_id: 1 })]);
    expect(result.amount).toBe(10); // 1 free unit x unit_price 10
  });

  it('matches a category promotion when no product-specific promotion applies', () => {
    const result = computeBestPromotionForLine(base, [promo({ type: 'category', value: 20, category_id: 5 })]);
    expect(result.amount).toBe(6); // 20% of 30
  });

  it('ignores promotions for unrelated products/categories', () => {
    const result = computeBestPromotionForLine(base, [promo({ type: 'percentage', value: 50, product_id: 999, category_id: 999 })]);
    expect(result.amount).toBe(0);
    expect(result.label).toBeNull();
  });

  it('picks the promotion yielding the largest discount when several match', () => {
    const result = computeBestPromotionForLine(base, [
      promo({ id: 1, name: 'Small', type: 'fixed', value: 1, product_id: 1 }),
      promo({ id: 2, name: 'Big', type: 'percentage', value: 50, product_id: 1 }),
    ]);
    expect(result.label).toBe('Big');
    expect(result.amount).toBe(15);
  });
});

describe('applyPromotionsToLines + computeCartTotals integration', () => {
  it('folds the auto promotion discount into the cart discount total', () => {
    const lines: CartLine[] = [line({ product_id: 1, qty: 2, unit_price: 10, primary_category_id: 5 } as any)];
    const withPromo = applyPromotionsToLines(lines, [promo({ type: 'percentage', value: 10, product_id: 1 })]);
    expect(withPromo[0].promo_discount_amount).toBe(2);
    const totals = computeCartTotals(withPromo);
    expect(totals.discountTotal).toBe(2);
    expect(totals.grandTotal).toBe(18);
  });
});

describe('computePaymentSummary', () => {
  it('computes change for a single cash payment', () => {
    const payments: PaymentInput[] = [{ method: 'cash', amount: 50, amount_received: 60 }];
    const summary = computePaymentSummary(payments, 50);
    expect(summary.totalPaid).toBe(50);
    expect(summary.change).toBe(10);
    expect(summary.isFullyPaid).toBe(true);
  });

  it('detects an incomplete payment', () => {
    const payments: PaymentInput[] = [{ method: 'cash', amount: 30, amount_received: 30 }];
    const summary = computePaymentSummary(payments, 50);
    expect(summary.isFullyPaid).toBe(false);
    expect(summary.remaining).toBe(20);
  });

  it('supports split payment across cash and card', () => {
    const payments: PaymentInput[] = [
      { method: 'card', amount: 30 },
      { method: 'cash', amount: 20, amount_received: 25 },
    ];
    const summary = computePaymentSummary(payments, 50);
    expect(summary.totalPaid).toBe(50);
    expect(summary.isFullyPaid).toBe(true);
    expect(summary.change).toBe(5); // only cash overpayment produces change
  });

  it('card overpayment does not produce cash change', () => {
    const payments: PaymentInput[] = [{ method: 'card', amount: 60 }];
    const summary = computePaymentSummary(payments, 50);
    expect(summary.change).toBe(0);
  });
});
