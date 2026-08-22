import type { CartLine, CartTotals, PaymentInput, Promotion } from './types';

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Line total = qty * unit_price, minus line discount, VAT-inclusive-of pricing
 * (source prices are shelf/display prices, i.e. VAT-inclusive, as is standard
 * for Tunisian retail). VAT amount is backed out of the discounted line total
 * for reporting purposes; it is not added on top.
 */
export function computeLine(line: CartLine) {
  const gross = round2(line.qty * line.unit_price);
  const pctDiscount = round2(gross * (line.line_discount_pct / 100));
  const totalDiscount = round2(pctDiscount + line.line_discount_amount + (line.promo_discount_amount ?? 0));
  const net = round2(Math.max(0, gross - totalDiscount));
  const vatAmount = round2(net - net / (1 + line.vat_rate / 100));
  return { gross, discount: totalDiscount, net, vatAmount };
}

/**
 * Computes the best automatic promotion discount for a single line (the
 * promotion yielding the largest discount wins; only one applies per line).
 * Pure/deterministic so it can run identically in the renderer (live cart
 * preview) and in the main process (authoritative, at checkout).
 */
export function computeBestPromotionForLine(
  line: Pick<CartLine, 'product_id' | 'unit_price' | 'qty' | 'primary_category_id'>,
  promotions: Promotion[]
): { amount: number; label: string | null } {
  const candidates = promotions.filter(
    (p) => p.product_id === line.product_id || (p.category_id != null && p.category_id === line.primary_category_id)
  );
  let best = { amount: 0, label: null as string | null };
  for (const p of candidates) {
    let amount = 0;
    switch (p.type) {
      case 'percentage': {
        const gross = round2(line.qty * line.unit_price);
        amount = round2(gross * ((p.value ?? 0) / 100));
        break;
      }
      case 'fixed': {
        amount = round2(Math.min((p.value ?? 0) * line.qty, line.qty * line.unit_price));
        break;
      }
      case 'fixed_price': {
        const target = p.value ?? line.unit_price;
        amount = round2(Math.max(0, line.unit_price - target) * line.qty);
        break;
      }
      case 'quantity_price': {
        const buyQty = p.buy_qty ?? 0;
        if (buyQty > 0 && line.qty >= buyQty) {
          const fullGroups = Math.floor(line.qty / buyQty);
          const groupCost = buyQty * line.unit_price;
          const groupDiscount = Math.max(0, groupCost - (p.value ?? groupCost));
          amount = round2(fullGroups * groupDiscount);
        }
        break;
      }
      case 'category':
      case 'buy_x_get_y': {
        if (p.type === 'category') {
          const gross = round2(line.qty * line.unit_price);
          amount = round2(gross * ((p.value ?? 0) / 100));
        } else {
          const buyQty = p.buy_qty ?? 0;
          const getQty = p.get_qty ?? 0;
          const groupSize = buyQty + getQty;
          if (groupSize > 0 && getQty > 0 && line.qty >= buyQty) {
            const fullGroups = Math.floor(line.qty / groupSize);
            const remainder = line.qty - fullGroups * groupSize;
            const freeUnits = fullGroups * getQty + Math.max(0, remainder - buyQty);
            amount = round2(freeUnits * line.unit_price);
          }
        }
        break;
      }
    }
    if (amount > best.amount) best = { amount, label: p.name };
  }
  return best;
}

/** Applies the best matching automatic promotion to every line (pure, no DB access). */
export function applyPromotionsToLines<T extends CartLine>(lines: T[], promotions: Promotion[]): T[] {
  if (promotions.length === 0) return lines.map((l) => ({ ...l, promo_discount_amount: 0, promo_label: null }));
  return lines.map((l) => {
    const { amount, label } = computeBestPromotionForLine(l, promotions);
    return { ...l, promo_discount_amount: amount, promo_label: label };
  });
}

export function computeCartTotals(lines: CartLine[], overallDiscountPct = 0): CartTotals {
  let subtotal = 0;
  let discountTotal = 0;
  let vatTotal = 0;
  let grandTotal = 0;

  for (const line of lines) {
    const { gross, discount, net, vatAmount } = computeLine(line);
    subtotal += gross;
    discountTotal += discount;
    vatTotal += vatAmount;
    grandTotal += net;
  }

  if (overallDiscountPct > 0) {
    const extra = round2(grandTotal * (overallDiscountPct / 100));
    discountTotal += extra;
    // re-derive VAT proportionally on the reduced total
    const newGrandTotal = round2(grandTotal - extra);
    const vatRatio = grandTotal > 0 ? newGrandTotal / grandTotal : 0;
    vatTotal = round2(vatTotal * vatRatio);
    grandTotal = newGrandTotal;
  }

  return {
    subtotal: round2(subtotal),
    discountTotal: round2(discountTotal),
    vatTotal: round2(vatTotal),
    grandTotal: round2(grandTotal),
  };
}

export function computePaymentSummary(payments: PaymentInput[], grandTotal: number) {
  const totalPaid = round2(payments.reduce((s, p) => s + p.amount, 0));
  const cashPayments = payments.filter((p) => p.method === 'cash');
  const totalCashReceived = round2(cashPayments.reduce((s, p) => s + (p.amount_received ?? p.amount), 0));
  const totalCashApplied = round2(cashPayments.reduce((s, p) => s + p.amount, 0));
  const change = round2(Math.max(0, totalCashReceived - totalCashApplied));
  const remaining = round2(grandTotal - totalPaid);
  return { totalPaid, change, remaining, isFullyPaid: remaining <= 0.001 };
}
